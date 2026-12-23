// Finds the parking lots near every traced route and writes them into
// data/routes/<group>.geojson as properties.lots { list, review }, or removes lots when a route
// has none near it. From open map data, labeled so on the page; nothing here is checked by hand
// until the developer looks at each town's lots and marks the review "developer-reviewed".
//
// Run after scripts/trace-routes.mjs and scripts/build-boxed-in.mjs: a lot is marked boxedIn
// from the route's boxedIn streets, and a re-trace carries the old lots only while the route
// definition is unchanged.
// A "developer-reviewed" mark is kept when the list of lot ids did not change.
//
// Usage: node scripts/build-lots.mjs [state file]
// The state file is the one scripts/build-street-extract.mjs describes. No network.
// The area read is the traced routes' own extent plus the margin, so a new region needs no edit
// here.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { extractLots } from "../lib/osm-pbf.mjs";
import { groupRegions, readPerRegion } from "../lib/region-files.mjs";
import { lotsNear, sameLots } from "../lib/lots.mjs";
import { markWorked } from "../lib/trace-write.mjs";

const MARGIN_KM = 1;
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
  found = readPerRegion(root, routes, regions, MARGIN_KM, (state, bbox) => extractLots(state, bbox), input, groupRegions(events));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const lots = found.flat();
console.log(`${lots.length} open parking lots read`);

let changed = 0;
for (const { file, feature } of routes) {
  const before = feature.properties.lots;
  const list = lotsNear(lots, feature.geometry.coordinates, { boxedIn: feature.properties.boxedIn?.streets ?? null });
  if (list.length === 0) {
    delete feature.properties.lots;
  } else {
    const keep = before?.review === "developer-reviewed" && sameLots(before.list, list);
    feature.properties.lots = { list, review: keep ? "developer-reviewed" : "unreviewed" };
  }
  const seen = feature.properties.worked?.lots === feature.properties.defHash;
  markWorked(feature.properties, "lots");
  if (!seen || JSON.stringify(before) !== JSON.stringify(feature.properties.lots)) {
    writeFileSync(dir + file, JSON.stringify(feature, null, 2) + "\n");
    changed++;
  }
  console.log(`${feature.properties.group}: ${list.length === 0 ? "none" : `${list.length} lots, ${list.filter((l) => l.boxedIn).length} boxed in`}`);
}
console.log(`${changed} route files written`);
