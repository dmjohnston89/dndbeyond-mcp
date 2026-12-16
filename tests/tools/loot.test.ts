import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseBook } from "../../src/sourcebooks/loot-the-monster/parser.js";
import {
  LOOT_NOT_IMPORTED,
  getLootRules,
  getLorecraftSite,
  getMonsterLoot,
  importLootTheMonster,
  searchLoot,
} from "../../src/tools/loot.js";
import { fixturePages } from "../sourcebooks/fixture.js";

let dir: string;
let options: { bookPath: string };
const out = (result: { content: Array<{ type: "text"; text: string }> }) => result.content[0].text;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "loot-tools-"));
  options = { bookPath: join(dir, "book.json") };
  await writeFile(options.bookPath, JSON.stringify(parseBook(fixturePages())));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("before the book is imported", () => {
  it("every read tool explains how to import it", async () => {
    const missing = { bookPath: join(dir, "nope.json") };
    for (const result of [
      await getMonsterLoot({ monsterName: "Gloomwhale" }, missing),
      await searchLoot({ query: "oil" }, missing),
      await getLootRules({}, missing),
      await getLorecraftSite({}, missing),
    ]) {
      expect(out(result)).toBe(LOOT_NOT_IMPORTED);
    }
  });
});

describe("get_monster_loot", () => {
  it("returns the whole entry: checks, extractions, crafted items and notes", async () => {
    const text = out(await getMonsterLoot({ monsterName: "gloomwhale" }, options));
    expect(text).toContain("# Gloomwhale — CR 12");
    expect(text).toContain("_Loot the Monster, p. 11_");
    expect(text).toContain("Also covers: Deepwhale");
    expect(text).toContain("**Knowledge:** Intelligence (Nature) · **Harvest time:** 2d4 hours · **Extraction DCs:** 10 to 25");
    expect(text).toContain("**Sunk.** A gloomwhale that dies at sea");
    expect(text).toContain("### Lamp Oil — DC 10 · 5 GP each, 9 lb.");
    expect(text).toContain("- **Collect:** 2 jars.");
    expect(text).toContain("#### Crafted item: Whale Lamp (Fieldcraft) — 60 GP");
    expect(text).toContain("### Song Stone — DC 25 (Overkill) · 900 GP · Calf 90 GP");
    expect(text).toContain("- **Failure:** It cracks.");
    expect(text).toContain("#### Crafted item: Crown of the Drowned Choir (Lorecraft) — 41,000 GP");
    expect(text).toContain("Site: The Brine Bell");
    expect(text).toContain("- Bring a bigger boat.");
  });

  it("says which entry covers an alias", async () => {
    const text = out(await getMonsterLoot({ monsterName: "Marshling" }, options));
    expect(text).toContain('"Marshling" is covered by the book\'s **Reed Walkers** entry.');
    expect(text).toContain("## Reed Walker Pockets (d6)");
    expect(text).toContain("2. A jar of leeches, one missing.");
  });

  it("adds the family's shared parts to a member", async () => {
    const text = out(await getMonsterLoot({ monsterName: "Mire Lord" }, options));
    expect(text).toContain("### Reed Crown — DC not decoded · 300 GP");
    expect(text).toContain("**Shared Parts.** Bog pearl, 50 GP each (see Mirefolk).");
    expect(text).toContain("# Mirefolk (family)");
    expect(text).toContain("### Bog Pearl — DC 15 · 20 GP each");
    expect(text).not.toContain("Pond Skimmer");
  });

  it("shows a table creature's own row with the table's shared parts", async () => {
    const text = out(await getMonsterLoot({ monsterName: "greater marsh lurker" }, options));
    expect(text).toContain("# Greater Marsh Lurker — CR 3");
    expect(text).toContain("**Harvest time:** 3d6 × 10 minutes");
    expect(text).toContain("Lurker Lure (DC 15, 20 GP)");
    expect(text).toContain("### Fish Scales — DC 10 · 1 GP");
    expect(text).not.toContain("Minnow");
  });

  it("suggests close names when nothing matches", async () => {
    const text = out(await getMonsterLoot({ monsterName: "mire wyrm" }, options));
    expect(text).toContain('No Loot the Monster entry found for "mire wyrm"');
    expect(text).toContain("Mire Lord");
  });
});

describe("search_loot", () => {
  it("finds parts, items and table creatures by keyword", async () => {
    const text = out(await searchLoot({ query: "lamp" }, options));
    expect(text).toContain("2 matches");
    expect(text).toContain("Crafted item: Whale Lamp (Fieldcraft)");
    expect(text).toContain("### Lamp Oil — DC 10");
    expect(out(await searchLoot({ query: "wriggles" }, options))).toContain("**Greater Marsh Lurker** (CR 3");
  });

  it("filters crafted items by rarity, craft, site and proficiency", async () => {
    expect(out(await searchLoot({ rarity: "very rare" }, options))).toContain("Crown of the Drowned Choir");
    expect(out(await searchLoot({ craft: "workshop" }, options))).toContain("Peat Ward");
    expect(out(await searchLoot({ site: "brine" }, options))).toContain("Crown of the Drowned Choir");
    const jeweler = out(await searchLoot({ proficiency: "jeweler" }, options));
    expect(jeweler).toContain("2 matches");
    expect(jeweler).not.toContain("Whale Lamp");
  });

  it("filters by harvest DC and by kind, and lists compactly past three matches", async () => {
    const easy = out(await searchLoot({ kind: "part", maxDc: 15 }, options));
    expect(easy).toContain("3 matches");
    expect(easy).not.toContain("Song Stone");
    expect(easy).not.toContain("Reed Crown"); // an undecoded DC never passes a DC filter

    const everything = out(await searchLoot({ kind: "part" }, options));
    expect(everything).toContain("- **Bog Pearl** — part (DC 15, 20 GP each). From Mirefolk, p. 12. Makes: Peat Ward.");
    expect(everything).toContain("Use get_monster_loot");
    expect(out(await searchLoot({ kind: "part", limit: 2 }, options))).toContain("5 matches in Loot the Monster (showing 2)");
  });

  it("says so when nothing matches", async () => {
    expect(out(await searchLoot({ query: "zeppelin" }, options))).toBe("No Loot the Monster parts or items match those filters.");
  });
});

describe("get_loot_rules", () => {
  it("lists sections, then returns one by title or by keyword in its text", async () => {
    expect(out(await getLootRules({}, options))).toContain("- Carving Time");
    expect(out(await getLootRules({ topic: "carving time" }, options))).toBe("# Carving Time\n\nSize | Time\nSmall | 2 minutes\nHuge | 2 hours");
    expect(out(await getLootRules({ topic: "cook" }, options))).toContain("# Cutting");
    expect(out(await getLootRules({ topic: "taxes" }, options))).toContain('No rules section matches "taxes"');
  });
});

describe("get_lorecraft_site", () => {
  it("lists sites with how many items each makes", async () => {
    expect(out(await getLorecraftSite({}, options))).toContain("- The Brine Bell (p. 19) — 1 item(s) made here");
  });

  it("returns a site with the items made there", async () => {
    const text = out(await getLorecraftSite({ siteName: "brine" }, options));
    expect(text).toContain("# The Brine Bell");
    expect(text).toContain("Keeper | The Ringer.");
    expect(text).toContain("## Items made here");
    expect(text).toContain("**Crown of the Drowned Choir**");
    expect(out(await getLorecraftSite({ siteName: "atlantis" }, options))).toContain('No Lorecraft site matches "atlantis"');
  });
});

describe("import_loot_the_monster", () => {
  it("reports a bad path instead of throwing", async () => {
    const text = out(await importLootTheMonster({ pdfPath: join(dir, "missing.pdf") }, { bookPath: join(dir, "out.json") }));
    expect(text).toContain("Could not import that PDF");
  });
});
