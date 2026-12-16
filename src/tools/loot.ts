import {
  allExtractions,
  allItems,
  defaultLootBookPath,
  findCreature,
  importLootBook,
  loadLootBook,
  nameKey,
  suggestCreatures,
  type ItemRef,
} from "../sourcebooks/loot-the-monster/store.js";
import type {
  CraftKind,
  LootBook,
  LootEntry,
  LootExtraction,
  LootItem,
  LootRow,
} from "../sourcebooks/loot-the-monster/types.js";

/**
 * Tools for the "Loot the Monster" sourcebook (Immersive Adventures): what can be
 * harvested from a slain creature, what it's worth, and what can be crafted from it.
 * The book is third-party content the user imports from their own PDF; see
 * `import_loot_the_monster`.
 */

type ToolResult = { content: Array<{ type: "text"; text: string }> };

const text = (value: string): ToolResult => ({ content: [{ type: "text", text: value }] });

const CRAFT_LABEL: Record<CraftKind, string> = {
  fieldcraft: "Fieldcraft",
  workshop: "Workshop",
  lorecraft: "Lorecraft",
};

export const LOOT_NOT_IMPORTED =
  "Loot the Monster hasn't been imported on this machine yet. It's a third-party book, so it isn't bundled: " +
  "import your own PDF once with the import_loot_the_monster tool (pdfPath: the full path to the PDF), or run " +
  "`npm run loot:import -- /path/to/Loot_the_Monster.pdf` in the dndbeyond-mcp folder.";

export interface LootToolOptions {
  /** Override where the imported book is read from (tests). */
  bookPath?: string;
}

async function withBook(options: LootToolOptions, run: (book: LootBook) => string): Promise<ToolResult> {
  const book = await loadLootBook(options.bookPath ?? defaultLootBookPath());
  return text(book ? run(book) : LOOT_NOT_IMPORTED);
}

function formatItem(item: LootItem, heading = "####"): string {
  const craft = item.craft ? ` (${CRAFT_LABEL[item.craft]})` : "";
  const facts = [
    item.type,
    item.parts && `Parts: ${item.parts}`,
    item.site && `Site: ${item.site}`,
    item.proficiency && `Proficiency: ${item.proficiency}`,
  ].filter(Boolean);
  return [`${heading} Crafted item: ${item.name}${craft}${item.price ? ` — ${item.price}` : ""}`, facts.join(" · "), item.text]
    .filter(Boolean)
    .join("\n");
}

function formatExtraction(extraction: LootExtraction, heading = "###"): string {
  const dc = extraction.dc === null ? "DC not decoded" : `DC ${extraction.dc}${extraction.overkill ? " (Overkill)" : ""}`;
  const lines = [`${heading} ${extraction.name} — ${dc}${extraction.price ? ` · ${extraction.price}` : ""}`];
  if (extraction.description) lines.push(`_${extraction.description}_`);
  if (extraction.collect) lines.push(`- **Collect:** ${extraction.collect}`);
  if (extraction.failure) lines.push(`- **Failure:** ${extraction.failure}`);
  if (extraction.use) lines.push(`- **Use:** ${extraction.use}`);
  for (const item of extraction.items) lines.push("", formatItem(item, `${heading}#`));
  return lines.join("\n");
}

function formatRow(row: LootRow): string {
  const facts = [row.cr && `CR ${row.cr}`, row.harvestTime].filter(Boolean).join(", ");
  return `**${row.name}**${facts ? ` (${facts})` : ""}. ${row.text}`;
}

function statLine(entry: LootEntry): string {
  return [
    entry.knowledge && `**Knowledge:** ${entry.knowledge}`,
    entry.harvestTime && `**Harvest time:** ${entry.harvestTime}`,
    entry.extractionDcs && `**Extraction DCs:** ${entry.extractionDcs}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function formatEntry(entry: LootEntry, options: { rows?: boolean } = {}): string {
  const title = `# ${entry.name}${entry.isFamily ? " (family)" : ""}${entry.cr ? ` — CR ${entry.cr}` : ""}`;
  const lines = [title, `_Loot the Monster, p. ${entry.page}_`];
  if (entry.aliases.length > 0) lines.push(`Also covers: ${entry.aliases.join(", ")}`);
  const stats = statLine(entry);
  if (stats) lines.push(stats);
  if (entry.variants.length > 0) {
    lines.push(
      `**Variants:** ${entry.variants.map((v) => `${v.name} (CR ${v.cr}, harvest ${v.harvestTime})`).join("; ")}`
    );
  }
  if (entry.intro) lines.push("", entry.intro);
  if (entry.quote) lines.push("", `> ${entry.quote}`);
  for (const trait of entry.traits) lines.push("", `**${trait.name}.** ${trait.text}`);
  if (entry.extractions.length > 0) {
    lines.push("", "## Extractions (easiest to hardest)");
    for (const extraction of entry.extractions) lines.push("", formatExtraction(extraction));
  }
  if (entry.items.length > 0) {
    lines.push("", "## Other crafted items");
    for (const item of entry.items) lines.push("", formatItem(item, "###"));
  }
  if (entry.body.length > 0) lines.push("", ...entry.body.flatMap((paragraph) => [paragraph, ""]).slice(0, -1));
  for (const table of entry.tables) {
    lines.push("", `## ${table.title || "Table"} (${table.die})`);
    for (const row of table.rows) lines.push(`${row.roll}. ${row.text}`);
  }
  if (options.rows !== false && entry.rows.length > 0) {
    lines.push("", "## Creatures in this entry");
    for (const row of entry.rows) lines.push("", formatRow(row));
  }
  if (entry.notes.length > 0) {
    lines.push("", "## Hunter's notes");
    for (const note of entry.notes) lines.push(`- ${note}`);
  }
  return lines.join("\n");
}

export async function getMonsterLoot(params: { monsterName: string }, options: LootToolOptions = {}): Promise<ToolResult> {
  return withBook(options, (book) => {
    const found = findCreature(book, params.monsterName);
    if (!found) {
      const suggestions = suggestCreatures(book, params.monsterName);
      return (
        `No Loot the Monster entry found for "${params.monsterName}".` +
        (suggestions.length > 0 ? ` Close matches: ${suggestions.join(", ")}.` : "") +
        " For a creature the book doesn't cover, see get_loot_rules with topic \"Pricing Your Own Parts\"."
      );
    }
    const { entry, row, family, filedUnder } = found;
    const sections: string[] = [];
    if (row) {
      // A one-paragraph creature: its own row, then the parts every creature in the table shares.
      sections.push(
        `# ${row.name}${row.cr ? ` — CR ${row.cr}` : ""}`,
        `_Loot the Monster, p. ${entry.page}+ (${entry.name})_`,
        row.harvestTime ? `**Harvest time:** ${row.harvestTime}` : "",
        statLine(entry),
        "",
        row.text,
        "",
        `The prices above are ${row.name}'s own, for the shared parts described under ${entry.name}:`,
        "",
        formatEntry(entry, { rows: false })
      );
    } else {
      if (filedUnder) sections.push(`"${params.monsterName}" is covered by the book's **${filedUnder}** entry.`, "");
      sections.push(formatEntry(entry));
      if (family) {
        sections.push(
          "",
          "---",
          `${entry.name} also gives the shared parts of its family (priced on its Shared Parts line above):`,
          "",
          formatEntry(family, { rows: false })
        );
      }
    }
    return sections.filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
  });
}

export interface SearchLootParams {
  query?: string;
  kind?: "part" | "item" | "any";
  rarity?: string;
  craft?: CraftKind;
  site?: string;
  proficiency?: string;
  maxDc?: number;
  limit?: number;
}

function includesAll(haystack: string, query: string | undefined): boolean {
  if (!query) return true;
  const lower = haystack.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => lower.includes(word));
}

function itemLine({ item, entry, extraction }: ItemRef): string {
  const facts = [item.craft && CRAFT_LABEL[item.craft], item.type, item.price, item.site && `at ${item.site}`]
    .filter(Boolean)
    .join(", ");
  const source = extraction
    ? `${entry.name} › ${extraction.name}${extraction.dc === null ? "" : ` (DC ${extraction.dc})`}`
    : entry.name;
  return `- **${item.name}** — item (${facts}). From ${source}, p. ${entry.page}. Needs: ${item.proficiency || "—"}`;
}

export async function searchLoot(params: SearchLootParams, options: LootToolOptions = {}): Promise<ToolResult> {
  return withBook(options, (book) => {
    const kind = params.kind ?? "any";
    const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
    const itemOnly = Boolean(params.rarity || params.craft || params.site || params.proficiency);

    const items =
      kind === "part"
        ? []
        : allItems(book).filter(
            (ref) =>
              includesAll(`${ref.item.name} ${ref.item.type} ${ref.item.parts} ${ref.item.text} ${ref.entry.name}`, params.query) &&
              (!params.rarity || (ref.item.rarity ?? "").toLowerCase() === params.rarity.toLowerCase()) &&
              (!params.craft || ref.item.craft === params.craft) &&
              (!params.site || includesAll(ref.item.site ?? "", params.site)) &&
              (!params.proficiency || includesAll(ref.item.proficiency, params.proficiency)) &&
              (params.maxDc === undefined || (ref.extraction?.dc ?? 0) <= params.maxDc)
          );
    const parts =
      kind === "item" || itemOnly
        ? []
        : allExtractions(book).filter(
            ({ extraction, entry }) =>
              includesAll(
                `${extraction.name} ${extraction.description} ${extraction.collect} ${extraction.use} ${entry.name}`,
                params.query
              ) &&
              (params.maxDc === undefined || (extraction.dc !== null && extraction.dc <= params.maxDc))
          );
    // One-paragraph creatures (beast rows, roster members) each carry a part or product of their own.
    const rows =
      kind === "item" || itemOnly || !params.query
        ? []
        : book.entries.flatMap((entry) =>
            entry.rows.filter((row) => includesAll(`${row.name} ${row.text}`, params.query)).map((row) => ({ row, entry }))
          );

    const total = items.length + parts.length + rows.length;
    if (total === 0) return "No Loot the Monster parts or items match those filters.";

    const lines: string[] = [`${total} match${total === 1 ? "" : "es"} in Loot the Monster${total > limit ? ` (showing ${limit})` : ""}:`, ""];
    let shown = 0;
    for (const ref of items) {
      if (shown++ >= limit) break;
      lines.push(total <= 3 ? `${formatItem(ref.item, "###")}\n_From ${ref.entry.name}${ref.extraction ? ` › ${ref.extraction.name}` : ""}, p. ${ref.entry.page}_\n` : itemLine(ref));
    }
    for (const { extraction, entry } of parts) {
      if (shown++ >= limit) break;
      lines.push(
        total <= 3
          ? `${formatExtraction(extraction)}\n_From ${entry.name}, p. ${entry.page}_\n`
          : `- **${extraction.name}** — part (${extraction.dc === null ? "DC ?" : `DC ${extraction.dc}`}, ${extraction.price}). From ${entry.name}, p. ${entry.page}.` +
              (extraction.items.length > 0 ? ` Makes: ${extraction.items.map((item) => item.name).join(", ")}.` : "")
      );
    }
    for (const { row, entry } of rows) {
      if (shown++ >= limit) break;
      lines.push(`- ${formatRow(row)} _(${entry.name}, p. ${entry.page}+)_`);
    }
    if (total > 3) lines.push("", "Use get_monster_loot with the creature's name for full details.");
    return lines.join("\n");
  });
}

export async function getLootRules(params: { topic?: string }, options: LootToolOptions = {}): Promise<ToolResult> {
  return withBook(options, (book) => {
    if (!params.topic) {
      return [
        "Loot the Monster — harvesting and crafting rules. Sections:",
        ...book.rules.map((section) => `- ${section.title}`),
        "",
        "Call get_loot_rules with a topic (a section title or a keyword) to read one.",
      ].join("\n");
    }
    const byTitle = book.rules.filter((section) => includesAll(section.title, params.topic));
    const matches = byTitle.length > 0 ? byTitle : book.rules.filter((section) => includesAll(section.text, params.topic));
    if (matches.length === 0) {
      return `No rules section matches "${params.topic}". Sections: ${book.rules.map((s) => s.title).join("; ")}.`;
    }
    return matches.map((section) => `# ${section.title}\n\n${section.text}`).join("\n\n");
  });
}

export async function getLorecraftSite(params: { siteName?: string }, options: LootToolOptions = {}): Promise<ToolResult> {
  return withBook(options, (book) => {
    const items = allItems(book).filter((ref) => ref.item.site);
    const madeAt = (siteName: string): ItemRef[] => items.filter((ref) => nameKey(ref.item.site ?? "") === nameKey(siteName));
    if (!params.siteName) {
      return [
        "Lorecraft sites in Loot the Monster (the only places Lorecraft items can be made):",
        ...book.sites.map((site) => `- ${site.name} (p. ${site.page}) — ${madeAt(site.name).length} item(s) made here`),
      ].join("\n");
    }
    const key = nameKey(params.siteName);
    const site =
      book.sites.find((candidate) => nameKey(candidate.name) === key) ??
      book.sites.find((candidate) => nameKey(candidate.name).includes(key));
    if (!site) return `No Lorecraft site matches "${params.siteName}". Sites: ${book.sites.map((s) => s.name).join(", ")}.`;
    const made = madeAt(site.name);
    return [
      `# ${site.name}`,
      `_Loot the Monster, p. ${site.page}_`,
      "",
      site.text,
      ...(made.length > 0 ? ["", "## Items made here", ...made.map(itemLine)] : []),
    ].join("\n");
  });
}

export async function importLootTheMonster(
  params: { pdfPath: string },
  options: LootToolOptions = {}
): Promise<ToolResult> {
  try {
    const summary = await importLootBook(params.pdfPath, options.bookPath ?? defaultLootBookPath());
    return text(
      [
        `Imported Loot the Monster to ${summary.path}.`,
        `${summary.entries} entries, ${summary.extractions} extractions, ${summary.items} crafted items, ${summary.sites} Lorecraft site sections.`,
        ...summary.warnings.map((warning) => `Warning: ${warning}`),
        "The book stays on this machine; get_monster_loot, search_loot, get_loot_rules and get_lorecraft_site now read from it.",
      ].join("\n")
    );
  } catch (error) {
    return text(`Could not import that PDF: ${error instanceof Error ? error.message : String(error)}`);
  }
}
