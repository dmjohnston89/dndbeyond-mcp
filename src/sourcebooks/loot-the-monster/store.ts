import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseBook } from "./parser.js";
import { readLootPdf } from "./pdf-reader.js";
import {
  LOOT_BOOK_SCHEMA_VERSION,
  type LootBook,
  type LootEntry,
  type LootExtraction,
  type LootItem,
  type LootRow,
} from "./types.js";

/**
 * Where the imported book lives, and how the loot tools find things in it.
 *
 * The book is the user's own purchase: it is imported from their PDF into their home
 * directory (next to the D&D Beyond credentials and compendium snapshot) and is never
 * part of this repository.
 */

export function defaultLootBookPath(homeDir: string = homedir()): string {
  return join(homeDir, ".dndbeyond-mcp", "sourcebooks", "loot-the-monster.json");
}

let cached: { path: string; mtimeMs: number; book: LootBook } | null = null;

/** Load the imported book, or null if it hasn't been imported. Re-reads when the file changes. */
export async function loadLootBook(path: string = defaultLootBookPath()): Promise<LootBook | null> {
  let mtimeMs: number;
  try {
    mtimeMs = (await stat(path)).mtimeMs;
  } catch {
    return null;
  }
  if (cached && cached.path === path && cached.mtimeMs === mtimeMs) return cached.book;
  const book = JSON.parse(await readFile(path, "utf8")) as LootBook;
  if (book.schemaVersion !== LOOT_BOOK_SCHEMA_VERSION) return null;
  cached = { path, mtimeMs, book };
  return book;
}

export interface ImportSummary {
  path: string;
  entries: number;
  extractions: number;
  items: number;
  sites: number;
  warnings: string[];
}

export async function importLootBook(
  pdfPath: string,
  outputPath: string = defaultLootBookPath(),
  onProgress?: (message: string) => void
): Promise<ImportSummary> {
  const pages = await readLootPdf(pdfPath, onProgress);
  const book = parseBook(pages);
  const extractions = book.entries.flatMap((entry) => entry.extractions);
  if (book.entries.length === 0 || extractions.length === 0) {
    throw new Error(
      "No creature entries were found in that PDF. This importer expects the Loot the Monster book (Immersive Adventures)."
    );
  }
  await mkdir(dirname(outputPath), { recursive: true });
  const temporary = `${outputPath}.tmp`;
  await writeFile(temporary, JSON.stringify(book), "utf8");
  await rename(temporary, outputPath);
  return {
    path: outputPath,
    entries: book.entries.length,
    extractions: extractions.length,
    items: allItems(book).length,
    sites: book.sites.length,
    warnings: book.warnings,
  };
}

export interface ItemRef {
  item: LootItem;
  entry: LootEntry;
  extraction: LootExtraction | null;
}

export interface ExtractionRef {
  extraction: LootExtraction;
  entry: LootEntry;
}

export function allExtractions(book: LootBook): ExtractionRef[] {
  return book.entries.flatMap((entry) => entry.extractions.map((extraction) => ({ extraction, entry })));
}

export function allItems(book: LootBook): ItemRef[] {
  return book.entries.flatMap((entry) => [
    ...entry.items.map((item) => ({ item, entry, extraction: null })),
    ...entry.extractions.flatMap((extraction) => extraction.items.map((item) => ({ item, entry, extraction }))),
  ]);
}

/** Lower-case and strip punctuation, keeping plurals. */
function exactKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** `exactKey` without a plural "s", so "Goblin" finds "Goblins". */
export function nameKey(name: string): string {
  return exactKey(name)
    .split(" ")
    .map((word) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word))
    .join(" ");
}

export interface CreatureMatch {
  entry: LootEntry;
  /** Set when the creature is a one-paragraph row inside `entry` (a beast table or family roster). */
  row: LootRow | null;
  /** The family entry whose shared parts this creature also gives. */
  family: LootEntry | null;
  /** The name the book files this creature under, when it differs from what was asked for. */
  filedUnder: string | null;
}

/** The family a member's "Shared Parts ... (see X)" trait points at. */
export function familyOf(book: LootBook, entry: LootEntry): LootEntry | null {
  if (entry.isFamily) return null;
  for (const trait of entry.traits) {
    const reference = /\(see ([^)]+)\)/.exec(trait.text);
    if (!reference) continue;
    const key = nameKey(reference[1]);
    const family = book.entries.find((candidate) => candidate.isFamily && nameKey(candidate.name) === key);
    if (family) return family;
  }
  return null;
}

export function findCreature(book: LootBook, name: string): CreatureMatch | null {
  const key = nameKey(name);
  if (key === "") return null;
  const match = (entry: LootEntry, row: LootRow | null, filedUnder: string | null): CreatureMatch => ({
    entry,
    row,
    family: row ? null : familyOf(book, entry),
    filedUnder,
  });

  // Exact names first: a family and its namesake member can differ only by the plural,
  // and ignoring it would always give the family, hiding the member's own parts.
  const exact = exactKey(name);
  for (const entry of book.entries) {
    if (exactKey(entry.name) === exact) return match(entry, null, null);
  }
  for (const entry of book.entries) {
    if (entry.aliases.some((alias) => exactKey(alias) === exact)) return match(entry, null, entry.name);
  }
  for (const entry of book.entries) {
    if (nameKey(entry.name) === key) return match(entry, null, null);
  }
  for (const entry of book.entries) {
    if (entry.aliases.some((alias) => nameKey(alias) === key)) return match(entry, null, entry.name);
  }
  for (const entry of book.entries) {
    const row = entry.rows.find((candidate) => nameKey(candidate.name) === key);
    if (row) return match(entry, row, null);
  }

  // The book's own A-to-Z sends a name without an entry to the page of its family or table.
  const indexed = book.index.find((candidate) => nameKey(candidate.name) === key);
  if (indexed) {
    const onPage = book.entries.filter((entry) => entry.page === indexed.page);
    const before = book.entries.filter((entry) => entry.page < indexed.page);
    const candidates = onPage.length > 0 ? onPage : before.slice(-1);
    const needle = indexed.name.toLowerCase();
    const mentions = candidates.find((entry) => JSON.stringify(entry).toLowerCase().includes(needle));
    const entry = mentions ?? candidates[candidates.length - 1];
    if (entry) return match(entry, null, entry.name);
  }

  // "Young Black Dragon", "Goblin Boss": one entry covers every age and rank of a creature.
  const words = key.split(" ");
  for (let drop = 1; drop < words.length; drop++) {
    for (const shorter of [words.slice(drop).join(" "), words.slice(0, -drop).join(" ")]) {
      const found = shorter === key ? null : findCreature(book, shorter);
      if (found) return { ...found, filedUnder: found.row ? null : found.entry.name };
    }
  }
  return null;
}

/** Names close to a query that found nothing, for a "did you mean" hint. */
export function suggestCreatures(book: LootBook, name: string, limit = 8): string[] {
  const words = nameKey(name).split(" ").filter((word) => word.length > 2);
  if (words.length === 0) return [];
  const names = new Set<string>();
  for (const entry of book.entries) {
    names.add(entry.name);
    for (const alias of entry.aliases) names.add(alias);
    for (const row of entry.rows) names.add(row.name);
  }
  for (const indexed of book.index) names.add(indexed.name);
  return [...names].filter((candidate) => words.some((word) => nameKey(candidate).includes(word))).slice(0, limit);
}
