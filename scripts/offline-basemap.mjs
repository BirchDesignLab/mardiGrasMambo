// Writes an offline street map for QField: streets, tram lines, water and parks around every traced route.
// Authoring time only. Needs a network the first time; answers are saved and reused.
// Run: node scripts/offline-basemap.mjs [margin feet, default 1500]
// Only each route's box is sent. Saved answers: qgis/layers/basemap-raw/ (not committed).
// Map data: (c) OpenStreetMap contributors, Open Database License. This is the reason there is no tile
// download: OpenStreetMap's tile servers do not allow pre-fetching tiles for offline use.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basemapLayers, basemapQuery, mergeElements } from "../lib/basemap.mjs";
import { overpass } from "../lib/overpass.mjs";
import { clusterLines, widen } from "../lib/nearby-places.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const margin = Number(process.argv[2] ?? 1500);
const raw = `${root}qgis/layers/basemap-raw/`;
mkdirSync(raw, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const groups = readdirSync(`${root}data/routes`).filter((f) => f.endsWith(".geojson")).map((f) => f.replace(".geojson", ""));

const lines = groups.map((id) => ({ id, line: JSON.parse(readFileSync(`${root}data/routes/${id}.geojson`, "utf8")).geometry.coordinates }));
const clusters = clusterLines(lines, 0.06);
console.log(`${groups.length} routes in ${clusters.length} map-service questions`);
const lists = [];
for (const [i, c] of clusters.entries()) {
  const box = widen(c.bbox, margin);
  const file = `${raw}cluster-${box.map((v) => v.toFixed(3)).join("_")}.json`;
  let els;
  if (existsSync(file)) els = JSON.parse(readFileSync(file, "utf8")).elements;
  else {
    console.log(`asking for cluster ${i + 1} of ${clusters.length} (${c.ids.length} routes)`);
    const json = await overpass(basemapQuery(box), { log: (m) => console.log("  " + m) });
    writeFileSync(file, JSON.stringify(json));
    els = json.elements;
    await sleep(3000);
  }
  lists.push(els);
  console.log(`cluster ${i + 1}: ${els.length} ways`);
}
const layers = basemapLayers(mergeElements(lists));
for (const [name, layer] of Object.entries(layers)) {
  writeFileSync(`${root}qgis/layers/base-${name}.geojson`, JSON.stringify(layer));
  console.log(`base-${name}.geojson: ${layer.features.length}`);
}
