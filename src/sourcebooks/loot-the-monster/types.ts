/**
 * Types for the "Loot the Monster" sourcebook import.
 *
 * Two layers:
 *  - `PageData` and friends: positioned text + decoded graphics pulled out of the PDF
 *    (`pdf-reader.ts`). This is what the parser consumes, and what tests hand-build.
 *  - `LootBook` and friends: the structured result (`parser.ts`), written as JSON to
 *    `~/.dndbeyond-mcp/sourcebooks/` and served by the loot tools.
 *
 * None of the book's text lives in this repository -- it only ever exists in the
 * user's own PDF and the JSON file imported from it on their machine.
 */

export const LOOT_BOOK_SCHEMA_VERSION = 1;

/** Typeface role, derived from the PDF's font names. */
export type FontRole =
  | "display" // blackletter headings (titles, item and trait names)
  | "smallcaps" // extraction headings, Collect/Use/Failure labels, table row names
  | "italic" // prices, flavor descriptions
  | "quote" // the hunter's opening quote
  | "note" // handwritten margin notes
  | "regular";

export interface Span {
  text: string;
  font: FontRole;
  size: number;
  x: number;
  /** True when the span ended in a discretionary (line-wrap) hyphen that was removed. */
  softHyphen?: boolean;
}

export interface Line {
  x: number;
  /** Baseline, measured from the top of the page. */
  y: number;
  spans: Span[];
}

/** A drawn DC seal beside an extraction heading. The digits are vector outlines, so
 *  all we get is a shape signature; the parser learns which signature is which DC. */
export interface Seal {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  signature: string;
  ringed: boolean;
}

/** A drawn Fieldcraft/Workshop/Lorecraft flag beside a crafted item's heading. */
export interface CraftFlag {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  signature: string;
}

export interface PageData {
  /** 1-based page number within the PDF file. */
  pdfPage: number;
  lines: Line[];
  seals: Seal[];
  flags: CraftFlag[];
}

export type CraftKind = "fieldcraft" | "workshop" | "lorecraft";

export interface LootItem {
  name: string;
  price: string;
  craft: CraftKind | null;
  /** The ITEM line: type, rarity, attunement ("Wondrous Item, Rare (requires attunement)"). */
  type: string;
  rarity: string | null;
  parts: string;
  site: string | null;
  proficiency: string;
  text: string;
}

export interface LootExtraction {
  name: string;
  dc: number | null;
  /** DC 25 "Overkill" part: needs 25+ on both the knowledge and harvesting checks. */
  overkill: boolean;
  price: string;
  description: string;
  collect: string;
  failure: string;
  use: string;
  items: LootItem[];
}

export interface LootTrait {
  name: string;
  text: string;
}

/** A one-paragraph creature: a beast-table row or a family roster member. */
export interface LootRow {
  name: string;
  cr: string;
  harvestTime: string;
  text: string;
}

export interface LootTable {
  title: string;
  die: string;
  rows: Array<{ roll: string; text: string }>;
}

export interface LootVariant {
  name: string;
  cr: string;
  harvestTime: string;
}

export type LootChapter = "monsters" | "beasts" | "humanoids";

export interface LootEntry {
  name: string;
  chapter: LootChapter;
  isFamily: boolean;
  /** Printed page number the entry starts on. */
  page: number;
  /** Other names the book files this entry under. */
  aliases: string[];
  cr: string | null;
  variants: LootVariant[];
  knowledge: string | null;
  harvestTime: string | null;
  extractionDcs: string | null;
  intro: string;
  quote: string;
  traits: LootTrait[];
  extractions: LootExtraction[];
  /** Crafted items that aren't made from one of this entry's own extractions. */
  items: LootItem[];
  rows: LootRow[];
  tables: LootTable[];
  /** Any other paragraphs and sub-headings, in reading order. */
  body: string[];
  /** The hunter's margin notes. */
  notes: string[];
}

export interface LootSection {
  title: string;
  text: string;
}

export interface LootSite {
  name: string;
  page: number;
  text: string;
}

export interface LootIndexEntry {
  name: string;
  page: number;
  isFamily: boolean;
}

export interface LootBook {
  schemaVersion: number;
  title: string;
  importedAt: string;
  rules: LootSection[];
  entries: LootEntry[];
  sites: LootSite[];
  index: LootIndexEntry[];
  /** Things the importer couldn't resolve (e.g. an undecodable DC seal). */
  warnings: string[];
}
