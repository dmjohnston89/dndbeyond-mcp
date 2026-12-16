import { describe, expect, it } from "vitest";
import { buildLines, findGraphics, fontRole } from "../../src/sourcebooks/loot-the-monster/pdf-reader.js";

const HEIGHT = 800;
const item = (str: string, x: number, y: number, size: number, fontName: string, width = str.length * size * 0.5) => ({
  str,
  transform: [size, 0, 0, size, x, HEIGHT - y],
  width,
  height: size,
  fontName,
});
const roleOf = (fontName: string) => fontRole(fontName);

describe("fontRole", () => {
  it("maps the book's typefaces to roles", () => {
    expect(fontRole("ABCDEF+PirataOne-Regular")).toBe("display");
    expect(fontRole("ABCDEF+CrimsonPro-Regular-SC800")).toBe("smallcaps");
    expect(fontRole("ABCDEF+CrimsonPro-Italic")).toBe("italic");
    expect(fontRole("ABCDEF+Caveat-Regular")).toBe("quote");
    expect(fontRole("ABCDEF+Caveat-SemiBold")).toBe("note");
    expect(fontRole("ABCDEF+CrimsonPro-Regular")).toBe("regular");
    expect(fontRole(undefined)).toBe("regular");
  });
});

describe("buildLines", () => {
  it("joins words on a baseline and splits spans where the face changes", () => {
    const lines = buildLines(
      [
        item("Fen", 100, 50, 13.5, "X+PirataOne-Regular", 20),
        item(" ", 120, 50, 13.5, "X+PirataOne-Regular", 3),
        item("Mask", 123, 50, 13.5, "X+PirataOne-Regular", 27),
        item("40 GP", 220, 50, 10.5, "X+CrimsonPro-Italic", 25),
        item("Next line", 100, 62, 9.8, "X+CrimsonPro-Regular", 40),
      ],
      HEIGHT,
      roleOf
    );
    expect(lines).toHaveLength(2);
    expect(lines[0].spans.map((s) => [s.text, s.font])).toEqual([
      ["Fen Mask", "display"],
      ["40 GP", "italic"],
    ]);
    expect(lines[0].y).toBe(50);
    expect(lines[1].spans[0].text).toBe("Next line");
  });

  it("rebuilds capitals from faked small caps", () => {
    const sc = "X+CrimsonPro-Regular-SC800";
    const lines = buildLines(
      [
        item("w", 100, 50, 11.6, sc, 7),
        item("Ater", 107, 50, 9.3, sc, 18),
        item(" ", 125, 50, 9.3, sc, 2),
        item("l", 128, 50, 11.6, sc, 4),
        item("Ungs", 132, 50, 9.3, sc, 18),
        // A run set at one size has no capitals to recover.
        item("fAilUre:", 100, 70, 7.8, sc, 30),
      ],
      HEIGHT,
      roleOf
    );
    expect(lines[0].spans).toHaveLength(1);
    expect(lines[0].spans[0]).toMatchObject({ text: "Water Lungs", font: "smallcaps", size: 11.6 });
    expect(lines[1].spans[0].text).toBe("failure:");
  });

  it("marks a line-wrap hyphen as soft and keeps a real one", () => {
    const regular = "X+CrimsonPro-Regular";
    const lines = buildLines(
      [
        item("har", 100, 50, 9.8, regular, 13),
        item("-", 113, 50, 9.8, regular, 3),
        item("vest a 5-foot-", 100, 62, 9.8, regular, 60),
        item("wide well", 100, 74, 9.8, regular, 40),
        item("twenty", 100, 86, 9.8, regular, 28),
        item("-", 128, 86, 9.8, regular, 3),
        item("one", 131, 86, 9.8, regular, 14),
      ],
      HEIGHT,
      roleOf
    );
    expect(lines[0].spans[0]).toMatchObject({ text: "har", softHyphen: true });
    expect(lines[1].spans[0].text).toBe("vest a 5-foot-");
    expect(lines[1].spans[0].softHyphen).toBeFalsy();
    expect(lines[3].spans[0].text).toBe("twenty-one");
  });

  it("keeps invisible alias text apart from the visible text it sits on", () => {
    const lines = buildLines(
      [
        item("BEHOLDER", 132, 50, 0.5, "X+CrimsonPro-Regular-SC800", 2),
        item("K N O W L E D G E", 132, 50, 6.5, "X+CrimsonPro-Regular", 40),
      ],
      HEIGHT,
      roleOf
    );
    expect(lines[0].spans.map((s) => [s.text, s.size])).toEqual([
      ["BEHOLDER", 0.5],
      ["K N O W L E D G E", 6.5],
    ]);
  });
});

describe("findGraphics", () => {
  const path = (points: number, fill: string, x0: number, y0: number, x1: number, y1: number) => ({ points, fill, x0, y0, x1, y1 });

  it("finds DC seals, signed by the outline of their number, and ringed Overkill seals", () => {
    const { seals, flags } = findGraphics([
      path(31, "#8a1c14", 75, 609, 97, 631),
      path(371, "#ede3cf", 83, 613, 89, 616),
      path(259, "#ede3cf", 82, 618, 89, 627),
      path(31, "#8a1c14", 280, 400, 307, 427), // ring
      path(31, "#8a1c14", 283, 403, 305, 425),
      path(371, "#ede3cf", 291, 407, 297, 410),
      path(402, "#ede3cf", 290, 412, 298, 421),
    ]);
    expect(flags).toEqual([]);
    expect(seals).toEqual([
      { x0: 75, y0: 609, x1: 97, y1: 631, signature: "259", ringed: false },
      { x0: 283, y0: 403, x1: 305, y1: 425, signature: "402", ringed: true },
    ]);
  });

  it("finds craft flags whatever colour they are filled with", () => {
    const { seals, flags } = findGraphics([
      path(16, "#8a1c14", 280, 559, 339, 570),
      path(16, "#eae0cc", 281, 560, 338, 569),
      path(191, "#8a1c14", 284, 561, 290, 568),
      path(2006, "#8a1c14", 292, 562, 333, 566),
      path(16, "#4e3b2c", 72, 66, 128, 77),
      path(77, "#ede3cf", 75, 70, 82, 74),
      path(1621, "#ede3cf", 84, 70, 122, 73),
      path(13, "#ddd0b5", 72, 530, 265, 592), // a trait box: not a flag
    ]);
    expect(seals).toEqual([]);
    expect(flags.map((f) => f.signature)).toEqual(["2006", "1621"]);
  });
});
