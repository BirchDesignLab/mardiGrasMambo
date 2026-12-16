// Writes the data as GeoJSON layers for QGIS under qgis/layers/ (not committed): regions, routes, parades, parade_routes.
// Authoring time only. Needs nothing but Node; the layers are rebuilt from data/ every time.
// Run: node scripts/qgis-export.mjs [season]      (default: the newest season in the data)
// Then open them: node scripts/qgis.mjs project   (see docs/qgis.md)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { newestSeason } from "../lib/occurrences.mjs";
import { paradeLayer, paradeRouteLayer, regionLayer, routeLayer, routeProblems, routeStartsOf } from "../lib/qgis-layers.mjs";
import { regionOfLine } from "../lib/region-files.mjs";
import { KINDS } from "../lib/nearby-places.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const data = flat(readModel(root));
const season = process.argv[2] ?? String(newestSeason(data.events));
const defs = JSON.parse(readFileSync(`${root}data/route-defs.json`, "utf8")).routes;
const towns = JSON.parse(readFileSync(`${root}data/drive-times.json`, "utf8")).towns;
const routeFiles = readdirSync(`${root}data/routes`)
  .filter((f) => f.endsWith(".geojson"))
  .map((f) => JSON.parse(readFileSync(`${root}data/routes/${f}`, "utf8")));

const out = `${root}qgis/layers/`;
mkdirSync(out, { recursive: true });
const write = (name, value) => writeFileSync(`${out}${name}.geojson`, JSON.stringify(value));
const regionOf = (coords) => regionOfLine(coords, data.regions);
write("regions", regionLayer(data.regions));
const routes = routeLayer(routeFiles, data.events, regionOf, season);
write("routes", routes);
const parades = paradeLayer(data.events, towns, season, routeStartsOf(routeFiles));
write("parades", parades);
const paradeRoutes = paradeRouteLayer(data.events, routeFiles, season);
write("parade_routes", paradeRoutes);
// The kinds of place (label, color, group) in one file the QGIS scripts read, so every tool shows the same ones.
writeFileSync(`${out}kinds.json`, JSON.stringify(Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { label: v.label, color: v.color, group: v.group }]))));

console.log(`season ${season}: ${Object.keys(data.regions).length} regions, ${routes.features.length} routes, ${parades.features.length} parades (${data.events.length - parades.features.length} have no town on the map)`);
let problems = 0;
for (const f of routeFiles) {
  for (const p of routeProblems(f, defs[f.properties.group], data.regions[regionOf(f.geometry.coordinates)])) {
    console.log(p);
    problems++;
  }
}
console.log(`${problems} route problems`);
if (problems) process.exitCode = 1;
