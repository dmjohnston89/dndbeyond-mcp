#!/usr/bin/env node
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultLootBookPath, importLootBook } from "../sourcebooks/loot-the-monster/store.js";

export interface LootImportCliOptions {
  help: boolean;
  pdfPath: string | null;
  outputPath: string;
}

export const LOOT_IMPORT_USAGE = `Usage: npm run loot:import -- <path to Loot the Monster PDF> [--output <file>]

Imports your own copy of Loot the Monster (Immersive Adventures) so the loot tools
can look up harvests, prices and crafted items. The result is a JSON file on this
machine only; the book's content is not part of dndbeyond-mcp.

Options:
  --output <file>  Output JSON file (default: ~/.dndbeyond-mcp/sourcebooks/loot-the-monster.json)
  --help           Show this help message`;

export function parseLootImportArgs(args: string[], homeDir?: string): LootImportCliOptions {
  let outputPath = defaultLootBookPath(homeDir);
  let pdfPath: string | null = null;
  let help = false;
  let outputSeen = false;

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--help") {
      help = true;
      continue;
    }
    if (arg === "--output") {
      if (outputSeen) throw new Error("--output may only be specified once");
      const value = args[++index];
      if (!value || value.startsWith("--")) throw new Error("--output requires a file path");
      outputPath = resolve(value);
      outputSeen = true;
      continue;
    }
    if (arg.startsWith("--")) throw new Error(`Unknown argument: ${arg}`);
    if (pdfPath !== null) throw new Error("Only one PDF may be imported at a time");
    pdfPath = resolve(arg);
  }

  if (!help && pdfPath === null) throw new Error("A path to the Loot the Monster PDF is required");
  return { help, pdfPath, outputPath };
}

async function main(): Promise<void> {
  const options = parseLootImportArgs(process.argv.slice(2));
  if (options.help || options.pdfPath === null) {
    console.log(LOOT_IMPORT_USAGE);
    return;
  }
  const summary = await importLootBook(options.pdfPath, options.outputPath, (message) => console.error(message));
  console.log(
    `Imported ${summary.entries} entries, ${summary.extractions} extractions, ${summary.items} crafted items ` +
      `and ${summary.sites} Lorecraft site sections to ${summary.path}`
  );
  for (const warning of summary.warnings) console.warn(`Warning: ${warning}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(`\n${LOOT_IMPORT_USAGE}`);
    process.exit(1);
  });
}
