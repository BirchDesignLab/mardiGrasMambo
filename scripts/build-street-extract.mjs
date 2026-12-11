// Reads a downloaded OpenStreetMap state file and writes the named streets of one region as a
// small JSON extract that scripts/trace-routes.mjs uses. Nothing here touches the network.
//
// Each region's region.json names its state file (`osm`) and its box (`bbox`). Get the state
// files once a year (not committed) from Geofabrik and save them under .cache/osm/:
//   https://download.geofabrik.de/north-america/us/mississippi-latest.osm.pbf  (about 95 MB, the Coast)
//   https://download.geofabrik.de/north-america/us/louisiana-latest.osm.pbf    (about 150 MB, New Orleans)
//   https://download.geofabrik.de/north-america/us/alabama-latest.osm.pbf      (about 155 MB, Mobile)
//
// Run: node scripts/build-street-extract.mjs [region id ...]
//   With no ids, every region whose state file is there. Writes .cache/osm/streets-<region>.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { extractStreets } from "../lib/osm-pbf.mjs";
import { extractUrl, stateFileUrl } from "../lib/region-files.mjs";

const root = new URL("../", import.meta.url);
const { regions } = flat(readModel(fileURLToPath(root)));
const asked = process.argv.slice(2);
for (const id of asked) if (!regions[id]) { console.error(`no region ${id} in data/regions/`); process.exit(1); }
const ids = asked.length ? asked : Object.keys(regions).filter((id) => regions[id].osm && existsSync(stateFileUrl(root, regions[id])));
if (ids.length === 0) {
  console.error("no state file found; see the top of this script for where to get them");
  process.exit(1);
}

mkdirSync(fileURLToPath(new URL(".cache/osm/", root)), { recursive: true });
for (const id of ids) {
  const r = regions[id];
  if (!r.osm || !r.bbox) { console.error(`${id}: needs osm and bbox in its region.json`); process.exitCode = 1; continue; }
  const input = stateFileUrl(root, r);
  if (!existsSync(input)) { console.error(`${id}: state file ${r.osm} not found`); process.exitCode = 1; continue; }
  const started = Date.now();
  const streets = extractStreets(readFileSync(input), r.bbox);
  writeFileSync(extractUrl(root, id), JSON.stringify({ region: id, bbox: r.bbox, attribution: "© OpenStreetMap contributors", streets }));
  const names = new Set(streets.map((s) => s.name).filter(Boolean));
  console.log(`${id}: ${streets.length} street segments, ${names.size} street names, ${((Date.now() - started) / 1000).toFixed(1)}s`);
}
