// Research helper (#320 batch 3): where does open map data put a named place (a school, a park, a hall)?
// A route that ends "at" a landmark is placed at the nearest cross street (decision 12-16-26); this finds the point.
// Reads the state file in .cache/osm/, no network. Two passes: named ways (centre of their outline) and named nodes.
// Usage: node scripts/research/2026-12-18-find-landmarks.mjs <louisiana|mississippi|alabama> <south,west,north,east> "<regex>" ["<regex>" ...]
// Prints: name | kind tags | lon,lat. Address points are not here: use extractAddresses in lib/osm-pbf.mjs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readTaggedNodes, readWays } from "../../lib/osm-pbf.mjs";

const [state, box, ...patterns] = process.argv.slice(2);
if (!state || !box || patterns.length === 0) {
  console.error("usage: find-landmarks <state> <south,west,north,east> <regex> [<regex> ...]");
  process.exit(1);
}
const [south, west, north, east] = box.split(",").map(Number);
const file = readFileSync(fileURLToPath(new URL(`../../.cache/osm/${state}-latest.osm.pbf`, import.meta.url)));
const res = patterns.map((p) => new RegExp(p, "i"));
const named = (tags) => tags.name && res.some((r) => r.test(tags.name));
const kind = (tags) => ["amenity", "leisure", "building", "shop", "tourism", "historic", "landuse", "place"].filter((k) => tags[k]).map((k) => `${k}=${tags[k]}`).join(" ");

const ways = [];
const wanted = new Set();
readWays(file, ({ id, tags, refs }) => {
  if (!named(tags) || tags.highway) return;
  ways.push({ id, name: tags.name, kind: kind(tags), refs });
  for (const r of refs) wanted.add(r);
});
const at = new Map();
const points = [];
readTaggedNodes(file, (id, lon, lat, tags) => {
  if (wanted.has(id)) at.set(id, [lon, lat]);
  if (named(tags) && lat >= south && lat <= north && lon >= west && lon <= east) points.push({ name: tags.name, kind: kind(tags), at: [lon, lat] });
});
const found = [...points];
for (const w of ways) {
  const pts = w.refs.map((r) => at.get(r)).filter(Boolean);
  if (!pts.length) continue;
  const c = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  if (c[1] >= south && c[1] <= north && c[0] >= west && c[0] <= east) found.push({ name: w.name, kind: w.kind, at: c });
}
for (const f of found) console.log(`${f.name} | ${f.kind} | ${f.at[0].toFixed(5)},${f.at[1].toFixed(5)}`);
console.log(`${found.length} found`);
