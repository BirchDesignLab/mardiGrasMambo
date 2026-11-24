// Works out the boxed-in area of every traced route and writes it into data/routes/*.geojson as
// properties.boxedIn: { kind, ring, review }. A route with no area has the property removed. A
// developer review is kept when the ring did not change.
//
// Run after scripts/trace-routes.mjs (which rewrites the route files without this property), or
// when the state street file is refreshed:
//   node scripts/build-boxed-in.mjs [state file]
// No network. The shoreline comes from the same state file as the streets (see the top of
// scripts/build-street-extract.mjs).
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractCoastline } from "../lib/osm-pbf.mjs";
import { boxedInArea, withBoxedIn } from "../lib/boxed-in.mjs";

// The three coastal counties, with a margin. [south, west, north, east]
const BBOX = [30.1, -89.75, 30.75, -88.35];

const root = fileURLToPath(new URL("..", import.meta.url));
const input = process.argv[2] ?? `${root}.cache/osm/mississippi-latest.osm.pbf`;
const dir = `${root}data/routes/`;

let file;
try {
  file = readFileSync(input);
} catch {
  console.error("state file not found; see the top of scripts/build-street-extract.mjs for where to get it");
  process.exit(1);
}

const shorelines = extractCoastline(file, BBOX);
console.log(`${shorelines.length} shoreline lines`);

for (const name of readdirSync(dir).filter((n) => n.endsWith(".geojson")).sort()) {
  const feature = JSON.parse(readFileSync(dir + name, "utf8"));
  const area = boxedInArea(feature.geometry.coordinates, shorelines);
  feature.properties = withBoxedIn(feature.properties, area);
  writeFileSync(dir + name, JSON.stringify(feature, null, 2) + "\n");
  console.log(`${name.replace(/\.geojson$/, "")}: ${area ? area.kind : "none"}`);
}
