import {
  LOOT_BOOK_SCHEMA_VERSION,
  type CraftKind,
  type Line,
  type LootBook,
  type LootChapter,
  type LootEntry,
  type LootExtraction,
  type LootIndexEntry,
  type LootItem,
  type LootRow,
  type LootSection,
  type LootSite,
  type LootTable,
  type LootTrait,
  type PageData,
  type Span,
} from "./types.js";

/**
 * Turns the positioned lines read from the Loot the Monster PDF into structured
 * entries. Everything here keys off the book's typography (which typeface, what size,
 * how far indented) rather than its wording, so it carries no book text of its own.
 */

// Type sizes that mark structure.
const PART_TITLE_MIN = 75; // "The Bestiary"
const CHAPTER_TITLE_MIN = 60; // "Beasts", "Humanoids"
const ENTRY_TITLE_MIN = 33; // creature and family names
const SITE_TITLE_MIN = 28;
const EXTRACTION_HEADING_MIN = 11;
const LABEL_MAX = 7; // letter-spaced labels: KNOWLEDGE, ITEM, PARTS...
const HIDDEN_MAX = 1; // invisible alias text
const BODY_SIZE = 9.8;

const HEADER_Y = 60;
const FOOTER_Y = 790;

const KNOWLEDGE_SKILLS = /^(Arcana|Nature|Religion|History)\b/;
/** Word endings that show a drop-capped "A" or "I" is only a first letter ("A" + "ny"). */
const DROP_CAP_TAILS = /^(bove|cross|fter|gain|ll|long|lso|lthough|lways|mong|n|nd|ny|nother|round|s|t|f|n|nside|nto|s|t|ts)\b/;
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "in", "of", "on", "or", "the", "to"]);

type Mode = "front" | "index" | "rules" | "bestiary" | "sites" | "back";
type Context = "none" | "intro" | "quote" | "trait" | "extraction" | "item" | "row" | "table" | "body";
type ExtractionField = "description" | "collect" | "failure" | "use";

/** A growing piece of prose that knows how to rejoin words split across lines. */
class Prose {
  private text = "";
  private joinTight = false;

  get isEmpty(): boolean {
    return this.text === "";
  }

  add(text: string, softHyphen = false): void {
    if (text === "") return;
    if (this.text === "") this.text = text;
    else this.text += (this.joinTight ? "" : " ") + text;
    // A discretionary hyphen was already removed; a real one ("5-foot-") stays, and
    // either way the next line continues the same word.
    this.joinTight = softHyphen || /[A-Za-z0-9]-$/.test(text);
  }

  addLine(line: Line, from = 0): void {
    for (let i = from; i < line.spans.length; i++) {
      this.add(spanText(line.spans[i]), line.spans[i].softHyphen === true);
    }
  }

  toString(): string {
    return tidy(this.text);
  }
}

function tidy(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?)”’])/g, "$1")
    .replace(/([(“])\s+/g, "$1")
    .trim();
}

function collapse(text: string): string {
  return text.replace(/\s+/g, "");
}

function spanText(span: Span): string {
  if (span.font === "smallcaps") return span.text.replace(/\bcr\b/gi, "CR").replace(/\bdc\b/gi, "DC");
  return span.text;
}

function lineText(line: Line, from = 0): string {
  const prose = new Prose();
  prose.addLine(line, from);
  return prose.toString();
}

/** Title-case a name that came out of small caps with no capitals of its own. */
export function titleCase(text: string): string {
  if (/[A-Z]/.test(text)) return text;
  return text
    .split(" ")
    .map((word, index) =>
      index > 0 && SMALL_WORDS.has(word)
        ? word
        : word
            .split("-")
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join("-")
    )
    .join(" ");
}

function isLabelSpan(span: Span): boolean {
  return span.font === "regular" && span.size > HIDDEN_MAX && span.size < LABEL_MAX;
}

function isBodySize(size: number): boolean {
  return Math.abs(size - BODY_SIZE) < 0.25;
}

/** Italic lines that aren't body-sized are prices (and per-age price lists). */
function isPriceLine(line: Line): boolean {
  return line.spans.every((span) => span.font === "italic" && !isBodySize(span.size) && span.size < 12);
}

function printedPage(page: PageData): number {
  for (const line of page.lines) {
    if (line.y <= FOOTER_Y) continue;
    for (const span of line.spans) {
      if (span.font === "display" && /^\d+$/.test(span.text)) return Number(span.text);
    }
  }
  return page.pdfPage - 1;
}

function emptyEntry(name: string, chapter: LootChapter, page: number): LootEntry {
  return {
    name,
    chapter,
    isFamily: false,
    page,
    aliases: [],
    cr: null,
    variants: [],
    knowledge: null,
    harvestTime: null,
    extractionDcs: null,
    intro: "",
    quote: "",
    traits: [],
    extractions: [],
    items: [],
    rows: [],
    tables: [],
    body: [],
    notes: [],
  };
}

const META_LABELS = ["ITEM", "PARTS", "SITE", "PROFICIENCY"] as const;

/** Split an item's "ITEM ... · PARTS ... · SITE ... · PROFICIENCY ..." line. */
export function parseItemMeta(meta: string): { type: string; parts: string; site: string | null; proficiency: string } {
  const fields: Record<string, string> = {};
  const pattern = new RegExp(`\\b(${META_LABELS.join("|")})\\b`, "g");
  const marks = [...meta.matchAll(pattern)];
  marks.forEach((mark, index) => {
    const start = (mark.index ?? 0) + mark[0].length;
    const end = index + 1 < marks.length ? marks[index + 1].index : meta.length;
    fields[mark[0]] = tidy(meta.slice(start, end).replace(/\s*·\s*$/, ""));
  });
  return {
    type: fields.ITEM ?? "",
    parts: fields.PARTS ?? "",
    site: fields.SITE ?? null,
    proficiency: fields.PROFICIENCY ?? "",
  };
}

export function rarityOf(type: string): string | null {
  return /\b(Very Rare|Legendary|Artifact|Uncommon|Common|Rare)\b/.exec(type)?.[1] ?? null;
}

/** Join paragraphs with blank lines, but keep the rows of a table together. */
function joinBlocks(blocks: string[]): string {
  return blocks.join("\n\n").replace(/( \| [^\n]*)\n\n(?=[^\n]* \| )/g, "$1\n");
}

interface PendingExtraction {
  extraction: LootExtraction;
  entry: LootEntry;
  signature: string | null;
}

interface PendingItem {
  item: LootItem;
  signature: string | null;
  meta: Prose;
  price: Prose;
}

interface BarCell {
  label: string;
  raw: string;
  x: number;
  y: number;
  value: string[];
}

function majority<T>(votes: Map<T, number>): T | undefined {
  let best: T | undefined;
  let bestCount = 0;
  for (const [value, count] of votes) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

export interface ParseOptions {
  importedAt?: string;
}

export function parseBook(pages: PageData[], options: ParseOptions = {}): LootBook {
  const entries: LootEntry[] = [];
  const rules: LootSection[] = [];
  const sites: LootSite[] = [];
  const index: LootIndexEntry[] = [];
  const warnings: string[] = [];
  const pendingExtractions: PendingExtraction[] = [];
  const pendingItems: PendingItem[] = [];

  let mode: Mode = "front";
  let chapter: LootChapter = "monsters";
  let bookTitle = "Loot the Monster";

  // Bestiary state.
  let entry: LootEntry | null = null;
  let context: Context = "none";
  let bar: Line[] | null = null;
  let extraction: LootExtraction | null = null;
  let extractionOpen = false; // heading seen, price lines may still follow
  let field: ExtractionField = "description";
  let fieldProse: Record<ExtractionField, Prose> | null = null;
  let item: PendingItem | null = null;
  let itemStage: "price" | "meta" | "text" = "price";
  let itemText: Prose | null = null;
  let trait: { target: LootTrait; prose: Prose } | null = null;
  let quote: Prose | null = null;
  let intro: Prose | null = null;
  let row: { target: LootRow; header: Prose; headerOpen: boolean; prose: Prose } | null = null;
  let table: LootTable | null = null;
  let tableRow: { roll: string; prose: Prose } | null = null;
  let pendingTableTitle: string | null = null;
  let bodyProse: Prose | null = null;
  let lastBodyY = 0;
  let titleOpen = false;
  let itemNameOpen = false;
  let priceListOpen = false;

  // Flowing text (rules and sites).
  let section: { target: { text: string }; blocks: string[]; prose: Prose | null; lastX: number } | null = null;
  let dropCap = "";

  // Index state.
  let indexPrefix = "";

  const flushRow = (): void => {
    if (!row) return;
    const header = row.header.toString();
    const match = /^(.*?)\s*\(CR\s*([^,]+),\s*(.+?)\)\.?$/i.exec(header);
    if (match) {
      row.target.name = titleCase(match[1].trim().toLowerCase());
      row.target.cr = match[2].trim();
      row.target.harvestTime = match[3].trim();
    } else {
      row.target.name = titleCase(header.replace(/\.$/, "").toLowerCase());
    }
    row.target.text = row.prose.toString();
    row = null;
  };

  const flushTableRow = (): void => {
    if (table && tableRow) table.rows.push({ roll: tableRow.roll, text: tableRow.prose.toString() });
    tableRow = null;
  };

  const flushItem = (): void => {
    if (!item) return;
    const meta = parseItemMeta(item.meta.toString());
    item.item.price = item.price.toString();
    item.item.type = meta.type;
    item.item.rarity = rarityOf(meta.type);
    item.item.parts = meta.parts;
    item.item.site = meta.site;
    item.item.proficiency = meta.proficiency;
    item.item.text = itemText?.toString() ?? "";
    pendingItems.push(item);
    item = null;
    itemText = null;
  };

  const flushExtraction = (): void => {
    if (!extraction || !fieldProse) return;
    extraction.description = fieldProse.description.toString();
    extraction.collect = fieldProse.collect.toString();
    extraction.failure = fieldProse.failure.toString();
    extraction.use = fieldProse.use.toString();
    fieldProse = null;
  };

  const flushBody = (): void => {
    if (entry && bodyProse && !bodyProse.isEmpty) entry.body.push(bodyProse.toString());
    bodyProse = null;
  };

  /** Close whatever block is open (but keep the current extraction for items to attach to). */
  const closeBlock = (): void => {
    flushItem();
    flushRow();
    flushTableRow();
    flushBody();
    if (trait) {
      trait.target.text = trait.prose.toString();
      trait = null;
    }
    if (entry && quote) entry.quote = quote.toString();
    if (entry && intro) entry.intro = intro.toString();
    table = null;
    extractionOpen = false;
  };

  const finishBar = (): void => {
    if (!bar || !entry) {
      bar = null;
      return;
    }
    const cells: BarCell[] = [];
    const values: Array<{ span: Span; y: number }> = [];
    for (const line of bar) {
      for (const span of line.spans) {
        if (span.size < LABEL_MAX) {
          cells.push({ label: collapse(span.text).toUpperCase(), raw: span.text, x: span.x, y: line.y, value: [] });
        } else {
          values.push({ span, y: line.y });
        }
      }
    }
    for (const { span, y } of values) {
      // A value belongs to the label on its own line to its left, else the one above it.
      const sameLine = cells
        .filter((cell) => Math.abs(cell.y - y) < 2 && cell.x < span.x)
        .sort((a, b) => b.x - a.x)[0];
      const above = cells
        .filter((cell) => cell.y < y - 2 && Math.abs(cell.x - span.x) < 4)
        .sort((a, b) => b.y - a.y)[0];
      const cell = sameLine ?? above;
      if (cell) cell.value.push(span.text);
      else if (/^CR/i.test(collapse(span.text))) {
        // A variant column whose "CR n" wrapped under its label at a larger size.
        const column = cells.filter((c) => Math.abs(c.x - span.x) < 4).sort((a, b) => b.y - a.y)[0];
        if (column) {
          column.label += collapse(span.text).toUpperCase();
          column.raw += ` ${span.text}`;
        }
      }
    }
    // Labels that wrapped onto a second line ("WYRMLING ·" / "CR 2") share a column.
    const merged: BarCell[] = [];
    for (const cell of cells) {
      const previous = merged.find((m) => Math.abs(m.x - cell.x) < 4 && m.y < cell.y && cell.y - m.y < 14 && m.value.length === 0);
      if (previous) {
        previous.label += cell.label;
        previous.raw += ` ${cell.raw}`;
        previous.value.push(...cell.value);
      } else {
        merged.push(cell);
      }
    }
    for (const cell of merged) {
      const value = tidy(cell.value.join(" "));
      if (cell.label === "KNOWLEDGE") entry.knowledge = value;
      else if (cell.label === "HARVESTTIME") entry.harvestTime = value;
      else if (cell.label === "EXTRACTIONDCS" || cell.label === "DCS") entry.extractionDcs = value;
      else {
        const variant = /^(.*?)\s*·?\s*CR\s*(.+)$/i.exec(tidy(cell.raw));
        if (variant) {
          entry.variants.push({
            name: titleCase(variant[1].toLowerCase()),
            cr: collapse(variant[2]),
            harvestTime: value.replace(/\bmin\b/, "minutes"),
          });
        }
      }
    }
    bar = null;
  };

  const startEntry = (line: Line, page: number): void => {
    const name = tidy(
      line.spans
        .filter((span) => span.font === "display")
        .map((span) => span.text)
        .join(" ")
    );
    if (entry && titleOpen) {
      // A long name wrapped onto a second title line.
      entry.name = `${entry.name} ${name}`;
    } else {
      closeBlock();
      flushExtraction();
      entry = emptyEntry(name, chapter, page);
      entries.push(entry);
    }
    for (const span of line.spans) {
      if (span.font === "display") continue;
      const flat = collapse(span.text);
      if (/^FAMILY$/i.test(flat)) entry.isFamily = true;
      else if (/^CR/i.test(flat)) entry.cr = flat.slice(2);
    }
    titleOpen = true;
    extraction = null;
    quote = null;
    intro = new Prose();
    context = "intro";
    bar = [];
  };

  const isBarLine = (line: Line): boolean =>
    line.spans.every((span) => span.font === "regular" && !isBodySize(span.size) && span.size < 12);

  for (const page of pages) {
    const pageNumber = printedPage(page);
    const bases = pageNumber % 2 === 0 ? [122, 330] : [72, 280];
    const indentOf = (x: number): number => x - (x + 1 >= bases[1] ? bases[1] : bases[0]);
    const columnOf = (x: number): number => (x + 1 >= bases[1] ? 1 : 0);
    const placed: Array<{ y: number; column: number; entry: LootEntry }> = [];
    const noteLines: Line[] = [];

    // Part and chapter openers switch what the following pages hold.
    const bigTitle = page.lines
      .filter((line) => line.spans[0].font === "display" && line.spans[0].size >= CHAPTER_TITLE_MIN)
      .map((line) => lineText(line));
    // A part opens on a page whose running head reads "PART n" over a huge title.
    const partHead = page.lines
      .filter((line) => line.y < HEADER_Y)
      .flatMap((line) => line.spans)
      .map((span) => /^PART(\d)$/i.exec(collapse(span.text))?.[1])
      .find((part) => part !== undefined);
    const isPartOpener =
      partHead !== undefined &&
      page.lines.some((line) => line.spans[0].font === "display" && line.spans[0].size >= PART_TITLE_MIN);
    if (isPartOpener) {
      closeBlock();
      flushExtraction();
      entry = null;
      mode = partHead === "1" ? "rules" : partHead === "2" ? "bestiary" : "sites";
      section = null;
    } else if (mode === "front") {
      const first = page.lines.find((line) => line.y > HEADER_Y && line.y < FOOTER_Y);
      if (first && /A to Z/i.test(lineText(first))) mode = "index";
    }
    if (page.pdfPage === 2) {
      const title = page.lines.filter((line) => line.spans[0].size > 40).map((line) => lineText(line));
      if (title.length > 0) bookTitle = tidy(title.join(" "));
    }

    const lines = page.lines;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const first = line.spans[0];
      if (line.y < HEADER_Y || line.y > FOOTER_Y) continue;
      if (first.font === "note") {
        noteLines.push(line);
        continue;
      }

      // ---- Index of every monster ----
      if (mode === "index") {
        const text = lineText(line);
        if (first.size >= 11.5 || /^Families in italics/i.test(text)) continue;
        const match = /^(?:(.*\D)\s+)?(\d+)$/.exec(text);
        if (!match) {
          indexPrefix = indexPrefix ? `${indexPrefix} ${text}` : text;
          continue;
        }
        const name = tidy(`${indexPrefix} ${match[1] ?? ""}`);
        indexPrefix = "";
        if (name) index.push({ name, page: Number(match[2]), isFamily: first.font === "italic" });
        continue;
      }

      // ---- Rules and sites: headed, flowing text ----
      if (mode === "rules" || mode === "sites") {
        const navigation =
          isPartOpener &&
          ((first.font === "display" && first.size >= 16 && first.size < 17) ||
            /^(page \d+|Part \d+)$/i.test(lineText(line)) ||
            /^[A-Z]( [A-Z])+/.test(first.text));
        if (navigation || (first.font === "display" && first.size >= CHAPTER_TITLE_MIN)) continue;
        if (first.font === "quote") continue;

        const closeSection = (): void => {
          if (!section) return;
          if (section.prose && !section.prose.isEmpty) section.blocks.push(section.prose.toString());
          section.target.text = joinBlocks(section.blocks);
        };
        if (section && line.spans.length === 1 && first.size > 30 && first.text.length === 1) {
          if (section.prose && !section.prose.isEmpty) section.blocks.push(section.prose.toString());
          section.prose = null;
          dropCap = first.text;
          continue;
        }
        const isSiteTitle = mode === "sites" && first.font === "display" && first.size >= SITE_TITLE_MIN;
        const isRuleHeading = mode === "rules" && first.font === "display" && first.size >= 13 && line.spans.every((s) => s.font === "display");
        if (isSiteTitle && /^index\b/i.test(first.text)) {
          // The item index and back cover follow the last site.
          closeSection();
          section = null;
          mode = "back";
          continue;
        }
        if (isSiteTitle && section && section.blocks.length === 0 && !section.prose && sites.length > 0) {
          const site = sites[sites.length - 1];
          if (site === section.target) {
            site.name = `${site.name} ${lineText(line)}`;
            continue;
          }
        }
        if (isSiteTitle || isRuleHeading) {
          closeSection();
          const title = lineText(line);
          let target: { text: string };
          if (mode === "sites") {
            const site: LootSite = { name: title, page: pageNumber, text: "" };
            sites.push(site);
            target = site;
          } else {
            const rule: LootSection = { title, text: "" };
            rules.push(rule);
            target = rule;
          }
          section = { target, blocks: [], prose: null, lastX: 0 };
          continue;
        }
        if (!section) {
          if (mode === "rules") continue;
          const target: LootSite = { name: "Lorecraft Sites", page: pageNumber, text: "" };
          sites.push(target);
          section = { target, blocks: [], prose: null, lastX: 0 };
        }
        const endParagraph = (): void => {
          if (section?.prose && !section.prose.isEmpty) section.blocks.push(section.prose.toString());
          if (section) section.prose = null;
        };
        if (first.font === "display" && line.spans.every((s) => s.font === "display")) {
          endParagraph();
          section.blocks.push(`## ${lineText(line)}`);
          section.target.text = joinBlocks(section.blocks);
          continue;
        }
        // Several same-face spans on one line are the cells of a table row.
        const cells = line.spans.filter((span) => span.font === "regular" || span.font === "italic");
        if (line.spans.length > 1 && cells.length === line.spans.length && new Set(cells.map((c) => c.font)).size === 1) {
          endParagraph();
          section.blocks.push(line.spans.map((span) => span.text).join(" | "));
          section.target.text = joinBlocks(section.blocks);
          section.lastX = line.x;
          continue;
        }
        const indented = line.x - section.lastX > 6 && line.x - section.lastX < 14;
        if (!section.prose || indented) {
          endParagraph();
          section.prose = new Prose();
        }
        if (dropCap) {
          // "A"/"I" may be a word of its own or the first letter of one.
          const whole = /^[AI]$/.test(dropCap) && !DROP_CAP_TAILS.test(first.text);
          section.prose.add(dropCap, !whole);
          dropCap = "";
        }
        section.prose.addLine(line);
        section.lastX = line.x;
        section.target.text = joinBlocks([...section.blocks, section.prose.toString()]);
        continue;
      }

      if (mode !== "bestiary") continue;

      // ---- Bestiary ----
      // Invisible text lists the other names an entry is filed under.
      const hidden = line.spans.filter((span) => span.size <= HIDDEN_MAX);
      if (hidden.length > 0) {
        const owner = entry as LootEntry | null;
        if (owner) {
          for (const alias of hidden.flatMap((span) => span.text.split(","))) {
            const name = titleCase(alias.trim().toLowerCase());
            if (name && !owner.aliases.includes(name)) owner.aliases.push(name);
          }
        }
        line.spans = line.spans.filter((span) => span.size > HIDDEN_MAX);
        if (line.spans.length === 0) continue;
      }
      if (first.font === "display" && first.size >= CHAPTER_TITLE_MIN) {
        if (!isPartOpener) {
          closeBlock();
          flushExtraction();
          entry = null;
          const name = bigTitle.join(" ");
          chapter = /humanoid/i.test(name) ? "humanoids" : /beast/i.test(name) ? "beasts" : chapter;
        }
        continue;
      }
      if (first.font === "display" && first.size >= ENTRY_TITLE_MIN) {
        startEntry(line, pageNumber);
        placed.push({ y: line.y, column: columnOf(line.x), entry: entry! });
        continue;
      }
      titleOpen = false;
      if (!entry) continue;
      const current: LootEntry = entry;
      placed.push({ y: line.y, column: columnOf(line.x), entry: current });

      if (bar) {
        if (isBarLine(line)) {
          bar.push(line);
          continue;
        }
        finishBar();
      }

      // Extraction heading: small caps, set larger than body text.
      if (first.font === "smallcaps" && first.size > EXTRACTION_HEADING_MIN) {
        const seal = page.seals
          .filter((s) => line.y >= s.y0 - 3 && line.y <= s.y1 + 3 && s.x1 <= line.x + 2 && line.x - s.x1 < 30)
          .sort((a, b) => b.x1 - a.x1)[0];
        if (extractionOpen && extraction && !seal && extraction.price === "") {
          extraction.name = `${extraction.name} ${titleCase(first.text)}`;
        } else {
          closeBlock();
          flushExtraction();
          extraction = {
            name: titleCase(first.text),
            dc: null,
            overkill: seal?.ringed ?? false,
            price: "",
            description: "",
            collect: "",
            failure: "",
            use: "",
            items: [],
          };
          current.extractions.push(extraction);
          pendingExtractions.push({ extraction, entry: current, signature: seal?.signature ?? null });
          fieldProse = { description: new Prose(), collect: new Prose(), failure: new Prose(), use: new Prose() };
          field = "description";
        }
        const price = lineText({ ...line, spans: line.spans.slice(1) });
        if (price) extraction.price = tidy(`${extraction.price} ${price}`).replace(/([GSC]P(?: each)?) (\d[\d,]* lb\.)/, "$1, $2");
        extractionOpen = true;
        priceListOpen = false;
        context = "extraction";
        continue;
      }
      if (extractionOpen && extraction && isPriceLine(line)) {
        // Main price lines are set larger than the per-age price list under them.
        const isList = line.spans.every((span) => span.size < 9.5);
        const joiner = extraction.price === "" ? "" : isList && !priceListOpen ? " · " : " ";
        extraction.price = tidy(`${extraction.price}${joiner}${lineText(line)}`).replace(/(\s*·\s*){2,}/g, " · ");
        priceListOpen = isList;
        continue;
      }
      extractionOpen = false;

      // Display-face line: a trait (runs into body text), a crafted item, or a sub-heading.
      if (first.font === "display") {
        const leading = line.spans.findIndex((span) => span.font !== "display");
        const headingSpans = leading === -1 ? line.spans : line.spans.slice(0, leading);
        const heading = tidy(headingSpans.map((span) => span.text).join(" "));
        const rest = leading === -1 ? [] : line.spans.slice(leading);
        if (rest.some((span) => span.font === "regular" && isBodySize(span.size))) {
          closeBlock();
          const target: LootTrait = { name: heading.replace(/\.$/, ""), text: "" };
          current.traits.push(target);
          trait = { target, prose: new Prose() };
          trait.prose.addLine(line, leading);
          context = "trait";
          continue;
        }
        const isItem = lines
          .slice(i + 1, i + 5)
          .some((next) => next.spans.some((span) => isLabelSpan(span) && collapse(span.text).toUpperCase() === "ITEM"));
        // The flag sits at the left edge of the item's box; the name is centred in it.
        const findFlag = (): string | null =>
          page.flags
            .filter((f) => line.y >= f.y0 - 6 && line.y <= f.y1 + 8 && f.x1 <= line.x + 2 && columnOf(f.x0) === columnOf(line.x))
            .sort((a, b) => b.x0 - a.x0)[0]?.signature ?? null;
        if (isItem && item && itemNameOpen) {
          // A long item name wrapped onto a second heading line.
          item.item.name = `${item.item.name} ${heading}`;
          item.signature = item.signature ?? findFlag();
          for (const span of rest) item.price.add(span.text);
          itemNameOpen = rest.length === 0;
          continue;
        }
        closeBlock();
        if (isItem) {
          const flag = findFlag();
          const target: LootItem = {
            name: heading,
            price: "",
            craft: null,
            type: "",
            rarity: null,
            parts: "",
            site: null,
            proficiency: "",
            text: "",
          };
          (extraction ? extraction.items : current.items).push(target);
          item = { item: target, signature: flag, meta: new Prose(), price: new Prose() };
          itemNameOpen = rest.length === 0;
          for (const span of rest) item.price.add(span.text);
          itemStage = "price";
          itemText = new Prose();
          context = "item";
        } else {
          pendingTableTitle = heading;
          if (!/^(roster|the beasts)$/i.test(heading)) current.body.push(`## ${heading}`);
          flushExtraction();
          extraction = null;
          context = "body";
        }
        continue;
      }

      itemNameOpen = false;
      if (context === "item" && item && itemText) {
        if (itemStage === "price" && isPriceLine(line)) {
          item.price.addLine(line);
          continue;
        }
        const hasLabel = line.spans.some(isLabelSpan);
        if (itemStage !== "text" && (hasLabel || line.spans.every((span) => span.size < 9.2))) {
          itemStage = "meta";
          for (const span of line.spans) {
            item.meta.add(isLabelSpan(span) ? collapse(span.text).toUpperCase() : span.text, span.softHyphen === true);
          }
          continue;
        }
        const indent = indentOf(line.x);
        if (first.font !== "smallcaps" && first.font !== "quote" && indent > 4 && indent < 11) {
          itemStage = "text";
          itemText.addLine(line);
          continue;
        }
        flushItem();
        context = "body";
      }

      // Roll table: a small-caps "d8 | You find" header, then numbered rows.
      if (first.font === "smallcaps" && /^d\d+\b/i.test(first.text)) {
        closeBlock();
        table = { title: pendingTableTitle ?? "", die: /^d\d+/i.exec(first.text)![0].toLowerCase(), rows: [] };
        if (pendingTableTitle && current.body[current.body.length - 1] === `## ${pendingTableTitle}`) current.body.pop();
        pendingTableTitle = null;
        current.tables.push(table);
        context = "table";
        continue;
      }
      if (context === "table" && table && first.font === "smallcaps" && table.rows.length === 0 && !tableRow) {
        continue; // the rest of the table's header row
      }
      if (context === "table" && table && first.font !== "smallcaps" && first.font !== "quote") {
        const text = lineText(line);
        const rowStart = /^(\d+(?:\s*[–-]\s*\d+)?)\s+(.*)$/.exec(text);
        if (rowStart && indentOf(line.x) < 12) {
          flushTableRow();
          tableRow = { roll: rowStart[1], prose: new Prose() };
          tableRow.prose.add(rowStart[2], line.spans[line.spans.length - 1].softHyphen === true);
          continue;
        }
        if (tableRow && indentOf(line.x) > 12) {
          tableRow.prose.addLine(line);
          continue;
        }
        flushTableRow();
        table = null;
        context = "body";
      }

      // One-paragraph creature: "Name (CR n, time). ..." led by small caps.
      if (row?.headerOpen && first.font === "smallcaps") {
        row.header.add(spanText(first), first.softHyphen === true);
        row.headerOpen = !/\)\.?$/.test(first.text);
        row.prose.addLine(line, 1);
        continue;
      }
      if (first.font === "smallcaps" && (/\(cr\b/i.test(first.text) || (context === "row" && !/^(collect|use|failure)[.:]$/i.test(first.text)))) {
        closeBlock();
        const target: LootRow = { name: "", cr: "", harvestTime: "", text: "" };
        current.rows.push(target);
        row = { target, header: new Prose(), headerOpen: !/\)\.?$/.test(first.text), prose: new Prose() };
        row.header.add(spanText(first), first.softHyphen === true);
        row.prose.addLine(line, 1);
        flushExtraction();
        extraction = null;
        context = "row";
        continue;
      }

      if (first.font === "quote") {
        if (context !== "quote") {
          closeBlock();
          quote = quote ?? new Prose();
          context = "quote";
        }
        quote!.addLine(line);
        continue;
      }

      // Plain text: goes wherever the current block is collecting it.
      if (context === "extraction" && fieldProse) {
        for (const span of line.spans) {
          const label = span.font === "smallcaps" ? /^(collect|use|failure)[.:]$/i.exec(span.text) : null;
          if (label) field = label[1].toLowerCase() as ExtractionField;
          else fieldProse[field].add(spanText(span), span.softHyphen === true);
        }
        continue;
      }
      if (context === "row" && row) {
        row.prose.addLine(line);
        continue;
      }
      if (context === "trait" && trait) {
        const indent = indentOf(line.x);
        if (indent > 4 && indent < 11) {
          trait.prose.addLine(line);
          continue;
        }
        closeBlock();
        context = "body";
      }
      const opening = intro as Prose | null;
      if ((context as Context) === "intro" && opening) {
        opening.addLine(line);
        continue;
      }
      if ((context as Context) === "quote") {
        closeBlock();
        context = "body";
      }
      let paragraph = bodyProse as Prose | null;
      if (!paragraph || (line.y - lastBodyY > 16 && line.y > lastBodyY)) {
        flushBody();
        paragraph = new Prose();
        bodyProse = paragraph;
      }
      paragraph.addLine(line);
      lastBodyY = line.y;
      context = "body";
    }

    // Margin notes belong to whichever entry sits beside them.
    if (noteLines.length > 0 && placed.length > 0) {
      const groups: Line[][] = [];
      for (const line of noteLines) {
        const group = groups[groups.length - 1];
        const previous = group?.[group.length - 1];
        if (previous && line.y - previous.y > 0 && line.y - previous.y < 20 && Math.abs(line.x - previous.x) < 12) group.push(line);
        else groups.push([line]);
      }
      for (const group of groups) {
        const column = group[0].x > 300 ? 1 : 0;
        const y = group[0].y;
        const beside = placed.filter((p) => p.column === column);
        const candidates = beside.length > 0 ? beside : placed;
        const nearest = candidates.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
        const prose = new Prose();
        for (const line of group) prose.addLine(line);
        nearest.entry.notes.push(prose.toString());
      }
    }
  }
  closeBlock();
  flushExtraction();
  finishBar();

  // Decode DC seals: an entry's first extraction is its easiest and its last its
  // hardest, so the stat bar's "10 to 25" tells us which drawn number is which.
  const sealVotes = new Map<string, Map<number, number>>();
  const vote = (signature: string | null, dc: number): void => {
    if (!signature || !Number.isFinite(dc)) return;
    const votes = sealVotes.get(signature) ?? new Map<number, number>();
    votes.set(dc, (votes.get(dc) ?? 0) + 1);
    sealVotes.set(signature, votes);
  };
  for (const target of entries) {
    const range = /^(\d+)(?:\s*to\s*(\d+))?$/.exec(target.extractionDcs ?? "");
    const own = pendingExtractions.filter((p) => p.entry === target);
    if (!range || own.length === 0) continue;
    if (range[2] === undefined) for (const p of own) vote(p.signature, Number(range[1]));
    else if (own.length > 1) {
      vote(own[0].signature, Number(range[1]));
      vote(own[own.length - 1].signature, Number(range[2]));
    }
  }
  const sealDc = new Map<string, number>();
  for (const [signature, votes] of sealVotes) {
    const dc = majority(votes);
    if (dc !== undefined) sealDc.set(signature, dc);
  }
  let undecoded = 0;
  for (const pending of pendingExtractions) {
    const dc = pending.signature ? sealDc.get(pending.signature) : undefined;
    if (dc === undefined) undecoded++;
    else pending.extraction.dc = dc;
  }
  if (undecoded > 0) warnings.push(`${undecoded} extraction(s) have no decoded DC; use the entry's Extraction DCs range.`);

  // Decode craft flags: only Lorecraft items name a site, and only Workshop items
  // lead their proficiency line with the creature's knowledge skill.
  const flagStats = new Map<string, { total: number; sites: number; skills: number }>();
  for (const pending of pendingItems) {
    if (!pending.signature) continue;
    const stats = flagStats.get(pending.signature) ?? { total: 0, sites: 0, skills: 0 };
    stats.total++;
    if (pending.item.site) stats.sites++;
    if (KNOWLEDGE_SKILLS.test(pending.item.proficiency)) stats.skills++;
    flagStats.set(pending.signature, stats);
  }
  const flagKind = new Map<string, CraftKind>();
  for (const [signature, stats] of flagStats) {
    if (stats.sites * 2 > stats.total) flagKind.set(signature, "lorecraft");
    else if (stats.skills * 2 > stats.total) flagKind.set(signature, "workshop");
    else flagKind.set(signature, "fieldcraft");
  }
  for (const pending of pendingItems) {
    pending.item.craft = pending.item.site
      ? "lorecraft"
      : ((pending.signature ? flagKind.get(pending.signature) : undefined) ?? null);
  }

  return {
    schemaVersion: LOOT_BOOK_SCHEMA_VERSION,
    title: bookTitle,
    importedAt: options.importedAt ?? new Date().toISOString(),
    rules: rules.filter((s) => s.text !== ""),
    entries,
    sites: sites.filter((s) => s.text !== ""),
    index,
    warnings,
  };
}
