import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseLootImportArgs } from "../../src/scripts/import-loot-the-monster.js";

describe("parseLootImportArgs", () => {
  it("takes the PDF path and defaults the output to ~/.dndbeyond-mcp/sourcebooks", () => {
    expect(parseLootImportArgs(["book.pdf"], "/home/dm")).toEqual({
      help: false,
      pdfPath: resolve("book.pdf"),
      outputPath: join("/home/dm", ".dndbeyond-mcp", "sourcebooks", "loot-the-monster.json"),
    });
  });

  it("accepts a custom --output file", () => {
    expect(parseLootImportArgs(["book.pdf", "--output", "/tmp/ltm.json"], "/home/dm").outputPath).toBe(resolve("/tmp/ltm.json"));
  });

  it("allows --help without a PDF", () => {
    expect(parseLootImportArgs(["--help"], "/home/dm")).toMatchObject({ help: true, pdfPath: null });
  });

  it("rejects a missing PDF, a second PDF, a bare --output and unknown flags", () => {
    expect(() => parseLootImportArgs([], "/home/dm")).toThrow("A path to the Loot the Monster PDF is required");
    expect(() => parseLootImportArgs(["a.pdf", "b.pdf"], "/home/dm")).toThrow("Only one PDF may be imported at a time");
    expect(() => parseLootImportArgs(["a.pdf", "--output"], "/home/dm")).toThrow("--output requires a file path");
    expect(() => parseLootImportArgs(["a.pdf", "--output", "/a", "--output", "/b"], "/home/dm")).toThrow("--output may only be specified once");
    expect(() => parseLootImportArgs(["a.pdf", "--fast"], "/home/dm")).toThrow("Unknown argument: --fast");
  });
});
