// Works out the boxed-in streets of every traced route and writes them into
// data/routes/<group>.geojson as properties.boxedIn { streets, metres, review }, or removes
// boxedIn when a route boxes nothing in. Estimates from open map data, labeled as such.
//
// Rerun this after scripts/trace-routes.mjs: that script carries the old boxedIn forward, so a
// route whose line changed keeps stale streets until this runs.
// A "developer-reviewed" mark is kept when the streets did not change.
//
// Usage: node scripts/build-boxed-in.mjs [state file]
// The state file is the one scripts/build-street-extract.mjs describes. No network.
// The area read is the traced routes' own extent plus the margin, so a new region needs no edit
// here (data/parades.json regions carry no box).
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractRoads } from "../lib/osm-pbf.mjs";
import { boxedInStreets } from "../lib/boxed-in-build.mjs";

const MARGIN_KM = 2;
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

const all = routes.flatMap((r) => r.feature.geometry.coordinates);
const pad = (MARGIN_KM * 1000) / 111320;
const bbox = [
  Math.min(...all.map((c) => c[1])) - pad,
  Math.min(...all.map((c) => c[0])) - pad * 1.2,
  Math.max(...all.map((c) => c[1])) + pad,
  Math.max(...all.map((c) => c[0])) + pad * 1.2,
];
const roads = extractRoads(state, bbox);
console.log(`${roads.length} roads read`);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let changed = 0;
for (const { file, feature } of routes) {
  const found = boxedInStreets(roads, feature.geometry.coordinates, { marginKm: MARGIN_KM });
  const before = feature.properties.boxedIn;
  if (found.streets.length === 0) {
    delete feature.properties.boxedIn;
  } else {
    const keep = before?.review === "developer-reviewed" && same(before.streets, found.streets);
    feature.properties.boxedIn = { streets: found.streets, metres: found.metres, review: keep ? "developer-reviewed" : "unreviewed" };
  }
  if (!same(before, feature.properties.boxedIn)) {
    writeFileSync(dir + file, JSON.stringify(feature, null, 2) + "\n");
    changed++;
  }
  const n = found.streets.length;
  console.log(`${feature.properties.group}: ${n === 0 ? "none" : `${n} lines, ${found.metres} m`}`);
}
console.log(`${changed} route files written`);
