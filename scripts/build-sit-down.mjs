// Finds the benches, parks, squares and plazas beside every traced route and writes them into
// data/routes/<group>.geojson as properties.sitDown { benches, places }, or removes sitDown when
// a route has none. From open map data, labeled so on the page; nothing here is checked by hand.
//
// Rerun once a year with the state file, after scripts/trace-routes.mjs (a re-trace keeps the
// old sitDown only when the route definition did not change).
//
// Usage: node scripts/build-sit-down.mjs [state file]
// The state file is the one scripts/build-street-extract.mjs describes. No network.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractSeats } from "../lib/osm-pbf.mjs";
import { sitDownSpots } from "../lib/sit-down.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const input = process.argv[2] ?? `${root}.cache/osm/mississippi-latest.osm.pbf`;
const dir = `${root}data/routes/`;

const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".geojson")).sort() : [];
const routes = files.map((f) => ({ file: f, feature: JSON.parse(readFileSync(dir + f, "utf8")) }));
if (routes.length === 0) {
  console.log("no route files in data/routes");
  process.exit(0);
}

let state;
try {
  state = readFileSync(input);
} catch {
  console.error("state file not found; see the top of scripts/build-street-extract.mjs for where to get it");
  process.exit(1);
}

// The routes' own extent with a 1 km margin, so a new region needs no edit here.
const all = routes.flatMap((r) => r.feature.geometry.coordinates);
const pad = 1000 / 111320;
const bbox = [
  Math.min(...all.map((c) => c[1])) - pad,
  Math.min(...all.map((c) => c[0])) - pad * 1.2,
  Math.max(...all.map((c) => c[1])) + pad,
  Math.max(...all.map((c) => c[0])) + pad * 1.2,
];
const seats = extractSeats(state, bbox);
console.log(`${seats.benches.length} benches and ${seats.places.length} parks, squares and plazas read`);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let changed = 0;
for (const { file, feature } of routes) {
  const found = sitDownSpots(seats, feature.geometry.coordinates, feature.properties.legs);
  const before = feature.properties.sitDown;
  if (found.benches.length === 0 && found.places.length === 0) delete feature.properties.sitDown;
  else feature.properties.sitDown = found;
  if (!same(before, feature.properties.sitDown)) {
    writeFileSync(dir + file, JSON.stringify(feature, null, 2) + "\n");
    changed++;
  }
  const names = found.places.map((p) => `${p.name || `unnamed ${p.kind}`} (${p.metres} m)`).join(", ");
  console.log(`${feature.properties.group}: ${found.benches.length} benches; ${names || "no parks"}`);
}
console.log(`${changed} route files written`);
