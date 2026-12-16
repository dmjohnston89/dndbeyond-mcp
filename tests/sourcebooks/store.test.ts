import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseBook } from "../../src/sourcebooks/loot-the-monster/parser.js";
import {
  allExtractions,
  allItems,
  defaultLootBookPath,
  findCreature,
  loadLootBook,
  nameKey,
  suggestCreatures,
} from "../../src/sourcebooks/loot-the-monster/store.js";
import { fixturePages } from "./fixture.js";

const book = parseBook(fixturePages());

describe("nameKey", () => {
  it("ignores case, punctuation and plurals", () => {
    expect(nameKey("Will-o’-Wisp")).toBe("will o wisp");
    expect(nameKey("Goblins")).toBe(nameKey("goblin"));
    expect(nameKey("Moss")).toBe("moss");
  });
});

describe("findCreature", () => {
  it("finds an entry by name, whatever the case or number", () => {
    expect(findCreature(book, "gloomwhale")).toMatchObject({ entry: { name: "Gloomwhale" }, row: null, filedUnder: null });
    expect(findCreature(book, "Reed Walker")?.entry.name).toBe("Reed Walkers");
  });

  it("finds an entry by the other names it is filed under", () => {
    expect(findCreature(book, "Deepwhale")).toMatchObject({ entry: { name: "Gloomwhale" }, filedUnder: "Gloomwhale" });
    expect(findCreature(book, "marshling scout")?.entry.name).toBe("Reed Walkers");
  });

  it("tells a family from the member that shares its name", () => {
    const lord = book.entries.find((entry) => entry.name === "Mire Lord")!;
    const family = { ...book.entries.find((entry) => entry.name === "Mirefolk")!, name: "Mire Lords", aliases: ["Bog Kings"] };
    const namesakes = { ...book, entries: [family, { ...lord, aliases: ["Bog King"] }] };

    expect(findCreature(namesakes, "mire lord")?.entry.name).toBe("Mire Lord");
    expect(findCreature(namesakes, "Mire Lords")?.entry.name).toBe("Mire Lords");
    expect(findCreature(namesakes, "Bog King")).toMatchObject({ entry: { name: "Mire Lord" }, filedUnder: "Mire Lord" });
    expect(findCreature(namesakes, "Bog Kings")?.entry.name).toBe("Mire Lords");
    expect(findCreature(namesakes, "Elder Mire Lord")?.entry.name).toBe("Mire Lord");
  });

  it("finds one-paragraph creatures inside a family roster or beast table", () => {
    expect(findCreature(book, "pond skimmer")).toMatchObject({ entry: { name: "Mirefolk" }, row: { name: "Pond Skimmer" } });
    expect(findCreature(book, "Greater Marsh Lurker")).toMatchObject({ entry: { name: "Fin and Scale" }, row: { cr: "3" } });
  });

  it("links a family member to the family whose parts it shares", () => {
    expect(findCreature(book, "Mire Lord")?.family?.name).toBe("Mirefolk");
    expect(findCreature(book, "Mirefolk")?.family).toBeNull();
  });

  it("drops an age or rank the book covers under one entry", () => {
    expect(findCreature(book, "elder mire lord")).toMatchObject({ entry: { name: "Mire Lord" }, filedUnder: "Mire Lord" });
    expect(findCreature(book, "Gloomwhale Calf")?.entry.name).toBe("Gloomwhale");
  });

  it("follows the book's index for a name with no entry or row of its own", () => {
    expect(findCreature(book, "bog wisp")).toMatchObject({ entry: { name: "Mirefolk" }, filedUnder: "Mirefolk" });
  });

  it("returns null, with suggestions available, for a creature the book lacks", () => {
    expect(findCreature(book, "tarrasque")).toBeNull();
    expect(findCreature(book, "")).toBeNull();
    expect(suggestCreatures(book, "mire wyrm")).toEqual(expect.arrayContaining(["Mirefolk", "Mire Lord"]));
  });
});

describe("collections", () => {
  it("lists every extraction and crafted item with where it comes from", () => {
    expect(allExtractions(book).map((ref) => `${ref.entry.name}/${ref.extraction.name}`)).toEqual([
      "Gloomwhale/Lamp Oil",
      "Gloomwhale/Song Stone",
      "Mirefolk/Bog Pearl",
      "Mire Lord/Reed Crown",
      "Fin and Scale/Fish Scales",
    ]);
    expect(allItems(book).map((ref) => `${ref.item.name} < ${ref.extraction?.name}`)).toEqual([
      "Whale Lamp < Lamp Oil",
      "Crown of the Drowned Choir < Song Stone",
      "Peat Ward < Bog Pearl",
    ]);
  });
});

describe("loadLootBook", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "loot-store-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("defaults to the user's home directory, outside the repository", () => {
    expect(defaultLootBookPath("/home/dm")).toBe(join("/home/dm", ".dndbeyond-mcp", "sourcebooks", "loot-the-monster.json"));
  });

  it("returns null when nothing has been imported", async () => {
    expect(await loadLootBook(join(dir, "missing.json"))).toBeNull();
  });

  it("loads an imported book and ignores one from an older schema", async () => {
    const path = join(dir, "book.json");
    await writeFile(path, JSON.stringify(book));
    expect((await loadLootBook(path))?.entries).toHaveLength(book.entries.length);

    const stale = join(dir, "stale.json");
    await writeFile(stale, JSON.stringify({ ...book, schemaVersion: 0 }));
    expect(await loadLootBook(stale)).toBeNull();
  });
});
