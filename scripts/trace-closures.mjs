// Usage: node scripts/trace-closures.mjs
// Run it after typing or changing a notice's "draw" in data/parades.json (a closure's streets,
// each { along, from, to } or { on, at }), and again after a new street extract.
// Traces every notice that has a draw from the local street extract of its region (.cache/osm/streets-<region>.json,
// made by scripts/build-street-extract.mjs; no network) and writes data/closures.json.
// Street spellings, aliases and the search box come from the route definitions of the notice's
// parades (data/route-defs.json). A review mark of developer-reviewed is kept while the draw is
// unchanged. A notice that fails is reported and left out; the data check then flags it.
import { readFileSync, writeFileSync } from "node:fs";
import { traceClosure, readEarlierClosures } from "../lib/closure-line.mjs";
import { defHash } from "../lib/street-data.mjs";
import { applyAliases, bridgeGaps } from "../lib/osm-pbf.mjs";
import { regionOfBox, extractReader } from "../lib/region-files.mjs";

const root = new URL("../", import.meta.url);
const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const data = readJson("data/parades.json");
const defs = readJson("data/route-defs.json");
const extractOf = extractReader(root);
const earlier = readEarlierClosures(new URL("data/closures.json", root));

const norm = (s) => s.trim().toLowerCase();

// The ways one notice can use: its parades' route boxes and aliases, every street the draw names.
function waysFor(notice) {
  const groups = notice.parades
    .map((id) => data.parades.find((p) => p.id === id)?.route?.group)
    .filter(Boolean);
  const routeDefs = [...new Set(groups)].map((g) => defs.routes?.[g]).filter(Boolean);
  if (routeDefs.length === 0) throw new Error("no route definition for its parades, so no search box");
  const south = Math.min(...routeDefs.map((d) => d.bbox[0]));
  const west = Math.min(...routeDefs.map((d) => d.bbox[1]));
  const north = Math.max(...routeDefs.map((d) => d.bbox[2]));
  const east = Math.max(...routeDefs.map((d) => d.bbox[3]));
  const aliases = {};
  for (const d of routeDefs) {
    for (const [name, others] of Object.entries(d.aliases ?? {})) aliases[name] = [...new Set([...(aliases[name] ?? []), ...others])];
  }
  const wanted = new Set(notice.draw.flatMap((i) => Object.values(i)).map(norm));
  for (const [name, others] of Object.entries(aliases)) {
    if (wanted.has(norm(name))) for (const o of others) wanted.add(norm(o));
  }
  const extract = extractOf(regionOfBox([south, west, north, east], data.regions));
  if (!extract) throw new Error("no street extract for this region; run scripts/build-street-extract.mjs");
  const inBox = extract.streets.filter(
    (w) =>
      wanted.has(norm(w.name)) &&
      w.geometry.some(([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east),
  );
  const gap = Math.max(0, ...routeDefs.map((d) => d.bridgeGapsMetres ?? 0));
  return bridgeGaps(applyAliases(inBox, aliases), gap || undefined);
}

const closures = {};
let failed = 0;
for (const notice of data.notices ?? []) {
  if (!notice.draw) continue;
  try {
    const traced = traceClosure(notice.draw, waysFor(notice));
    const hash = defHash(notice.draw);
    const kept = earlier[notice.id]?.defHash === hash && earlier[notice.id].review === "developer-reviewed";
    closures[notice.id] = { ...traced, defHash: hash, review: kept ? "developer-reviewed" : "unreviewed" };
    console.log(`${notice.id}: ${traced.lines.length} lines, ${traced.points.length} points`);
  } catch (e) {
    console.log(`${notice.id}: FAILED ${e.message}`);
    failed++;
  }
}
writeFileSync(
  new URL("data/closures.json", root),
  JSON.stringify({ attribution: "\u00a9 OpenStreetMap contributors", closures }, null, 2) + "\n",
);
console.log(`traced ${Object.keys(closures).length}, failed ${failed}`);
process.exit(failed ? 1 : 0);
