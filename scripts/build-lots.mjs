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
// The area read is the traced routes' own extent plus the margin (data/parades.json regions carry
// no box), so a new region needs no edit here.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractLots } from "../lib/osm-pbf.mjs";
import { lotsNear, sameLots } from "../lib/lots.mjs";

const MARGIN_KM = 1;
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
const lots = extractLots(state, bbox);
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
  if (JSON.stringify(before) !== JSON.stringify(feature.properties.lots)) {
    writeFileSync(dir + file, JSON.stringify(feature, null, 2) + "\n");
    changed++;
  }
  console.log(`${feature.properties.group}: ${list.length === 0 ? "none" : `${list.length} lots, ${list.filter((l) => l.boxedIn).length} boxed in`}`);
}
console.log(`${changed} route files written`);
