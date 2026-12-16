// Writes qgis/layers/walking.geojson: for each traced route, walking paths along streets from the nearest parking,
// a streetcar or bus stop and a restroom to the closest point on the route, and from the route's end to the nearest stop.
// Authoring time only. Needs qgis/layers/base-streets.geojson (node scripts/offline-basemap.mjs) and
// qgis/layers/nearby.geojson (node scripts/nearby-places.mjs all). Paths keep off the parade route itself.
// Estimates along streets the map lists, at 260 feet a minute (3 miles an hour), not checked on the ground.
// Map data: (c) OpenStreetMap contributors, Open Database License.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { feetBetween } from "../lib/nearby-places.mjs";
import { avoidLine, buildGraph, minutesOf, nearestNode, shortestPath } from "../lib/walking.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const layers = `${root}qgis/layers/`;
for (const f of ["base-streets.geojson", "nearby.geojson"]) {
  if (!existsSync(layers + f)) { console.error(`missing ${layers + f}: see the header of this script`); process.exit(2); }
}
const graph = buildGraph(JSON.parse(readFileSync(`${layers}base-streets.geojson`, "utf8")).features);
const places = JSON.parse(readFileSync(`${layers}nearby.geojson`, "utf8")).features;
const groups = readdirSync(`${root}data/routes`).filter((f) => f.endsWith(".geojson")).map((f) => f.replace(".geojson", ""));
console.log(`${graph.nodes.size} street points, ${places.length} places, ${groups.length} routes`);

const WANT = [["parking", 2], ["transit", 1], ["toilets", 1]];
const features = [];
for (const g of groups) {
  const line = JSON.parse(readFileSync(`${root}data/routes/${g}.geojson`, "utf8")).geometry.coordinates;
  const start = line[0];
  const end = line[line.length - 1];
  const mine = places.filter((p) => p.properties.routes.split(", ").includes(g));
  const weight = avoidLine(line);
  const add = (place, toPoint, toWhat, direction) => {
    const a = nearestNode(graph, place.geometry.coordinates);
    const b = nearestNode(graph, toPoint);
    if (!a || !b || a.feet > 400 || b.feet > 400) return false;
    const path = direction === "from-place" ? shortestPath(graph, a.node, b.node, weight) : shortestPath(graph, b.node, a.node, weight);
    if (!path) return false;
    const feet = Math.round(path.feet + a.feet + b.feet);
    features.push({
      type: "Feature",
      properties: {
        route: g, kind: place.properties.kind, kindLabel: place.properties.kindLabel, name: place.properties.name,
        direction: direction === "from-place" ? `${place.properties.kindLabel} to the route` : `End of the route to a ${place.properties.kindLabel.toLowerCase()}`,
        feet, minutes: minutesOf(feet), note: "An estimate along streets the map lists, at 3 miles an hour. Not checked on the ground.",
      },
      geometry: { type: "LineString", coordinates: path.coords },
    });
    return true;
  };
  let n = 0;
  for (const [kind, count] of WANT) {
    const near = mine.filter((p) => p.properties.kind === kind).sort((x, y) => x.properties.feetFromRoute - y.properties.feetFromRoute);
    for (const p of near.slice(0, count)) {
      const onRoute = line.reduce((best, c) => (feetBetween(c, p.geometry.coordinates) < feetBetween(best, p.geometry.coordinates) ? c : best), line[0]);
      n += add(p, onRoute, "route", "from-place") ? 1 : 0;
    }
  }
  const stop = mine.filter((p) => p.properties.kind === "transit").sort((x, y) => feetBetween(end, x.geometry.coordinates) - feetBetween(end, y.geometry.coordinates))[0];
  if (stop) n += add(stop, end, "end", "to-place") ? 1 : 0;
  console.log(`${g.padEnd(28)} ${n} paths`);
}
writeFileSync(`${layers}walking.geojson`, JSON.stringify({ type: "FeatureCollection", features }));
console.log(`${features.length} walking paths written to qgis/layers/walking.geojson`);
