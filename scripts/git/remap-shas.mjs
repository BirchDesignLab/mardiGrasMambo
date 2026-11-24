// One-off (11-24-26): after a history rewrite, swap old short commit ids for new ones in text files.
// The map file has one "old new" pair of full ids per line. Only 7 to 40 character hex runs that
// start an old id, bounded on both sides, are replaced; the new id keeps the same length.
//
// Usage: node scripts/git/remap-shas.mjs <map file> <file>...
import { readFileSync, writeFileSync } from "node:fs";

const [mapFile, ...files] = process.argv.slice(2);
if (!mapFile || !files.length) {
  console.error("usage: node scripts/git/remap-shas.mjs <map file> <file>...");
  process.exit(1);
}

const pairs = readFileSync(mapFile, "utf8").split(/\r?\n/).filter(Boolean).map((l) => l.split(" "));
const lookup = (id) => {
  const hits = pairs.filter(([old]) => old.startsWith(id));
  return hits.length === 1 ? hits[0][1].slice(0, id.length) : null;
};

for (const file of files) {
  const text = readFileSync(file, "utf8");
  let count = 0;
  const out = text.replace(/\b[0-9a-f]{7,40}\b/g, (id) => {
    const next = lookup(id);
    if (!next) return id;
    count++;
    return next;
  });
  if (count) writeFileSync(file, out);
  console.log(`${count}\t${file}`);
}
