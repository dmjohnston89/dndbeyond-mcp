import type { CraftFlag, FontRole, Line, PageData, Seal, Span } from "../../src/sourcebooks/loot-the-monster/types.js";

/**
 * A tiny invented book laid out the way Loot the Monster is: same typefaces, sizes and
 * indents, none of its text. Enough to drive every branch of the parser.
 */

export const span = (text: string, font: FontRole = "regular", size = 9.8, x = 0, softHyphen = false): Span => ({
  text,
  font,
  size,
  x,
  ...(softHyphen ? { softHyphen } : {}),
});

export const line = (x: number, y: number, ...spans: Span[]): Line => ({
  x,
  y,
  spans: spans.map((s, i) => ({ ...s, x: s.x || x + i * 120 })),
});

const footer = (printed: number): Line => line(60, 802, span(String(printed), "display", 18), span("Loot the Monster", "display", 9.8));

export const SEAL = { ten: "100", fifteen: "150", twenty: "200", twentyFive: "250" };
export const FLAG = { field: "900", workshop: "800", lore: "700" };

const seal = (x0: number, y: number, signature: string, ringed = false): Seal => ({
  x0,
  y0: y - 14,
  x1: x0 + 22,
  y1: y + 8,
  signature,
  ringed,
});

const flag = (x0: number, y: number, signature: string): CraftFlag => ({ x0, y0: y - 10, x1: x0 + 58, y1: y + 1, signature });

/** Stat bar under a full-size entry title: labels on one line, values beneath them. */
const bar = (x: number, y: number, knowledge: string, time: string, dcs: string): Line[] => [
  line(
    x + 10,
    y,
    span("K N O W L E D G E", "regular", 6.5, x + 10),
    span("H A R V E S T T I M E", "regular", 6.5, x + 190),
    span("E X T R A C T I O N D C S", "regular", 6.5, x + 305)
  ),
  line(x + 10, y + 14, span(knowledge, "regular", 11, x + 10), span(time, "regular", 11, x + 190), span(dcs, "regular", 11, x + 305)),
];

const itemMeta = (x: number, y: number, type: string, parts: string, proficiency: string, site?: string): Line[] => [
  line(
    x,
    y,
    span("I T E M", "regular", 6.1),
    span(type, "italic", 8.6),
    span("·", "regular", 8.6),
    span("PA R T S", "regular", 6.1),
    span(parts, "regular", 8.6),
    span("·", "regular", 8.6)
  ),
  line(
    x,
    y + 10,
    ...(site ? [span("S I T E", "regular", 6.1), span(site, "regular", 8.6), span("·", "regular", 8.6)] : []),
    span("P R O F I C I E N C Y", "regular", 6.1),
    span(proficiency, "regular", 8.6)
  ),
];

export function fixturePages(): PageData[] {
  const pages: PageData[] = [];
  const add = (pdfPage: number, lines: Line[], seals: Seal[] = [], flags: CraftFlag[] = []): void => {
    pages.push({ pdfPage, lines: [...lines, footer(pdfPage - 1)], seals, flags });
  };

  add(1, []);
  add(2, [line(240, 300, span("Carve the Critter", "display", 80))]);

  // Index: a wrapped name, a family in italics, a name that only points at a table.
  add(3, [
    line(48, 73, span("Every Monster, A to Z", "regular", 15)),
    line(48, 108, span("G", "regular", 12)),
    line(49, 121, span("Gloomwhale", "regular", 10.5), span("11", "regular", 10.5)),
    line(49, 133, span("Greater Marsh", "regular", 10.5)),
    line(55, 146, span("Lurker", "regular", 10.5), span("15", "regular", 10.5)),
    line(49, 159, span("Mirefolk", "italic", 10.5), span("12", "italic", 10.5)),
    line(49, 171, span("Pond Skimmer", "regular", 10.5), span("12", "regular", 10.5)),
    line(49, 184, span("Bog Wisp", "regular", 10.5), span("12", "regular", 10.5)),
  ]);

  // Part 1: rules.
  add(4, [
    line(38, 46, span("C A R V E T H E C R I T T E R", "regular", 9), span("P A R T 1", "regular", 9)),
    line(38, 103, span("Part 1", "italic", 18)),
    line(35, 180, span("How to", "display", 88.5)),
    line(35, 256, span("Carve", "display", 88.5)),
    line(38, 311, span("Cutting", "display", 16.5)),
    line(38, 322, span("page 3", "italic", 9.8)),
    line(122, 421, span("Cutting", "display", 30)),
    line(122, 465, span("A", "display", 39.7)),
    line(143, 441, span("ny cook can carve. Few do it", "regular", 9.3)),
    line(122, 453, span("well, and fewer sur", "regular", 9.3, 0, true)),
    line(122, 465, span("vive the attempt.", "regular", 9.3)),
    line(122, 500, span("Carving Time", "display", 18)),
    line(122, 516, span("Size", "regular", 9.8), span("Time", "regular", 9.8)),
    line(122, 528, span("Small", "regular", 9.8), span("2 minutes", "regular", 9.8)),
    line(122, 540, span("Huge", "regular", 9.8), span("2 hours", "regular", 9.8)),
  ]);

  // Part 2: bestiary opener, then a full creature entry in two columns.
  add(
    12,
    [
      line(72, 46, span("C A R V E T H E C R I T T E R", "regular", 9), span("P A R T 2", "regular", 9)),
      line(69, 180, span("The", "display", 88.5)),
      line(69, 256, span("Critters", "display", 88.5)),
      line(72, 420, span("Gloomwhale", "display", 46.5), span("C R 1 2", "regular", 13)),
      line(82, 436, span("DEEPWHALE", "regular", 0.5)),
      ...bar(72, 452, "Intelligence (Nature)", "2d4 hours", "10 to 25"),
      line(72, 501, span("“It sings. Then it sinks you.”", "quote", 15.8)),
      line(80, 549, span("Sunk.", "display", 13.5), span("A gloomwhale that dies at sea", "regular", 9.8)),
      line(80, 561, span("goes down within the hour.", "regular", 9.8)),
      line(106, 623, span("Lamp Oil", "smallcaps", 11.6), span("5 GP each", "italic", 10.5), span("9 lb.", "italic", 9.3)),
      line(72, 642, span("Pale oil that glows faintly in the jar.", "italic", 9.8)),
      line(72, 680, span("Collect.", "smallcaps", 9.8), span("2 jars.", "regular", 9.8)),
      line(72, 692, span("use.", "smallcaps", 9.8), span("Burns for a 10-foot-", "regular", 9.8)),
      line(72, 703, span("wide glow all night.", "regular", 9.8)),
      // right column
      line(342, 469, span("Whale Lamp", "display", 13.5), span("60 GP", "italic", 10.5)),
      ...itemMeta(287, 482, "Gear, Common", "1 jar of lamp oil", "Tinker’s Tools"),
      line(287, 507, span("A lamp that never smokes.", "regular", 9.8)),
      line(314, 595, span("Song Stone", "smallcaps", 11.6), span("900 GP", "italic", 10.5)),
      line(314, 606, span("Calf 90 GP", "italic", 8.6)),
      line(280, 624, span("A smooth ear bone that hums.", "italic", 9.8)),
      line(280, 640, span("Collect.", "smallcaps", 9.8), span("1, within a day.", "regular", 9.8), span("Failure:", "smallcaps", 9.8), span("It cracks.", "regular", 9.8)),
      line(342, 669, span("Crown of the Drowned", "display", 13.5)),
      line(342, 683, span("Choir", "display", 13.5), span("41,000 GP", "italic", 10.5)),
      ...itemMeta(287, 696, "Wondrous Item, Very Rare (requires attunement)", "1 song stone", "Nature, Jeweler’s Tools", "The Brine Bell"),
      line(287, 722, span("While you wear it, whales answer.", "regular", 9.8)),
      line(486, 632, span("Bring a bigger", "note", 12.7)),
      line(487, 646, span("boat.", "note", 12.7)),
    ],
    [seal(75, 623, SEAL.ten), seal(283, 595, SEAL.twentyFive, true)],
    [flag(280, 469, FLAG.field), flag(280, 669, FLAG.lore)]
  );

  // A family with a shared part, a workshop item, and a roster; then one of its members.
  add(
    13,
    [
      line(122, 104, span("Mirefolk", "display", 46.5), span("FA M I LY", "regular", 13)),
      line(132, 136, span("K N O W L E D G E", "regular", 6.5, 132), span("E X T R A C T I O N D C S", "regular", 6.5, 312)),
      line(132, 150, span("Intelligence (Arcana)", "regular", 11, 132), span("15", "regular", 11, 312)),
      line(122, 185, span("Bog spirits of every size, from bog wisp to mire lord.", "italic", 9.8)),
      line(156, 250, span("Bog Pearl", "smallcaps", 11.6), span("20 GP each", "italic", 10.5)),
      line(122, 268, span("A black pearl, slick with peat.", "italic", 9.8)),
      line(122, 282, span("Collect.", "smallcaps", 9.8), span("1d4 pearls.", "regular", 9.8)),
      line(183, 310, span("Peat Ward", "display", 13.5), span("130 GP", "italic", 10.5)),
      ...itemMeta(129, 323, "Wondrous Item, Uncommon", "2 bog pearls", "Arcana, Jeweler’s Tools"),
      line(129, 348, span("It keeps the damp out.", "regular", 9.8)),
      line(122, 380, span("Roster", "display", 13.5)),
      line(122, 395, span("pond skimmer (cr ½, 1d6 min", "smallcaps", 9.8, 0, true)),
      line(122, 407, span("utes).", "smallcaps", 7.8), span("Bog pearl 2 GP. It skates.", "regular", 9.8)),
      // right column: a member
      line(330, 104, span("Mire Lord", "display", 46.5), span("C R 9", "regular", 13)),
      ...bar(330, 136, "Intelligence (Arcana)", "1d6 hours", "15 to 20"),
      line(337, 190, span("Shared Parts.", "display", 13.5), span("Bog pearl, 50 GP each (see Mirefolk).", "regular", 9.8)),
      line(364, 240, span("Reed Crown", "smallcaps", 11.6), span("300 GP", "italic", 10.5)),
      line(330, 258, span("A circlet of living reeds.", "italic", 9.8)),
      line(330, 272, span("Collect.", "smallcaps", 9.8), span("1 crown.", "regular", 9.8)),
    ],
    [seal(124, 250, SEAL.fifteen), seal(333, 240, SEAL.twenty)],
    [flag(122, 310, FLAG.workshop)]
  );

  // Beasts chapter: a table of one-paragraph creatures.
  add(
    16,
    [
      line(72, 122, span("Beasts", "display", 66)),
      line(72, 246, span("Fin and Scale", "display", 46.5)),
      line(82, 278, span("K N O W L E D G E", "regular", 6.5, 82), span("E X T R A C T I O N D C S", "regular", 6.5, 262)),
      line(82, 292, span("Intelligence (Nature)", "regular", 11, 82), span("10", "regular", 11, 262)),
      line(106, 463, span("Fish Scales", "smallcaps", 11.6), span("1 GP", "italic", 10.5)),
      line(72, 482, span("A handful of bright scales.", "italic", 9.8)),
      line(72, 507, span("Collect.", "smallcaps", 9.8), span("1 pouch.", "regular", 9.8)),
      line(72, 653, span("The Beasts", "display", 13.5)),
      line(72, 669, span("greater marsh lurker (cr 3, 3d6 × 10 minutes).", "smallcaps", 9.8), span("Fish scales 4 GP.", "regular", 9.8)),
      line(72, 681, span("Lurker Lure (DC 15, 20 GP): It wriggles.", "regular", 9.8)),
      line(72, 693, span("minnow (cr 0, 1d6 minutes).", "smallcaps", 9.8), span("Fish scales 1 SP.", "regular", 9.8)),
    ],
    [seal(75, 463, SEAL.ten)]
  );

  // Humanoids chapter: a people with aliases and a what-they-carry table.
  add(18, [
    line(72, 122, span("Humanoids", "display", 66)),
    line(72, 232, span("Reed", "display", 34)),
    line(72, 262, span("Walkers", "display", 34), span("C R 1/ 4", "regular", 10.5)),
    line(72, 300, span("“They were here first.”", "quote", 15.8)),
    line(72, 330, span("Reed Walker Pockets", "display", 13.5)),
    line(76, 344, span("d6", "smallcaps", 6.9), span("marshling, marshling scout", "regular", 0.5), span("You find", "smallcaps", 8.6)),
    line(76, 360, span("1 A reed flute, split.", "regular", 9.3)),
    line(76, 375, span("2 A jar of leeches, one", "regular", 9.3)),
    line(101, 386, span("missing.", "regular", 9.3)),
  ]);

  // Part 3: sites.
  add(19, [
    line(38, 46, span("C A R V E T H E C R I T T E R", "regular", 9), span("P A R T 3", "regular", 9)),
    line(35, 180, span("Strange", "display", 88.5)),
    line(35, 256, span("Places", "display", 88.5)),
    line(72, 373, span("Some things can’t be made in a smithy.", "regular", 9.8)),
  ]);
  add(20, [
    line(72, 92, span("The Brine", "display", 30)),
    line(72, 124, span("Bell", "display", 30)),
    line(72, 165, span("A", "regular", 50.1)),
    line(100, 141, span("bell on the sea floor.", "regular", 9.3)),
    line(80, 183, span("At a Glance", "display", 14.3)),
    line(80, 198, span("Keeper", "regular", 9.8), span("The Ringer.", "regular", 9.8)),
    line(72, 393, span("Index of Items", "display", 30)),
    line(72, 420, span("Whale Lamp 11", "regular", 9.8)),
  ]);
  add(21, [line(72, 300, span("Back Cover Blurb", "display", 30)), line(72, 340, span("Buy this book.", "regular", 9.8))]);
  return pages;
}
