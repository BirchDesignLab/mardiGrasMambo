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
// here.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { extractRoads } from "../lib/osm-pbf.mjs";
import { groupRegions, readPerRegion } from "../lib/region-files.mjs";
import { boxedInStreets } from "../lib/boxed-in-build.mjs";
import { feetWords } from "../lib/distance-words.mjs";
import { markWorked } from "../lib/trace-write.mjs";

const MARGIN_KM = 2;
const root = fileURLToPath(new URL("..", import.meta.url));
// A state file given on the command line is used for every region; otherwise each region's own.
const input = process.argv[2] ?? null;
const { regions, events } = flat(readModel(root));
const dir = `${root}data/routes/`;

const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".geojson")).sort() : [];
const routes = files.map((f) => ({ file: f, feature: JSON.parse(readFileSync(dir + f, "utf8")) }));
if (routes.length === 0) {
  console.log("no route files in data/routes");
  process.exit(0);
}

let found;
try {
  found = readPerRegion(root, routes, regions, MARGIN_KM, (state, bbox) => extractRoads(state, bbox), input, groupRegions(events));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const roads = found.flat();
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
  const seen = feature.properties.worked?.boxedIn === feature.properties.defHash;
  markWorked(feature.properties, "boxedIn");
  if (!seen || !same(before, feature.properties.boxedIn)) {
    writeFileSync(dir + file, JSON.stringify(feature, null, 2) + "\n");
    changed++;
  }
  const n = found.streets.length;
  console.log(`${feature.properties.group}: ${n === 0 ? "none" : `${n} lines, ${feetWords(found.metres)}`}`);
}
console.log(`${changed} route files written`);
