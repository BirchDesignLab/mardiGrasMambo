// Rewrites the model's data files (data/edition.json, data/regions/**, data/publishers.json,
// data/organisers.json, data/ids.json) in the one canonical layout.
// Usage: node scripts/format-data.mjs [--check] [--root <dir>]
//   --check   changes nothing; lists each file not in the layout and exits 1 if there is one
//   --root    the folder that holds data/ (default: this checkout)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatJson } from "../lib/format-data.mjs";
import { modelFiles } from "../lib/data-files.mjs";

let check = false;
let root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--check") check = true;
  else if (args[i] === "--root" && args[i + 1]) root = args[++i];
  else {
    console.error("usage: node scripts/format-data.mjs [--check] [--root <dir>]");
    process.exit(1);
  }
}

let off = 0;
const files = modelFiles(root);
for (const path of files) {
  const text = readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
  const canonical = formatJson(JSON.parse(text));
  if (text === canonical) continue;
  off++;
  if (check) console.log(`${path}: not in the canonical layout; run node scripts/format-data.mjs`);
  else {
    writeFileSync(join(root, path), canonical);
    console.log(`formatted ${path}`);
  }
}
console.log(`${files.length} files, ${off} ${check ? "not in the layout" : "rewritten"}`);
process.exit(check && off ? 1 : 0);
