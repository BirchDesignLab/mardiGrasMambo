// Reads a downloaded OpenStreetMap state file and writes the named streets of one region as a
// small JSON extract that scripts/trace-routes.mjs uses. Nothing here touches the network.
//
// Get the state file once a year (about 95 MB, not committed):
//   https://download.geofabrik.de/north-america/us/mississippi-latest.osm.pbf
// and save it as .cache/osm/mississippi-latest.osm.pbf
//
// Run: node scripts/build-street-extract.mjs [state file] [output file]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractStreets } from "../lib/osm-pbf.mjs";

// The three coastal counties, with a margin. [south, west, north, east]
const REGION = { id: "ms-coast", bbox: [30.1, -89.75, 30.75, -88.35] };

const root = fileURLToPath(new URL("..", import.meta.url));
const input = process.argv[2] ?? `${root}.cache/osm/mississippi-latest.osm.pbf`;
const output = process.argv[3] ?? `${root}.cache/osm/streets-${REGION.id}.json`;

let file;
try {
  file = readFileSync(input);
} catch {
  console.error("state file not found; see the top of this script for where to get it");
  process.exit(1);
}
const started = Date.now();
const streets = extractStreets(file, REGION.bbox);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({
  region: REGION.id,
  bbox: REGION.bbox,
  attribution: "© OpenStreetMap contributors",
  streets,
}));
const names = new Set(streets.map((s) => s.name).filter(Boolean));
console.log(`${streets.length} street segments, ${names.size} street names, ${((Date.now() - started) / 1000).toFixed(1)}s`);
