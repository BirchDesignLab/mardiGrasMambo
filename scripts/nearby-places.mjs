// Writes a GeoJSON layer of places near traced routes, for QGIS.
// Authoring time only. Needs Node and a network the first time; answers are saved and reused.
// Run: node scripts/nearby-places.mjs <route group>... [--feet 500]     one or more routes
//      node scripts/nearby-places.mjs all [--feet 500]                    every traced route
// Only a box (four numbers) around a cluster of nearby routes is sent to the map service, one question at a time.
// Saved answers live in qgis/layers/nearby-raw/ (not committed); delete one to fetch it again.
// Map data: (c) OpenStreetMap contributors, Open Database License. Read lib/nearby-places.mjs
// before trusting what it says.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { overpass } from "../lib/overpass.mjs";
import { KINDS, clusterLines, mergeNearby, nearbyLayer, overpassQuery, widen } from "../lib/nearby-places.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const fi = args.indexOf("--feet");
const feet = fi >= 0 ? Number(args[fi + 1]) : 500;
let groups = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--feet");
if (!groups.length) {
  console.error("usage: node scripts/nearby-places.mjs <route group>... | all [--feet 500]");
  process.exit(2);
}
if (groups[0] === "all") groups = readdirSync(`${root}data/routes`).filter((f) => f.endsWith(".geojson")).map((f) => f.replace(".geojson", ""));

const rawDir = `${root}qgis/layers/nearby-raw/`;
mkdirSync(rawDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One saved answer per cluster of nearby routes. Each saved file remembers the box it covered (`_box`) and the
// kinds it asked for (`_kinds`; a file from before the kinds were listed asked for the first eight). A cluster reuses
// every saved answer whose box holds it, and asks the map service only for the kinds no saved answer covers.
const FIRST_EIGHT = ["bar", "liquor", "fuel", "toilets", "parking", "pharmacy", "medical", "transit"];
const saved = readdirSync(rawDir).filter((f) => f.endsWith(".json")).map((f) => ({ f, json: JSON.parse(readFileSync(`${rawDir}${f}`, "utf8")) })).filter((x) => x.json._box);
const inside = (need, have) => need[0] >= have[0] && need[1] >= have[1] && need[2] <= have[2] && need[3] <= have[3];
async function fetchCluster(c, i) {
  // The common kinds are searched within `feet` of a route; the rare kinds farther (KINDS[kind].feet). Each radius is
  // one box, reused from any saved answer that holds it and has the kinds, else asked for only the kinds still missing.
  const radii = [...new Set(Object.keys(KINDS).map((k) => Math.max(feet, KINDS[k].feet ?? 0)))].sort((a, b) => a - b);
  const all = [];
  for (const radius of radii) {
    const wanted = Object.keys(KINDS).filter((k) => Math.max(feet, KINDS[k].feet ?? 0) === radius);
    const box = widen(c.bbox, Math.max(radius, 500));
    const covering = saved.filter((x) => inside(box, x.json._box));
    const have = new Set(covering.flatMap((x) => x.json._kinds ?? FIRST_EIGHT));
    const missing = wanted.filter((k) => !have.has(k));
    all.push(...covering.flatMap((x) => x.json.elements));
    if (!missing.length) continue;
    console.log(`asking for cluster ${i + 1} (${c.ids.length} routes), ${radius} feet: ${missing.length} kinds not saved yet`);
    const json = await overpass(overpassQuery(box, missing), { log: (m) => console.log("  " + m) });
    json._box = box;
    json._kinds = missing;
    writeFileSync(`${rawDir}cluster-${box.map((v) => v.toFixed(3)).join("_")}-${missing.join("-").slice(0, 40)}.json`, JSON.stringify(json));
    saved.push({ f: "new", json });
    all.push(...json.elements);
    await sleep(3000);
  }
  return all;
}

const lines = Object.fromEntries(groups.map((g) => [g, JSON.parse(readFileSync(`${root}data/routes/${g}.geojson`, "utf8")).geometry.coordinates]));
const clusters = clusterLines(groups.map((id) => ({ id, line: lines[id] })));
console.log(`${groups.length} routes in ${clusters.length} map-service questions`);
const layers = [];
for (const [i, c] of clusters.entries()) {
  const elements = await fetchCluster(c, i);
  for (const group of c.ids) {
    const layer = nearbyLayer(elements, lines[group], feet, group);
    layers.push(layer);
    const n = (k) => layer.features.filter((f) => f.properties.kind === k).length;
    console.log(`${group.padEnd(28)} ${String(layer.features.length).padStart(4)} places  ` + Object.keys(KINDS).map((k) => `${k} ${n(k)}`).join(", "));
  }
}
const merged = mergeNearby(layers);
mkdirSync(`${root}qgis/layers/`, { recursive: true });
writeFileSync(`${root}qgis/layers/nearby.geojson`, JSON.stringify(merged));
console.log(`${merged.features.length} places within ${feet} feet of ${groups.length} route(s)`);
