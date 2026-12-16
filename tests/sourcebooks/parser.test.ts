import { describe, expect, it } from "vitest";
import { parseBook, parseItemMeta, rarityOf, titleCase } from "../../src/sourcebooks/loot-the-monster/parser.js";
import { fixturePages } from "./fixture.js";

const book = parseBook(fixturePages(), { importedAt: "2026-01-01T00:00:00.000Z" });
const entry = (name: string) => {
  const found = book.entries.find((e) => e.name === name);
  if (!found) throw new Error(`no entry ${name}; have ${book.entries.map((e) => e.name).join(", ")}`);
  return found;
};

describe("parseBook", () => {
  it("reads the book title and stamps the import", () => {
    expect(book.title).toBe("Carve the Critter");
    expect(book.importedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(book.warnings).toHaveLength(1); // the one seal the fixture leaves undecodable
  });

  it("finds every entry, with chapter and printed page", () => {
    expect(book.entries.map((e) => [e.name, e.chapter, e.page])).toEqual([
      ["Gloomwhale", "monsters", 11],
      ["Mirefolk", "monsters", 12],
      ["Mire Lord", "monsters", 12],
      ["Fin and Scale", "beasts", 15],
      ["Reed Walkers", "humanoids", 17],
    ]);
  });

  it("reads the stat bar, CR, hidden aliases, quote and traits", () => {
    const whale = entry("Gloomwhale");
    expect(whale).toMatchObject({
      cr: "12",
      isFamily: false,
      aliases: ["Deepwhale"],
      knowledge: "Intelligence (Nature)",
      harvestTime: "2d4 hours",
      extractionDcs: "10 to 25",
      quote: "“It sings. Then it sinks you.”",
    });
    expect(whale.traits).toEqual([
      { name: "Sunk", text: "A gloomwhale that dies at sea goes down within the hour." },
    ]);
  });

  it("reads extractions with price, description and labelled lines", () => {
    const [oil, stone] = entry("Gloomwhale").extractions;
    expect(oil).toMatchObject({
      name: "Lamp Oil",
      price: "5 GP each, 9 lb.",
      description: "Pale oil that glows faintly in the jar.",
      collect: "2 jars.",
      failure: "",
      use: "Burns for a 10-foot-wide glow all night.",
    });
    expect(stone).toMatchObject({
      name: "Song Stone",
      price: "900 GP · Calf 90 GP",
      collect: "1, within a day.",
      failure: "It cracks.",
    });
  });

  it("decodes drawn DC seals from each entry's DC range", () => {
    expect(entry("Gloomwhale").extractions.map((x) => [x.dc, x.overkill])).toEqual([
      [10, false],
      [25, true],
    ]);
    expect(entry("Mirefolk").extractions[0].dc).toBe(15);
    expect(entry("Fin and Scale").extractions[0].dc).toBe(10);
    // Seen only on an entry whose range can't pin it down: left undecoded rather than guessed.
    expect(entry("Mire Lord").extractions[0].dc).toBeNull();
  });

  it("reads crafted items, including a wrapped name, and decodes their craft flags", () => {
    const [oil, stone] = entry("Gloomwhale").extractions;
    expect(oil.items).toEqual([
      {
        name: "Whale Lamp",
        price: "60 GP",
        craft: "fieldcraft",
        type: "Gear, Common",
        rarity: "Common",
        parts: "1 jar of lamp oil",
        site: null,
        proficiency: "Tinker’s Tools",
        text: "A lamp that never smokes.",
      },
    ]);
    expect(stone.items[0]).toMatchObject({
      name: "Crown of the Drowned Choir",
      price: "41,000 GP",
      craft: "lorecraft",
      rarity: "Very Rare",
      type: "Wondrous Item, Very Rare (requires attunement)",
      site: "The Brine Bell",
      proficiency: "Nature, Jeweler’s Tools",
    });
    expect(entry("Mirefolk").extractions[0].items[0]).toMatchObject({ name: "Peat Ward", craft: "workshop" });
  });

  it("attaches margin notes to the entry beside them", () => {
    expect(entry("Gloomwhale").notes).toEqual(["Bring a bigger boat."]);
  });

  it("reads families, their intro and roster rows", () => {
    const family = entry("Mirefolk");
    expect(family.isFamily).toBe(true);
    expect(family.extractionDcs).toBe("15");
    expect(family.intro).toBe("Bog spirits of every size, from bog wisp to mire lord.");
    expect(family.rows).toEqual([
      { name: "Pond Skimmer", cr: "½", harvestTime: "1d6 minutes", text: "Bog pearl 2 GP. It skates." },
    ]);
    expect(entry("Mire Lord").traits[0]).toEqual({
      name: "Shared Parts",
      text: "Bog pearl, 50 GP each (see Mirefolk).",
    });
  });

  it("reads beast tables as rows under shared extractions", () => {
    const beasts = entry("Fin and Scale");
    expect(beasts.extractions.map((x) => x.name)).toEqual(["Fish Scales"]);
    expect(beasts.rows).toEqual([
      {
        name: "Greater Marsh Lurker",
        cr: "3",
        harvestTime: "3d6 × 10 minutes",
        text: "Fish scales 4 GP. Lurker Lure (DC 15, 20 GP): It wriggles.",
      },
      { name: "Minnow", cr: "0", harvestTime: "1d6 minutes", text: "Fish scales 1 SP." },
    ]);
  });

  it("reads peoples: wrapped title, aliases and the what-they-carry table", () => {
    const people = entry("Reed Walkers");
    expect(people.cr).toBe("1/4");
    expect(people.aliases).toEqual(["Marshling", "Marshling Scout"]);
    expect(people.tables).toEqual([
      {
        title: "Reed Walker Pockets",
        die: "d6",
        rows: [
          { roll: "1", text: "A reed flute, split." },
          { roll: "2", text: "A jar of leeches, one missing." },
        ],
      },
    ]);
    expect(people.body).toEqual([]);
  });

  it("reads the A-to-Z index, joining wrapped names and marking families", () => {
    expect(book.index).toEqual([
      { name: "Gloomwhale", page: 11, isFamily: false },
      { name: "Greater Marsh Lurker", page: 15, isFamily: false },
      { name: "Mirefolk", page: 12, isFamily: true },
      { name: "Pond Skimmer", page: 12, isFamily: false },
      { name: "Bog Wisp", page: 12, isFamily: false },
    ]);
  });

  it("reads rules sections, rejoining drop caps and hyphenated words, keeping table rows", () => {
    expect(book.rules).toEqual([
      { title: "Cutting", text: "Any cook can carve. Few do it well, and fewer survive the attempt." },
      { title: "Carving Time", text: "Size | Time\nSmall | 2 minutes\nHuge | 2 hours" },
    ]);
  });

  it("reads Lorecraft sites and drops the back-of-book item index", () => {
    expect(book.sites.map((s) => s.name)).toEqual(["Lorecraft Sites", "The Brine Bell"]);
    expect(book.sites[1].text).toBe("A bell on the sea floor.\n\n## At a Glance\n\nKeeper | The Ringer.");
  });
});

describe("parser helpers", () => {
  it("title-cases names that have no capitals of their own", () => {
    expect(titleCase("swarm of bats")).toBe("Swarm of Bats");
    expect(titleCase("saber-toothed tiger")).toBe("Saber-Toothed Tiger");
    expect(titleCase("Already Cased")).toBe("Already Cased");
  });

  it("splits an item's meta line on its labels", () => {
    expect(parseItemMeta("ITEM Potion, Rare · PARTS 1 gland (kept cold) · SITE The Forge · PROFICIENCY Nature, Brewer’s Supplies")).toEqual({
      type: "Potion, Rare",
      parts: "1 gland (kept cold)",
      site: "The Forge",
      proficiency: "Nature, Brewer’s Supplies",
    });
    expect(parseItemMeta("ITEM Gear · PARTS 2 teeth · PROFICIENCY Survival").site).toBeNull();
  });

  it("finds rarity without mistaking Very Rare or Uncommon", () => {
    expect(rarityOf("Wondrous Item, Very Rare (requires attunement)")).toBe("Very Rare");
    expect(rarityOf("Consumable, Uncommon")).toBe("Uncommon");
    expect(rarityOf("Gear")).toBeNull();
  });
});
