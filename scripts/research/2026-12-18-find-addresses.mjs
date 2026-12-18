// Research helper (#320 batch 3): address points on a street in a box, from the state file in .cache/osm/. No network.
// Usage: node scripts/research/2026-12-18-find-addresses.mjs <louisiana|mississippi|alabama> <south,west,north,east> "<street regex>" [number ...]
// Prints each address point on a matching street (all of them, or only those whose number is listed).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractAddresses } from "../../lib/osm-pbf.mjs";

const [state, box, street, ...numbers] = process.argv.slice(2);
if (!state || !box || !street) {
  console.error("usage: find-addresses <state> <south,west,north,east> <street regex> [number ...]");
  process.exit(1);
}
const file = readFileSync(fileURLToPath(new URL(`../../.cache/osm/${state}-latest.osm.pbf`, import.meta.url)));
const re = new RegExp(street, "i");
const want = new Set(numbers.map(Number));
const found = extractAddresses(file, box.split(",").map(Number)).filter((a) => re.test(a.street) && (want.size === 0 || want.has(a.number)));
for (const a of found.sort((x, y) => x.number - y.number)) console.log(`${a.number} ${a.street} | ${a.at[0].toFixed(5)},${a.at[1].toFixed(5)}`);
console.log(`${found.length} found`);
