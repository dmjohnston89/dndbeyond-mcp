import { readFile } from "node:fs/promises";
import type { CraftFlag, FontRole, Line, PageData, Seal, Span } from "./types.js";

/**
 * Reads the Loot the Monster PDF into positioned lines of text plus the two pieces of
 * information the book draws instead of typesetting: the DC seal beside each
 * extraction and the Fieldcraft/Workshop/Lorecraft flag beside each crafted item.
 *
 * pdf.js is imported lazily so the MCP server itself never loads it -- only an import
 * run does.
 */

const SEAL_RED = "#8a1c14";
/** Point count of the banner outline every craft flag is drawn on. */
const FLAG_POINTS = 16;

type Matrix = [number, number, number, number, number, number];

interface FilledPath {
  points: number;
  fill: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface RawTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
}

export function fontRole(fontName: string | undefined): FontRole {
  const name = fontName ?? "";
  if (/Pirata/i.test(name)) return "display";
  if (/-SC\d*$|SmallCaps/i.test(name)) return "smallcaps";
  if (/Caveat-(Semi)?Bold/i.test(name)) return "note";
  if (/Caveat/i.test(name)) return "quote";
  if (/Italic/i.test(name)) return "italic";
  return "regular";
}

function multiply(a: Matrix, b: number[]): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function contains(outer: FilledPath, inner: FilledPath, slack = 1): boolean {
  return (
    inner.x0 >= outer.x0 - slack &&
    inner.x1 <= outer.x1 + slack &&
    inner.y0 >= outer.y0 - slack &&
    inner.y1 <= outer.y1 + slack
  );
}

/** Find DC seals and craft flags among a page's filled vector paths. */
export function findGraphics(paths: FilledPath[]): { seals: Seal[]; flags: CraftFlag[] } {
  const seals: Seal[] = [];
  const flags: CraftFlag[] = [];
  const rings = paths.filter((p) => {
    const w = p.x1 - p.x0;
    const h = p.y1 - p.y0;
    return p.fill === SEAL_RED && Math.abs(w - 27) < 2 && Math.abs(h - 27) < 2;
  });

  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    const w = p.x1 - p.x0;
    const h = p.y1 - p.y0;
    const inner: number[] = [];
    for (let j = i + 1; j < paths.length && j < i + 6; j++) {
      if (!contains(p, paths[j])) break;
      inner.push(paths[j].points);
    }
    if (inner.length === 0) continue;

    if (p.fill === SEAL_RED && Math.abs(w - 22) < 3 && Math.abs(h - 22) < 3) {
      // Round seal: a "DC" outline over the number's outline. The number is the last one.
      seals.push({
        x0: p.x0,
        y0: p.y0,
        x1: p.x1,
        y1: p.y1,
        signature: String(inner[inner.length - 1]),
        ringed: rings.some((ring) => contains(ring, p, 4)),
      });
    } else if (p.points === FLAG_POINTS && w > 40 && w < 80 && h > 8 && h < 14) {
      // Flag: a small banner holding an icon and the craft kind's name as outlines.
      // An outlined banner is drawn as two nested ones; count it once.
      const last = flags[flags.length - 1];
      if (last && contains({ ...last, points: 0, fill: "" }, p)) continue;
      flags.push({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, signature: String(Math.max(...inner)) });
    }
  }
  return { seals, flags };
}

interface CapsPiece {
  text: string;
  size: number;
  space: boolean;
}

/**
 * The book fakes small caps by setting capitals a size larger, and the small-caps
 * font reports a few letters in the wrong case. Rebuild the real casing from sizes:
 * a larger piece starts a capitalised word, everything else is lower case.
 */
function capsText(pieces: CapsPiece[]): string {
  const sizes = pieces.map((piece) => piece.size);
  const max = Math.max(...sizes);
  const mixed = max - Math.min(...sizes) > 0.5;
  return pieces
    .map((piece) => {
      const lower = piece.text.toLowerCase();
      const text = mixed && piece.size > max - 0.5 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
      return (piece.space ? " " : "") + text;
    })
    .join("");
}

/**
 * Group a page's text items (already in reading order) into lines of same-font spans.
 */
export function buildLines(items: RawTextItem[], pageHeight: number, roleOf: (fontName: string) => FontRole): Line[] {
  const lines: Line[] = [];
  const caps = new Map<Span, CapsPiece[]>();
  let line: Line | null = null;
  let span: Span | null = null;
  let spanEnd = 0;
  let lastSize = 0;
  let pendingSpace = false;

  for (const item of items) {
    if (item.str === "") continue;
    const x = item.transform[4];
    const y = pageHeight - item.transform[5];
    const size = item.height || Math.abs(item.transform[3]);
    if (item.str.trim() === "") {
      pendingSpace = true;
      continue;
    }
    // Invisible text (aliases) is set at a fraction of a point: keep it apart.
    const font = size <= 1 ? "regular" : roleOf(item.fontName);
    const sameLine = line !== null && Math.abs(line.y - y) < 2 && x >= spanEnd - 3;
    if (!sameLine) {
      line = { x, y, spans: [] };
      lines.push(line);
      span = null;
    }
    if (sameLine && span?.softHyphen) {
      // More text followed on the same line, so that hyphen was a real one.
      span.text += "-";
      caps.get(span)?.push({ text: "-", size: lastSize, space: false });
      span.softHyphen = false;
    }
    const gap = x - spanEnd;
    const space = pendingSpace || gap > size * 0.45;

    // A discretionary hyphen arrives as its own "-" item at the end of a line.
    if (item.str === "-" && span !== null && sameLine && !pendingSpace) {
      span.softHyphen = true;
      spanEnd = x + item.width;
      continue;
    }

    if (font === "smallcaps" && span !== null && sameLine && span.font === "smallcaps" && gap < size * 2.5) {
      // Capitals and small capitals differ in size but are one run of text.
      caps.get(span)!.push({ text: item.str, size, space });
      span.size = Math.max(span.size, size);
    } else if (
      span !== null &&
      sameLine &&
      font !== "smallcaps" &&
      span.font === font &&
      Math.abs(span.size - size) < 0.3 &&
      gap < size * 2.5
    ) {
      span.text += (space ? " " : "") + item.str;
    } else {
      span = { text: item.str, font, size, x };
      if (font === "smallcaps") caps.set(span, [{ text: item.str, size, space: false }]);
      line!.spans.push(span);
    }
    spanEnd = x + item.width;
    lastSize = size;
    pendingSpace = false;
  }

  for (const built of lines) {
    for (const s of built.spans) {
      const pieces = caps.get(s);
      if (pieces) s.text = capsText(pieces);
      s.text = s.text.replace(/\s+/g, " ").trim();
    }
    built.spans = built.spans.filter((s) => s.text !== "");
  }
  return lines.filter((built) => built.spans.length > 0);
}

/** The slice of pdf.js this reader uses. */
interface PdfJsPage {
  getViewport(options: { scale: number }): { height: number };
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  getTextContent(): Promise<{ items: RawTextItem[] }>;
  commonObjs: { get(id: string): unknown };
  cleanup(): void;
}

interface PdfJs {
  getDocument(source: { data: Uint8Array; verbosity: number; fontExtraProperties: boolean }): {
    promise: Promise<{ numPages: number; getPage(pageNumber: number): Promise<PdfJsPage> }>;
    destroy(): Promise<void>;
  };
  OPS: Record<string, number>;
}

export const PDFJS_MISSING =
  "Reading the PDF needs the optional pdfjs-dist package, which requires Node 22.13 or newer. " +
  "Switch to a current Node, run `npm install` again in the dndbeyond-mcp folder, then retry the import. " +
  "(Only importing needs it: the server and the loot tools run without it.)";

/**
 * pdf.js is an optional dependency, loaded only for an import: it needs a newer Node
 * than the rest of the server does. The module name is held in a variable so the
 * project still compiles where it isn't installed.
 */
async function loadPdfJs(): Promise<PdfJs> {
  const moduleName = "pdfjs-dist/legacy/build/pdf.mjs";
  try {
    return (await import(moduleName)) as PdfJs;
  } catch (error) {
    throw new Error(`${PDFJS_MISSING} (${error instanceof Error ? error.message : String(error)})`);
  }
}

export async function readLootPdf(
  pdfPath: string,
  onProgress?: (message: string) => void
): Promise<PageData[]> {
  const { getDocument, OPS } = await loadPdfJs();
  const data = new Uint8Array(await readFile(pdfPath));
  const loading = getDocument({ data, verbosity: 0, fontExtraProperties: true });
  const doc = await loading.promise;
  const opName = new Map<number, string>(Object.entries(OPS).map(([name, code]) => [code, name]));
  const pages: PageData[] = [];

  for (let pdfPage = 1; pdfPage <= doc.numPages; pdfPage++) {
    const page = await doc.getPage(pdfPage);
    const viewport = page.getViewport({ scale: 1 });
    const height = viewport.height;

    // The operator list must be built first: it is what loads the fonts whose names
    // tell us each span's role.
    const ops = await page.getOperatorList();
    const paths: FilledPath[] = [];
    let ctm: Matrix = [1, 0, 0, 1, 0, 0];
    const stack: Matrix[] = [];
    let fill = "";
    for (let i = 0; i < ops.fnArray.length; i++) {
      const name = opName.get(ops.fnArray[i]);
      const args = ops.argsArray[i] as unknown[];
      if (name === "save") stack.push(ctm);
      else if (name === "restore") ctm = stack.pop() ?? ctm;
      else if (name === "transform") ctm = multiply(ctm, args as number[]);
      else if (name === "setFillRGBColor") fill = String(args[0]).toLowerCase();
      else if (name === "constructPath" && opName.get(args[0] as number) === "fill") {
        const pathData = (args[1] as ArrayLike<number>[] | undefined)?.[0];
        const box = args[2] as ArrayLike<number> | undefined;
        if (!pathData || !box) continue;
        const xa = ctm[0] * box[0] + ctm[4];
        const xb = ctm[0] * box[2] + ctm[4];
        const ya = height - (ctm[3] * box[1] + ctm[5]);
        const yb = height - (ctm[3] * box[3] + ctm[5]);
        paths.push({
          points: pathData.length,
          fill,
          x0: Math.min(xa, xb),
          x1: Math.max(xa, xb),
          y0: Math.min(ya, yb),
          y1: Math.max(ya, yb),
        });
      }
    }

    const text = await page.getTextContent();
    const roles = new Map<string, FontRole>();
    const roleOf = (fontName: string): FontRole => {
      let role = roles.get(fontName);
      if (!role) {
        let realName: string | undefined;
        try {
          realName = (page.commonObjs.get(fontName) as { name?: string } | undefined)?.name;
        } catch {
          realName = undefined;
        }
        role = fontRole(realName);
        roles.set(fontName, role);
      }
      return role;
    };

    const lines = buildLines(text.items, height, roleOf);
    pages.push({ pdfPage, lines, ...findGraphics(paths) });
    if (pdfPage % 50 === 0) onProgress?.(`Read ${pdfPage}/${doc.numPages} pages`);
    page.cleanup();
  }

  await loading.destroy();
  return pages;
}
