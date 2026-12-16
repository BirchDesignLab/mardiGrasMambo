// Writes qgis/layers/statewide.geojson: gentlemen's clubs, jazz and comedy clubs, bars, liquor stores, smoke shops and
// dispensaries across a whole state (Louisiana by default), whether or not they are near a parade route.
// Authoring time only. Needs a network the first time; each kind's answer is saved in qgis/layers/statewide-raw/ and reused
// (delete a file to fetch it again). One question per kind to the public map services, which are shared: a question for a
// whole state can take minutes. Only the state's code and the tags are sent.
// Run: node scripts/statewide-places.mjs [US-LA]
// Map data: (c) OpenStreetMap contributors, Open Database License. Places are leads: volunteer-edited, hours often missing.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { overpass } from "../lib/overpass.mjs";
import { STATEWIDE_KINDS, areaQuery, regionOfPoint, statewideLayer, withByHand } from "../lib/statewide-places.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const iso = process.argv[2] ?? "US-LA";
const raw = `${root}qgis/layers/statewide-raw/`;
mkdirSync(raw, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const elements = [];
for (const kind of STATEWIDE_KINDS) {
  const file = `${raw}${iso}-${kind}.json`;
  let els;
  if (existsSync(file)) els = JSON.parse(readFileSync(file, "utf8")).elements;
  else {
    console.log(`asking for ${kind} across ${iso}`);
    const json = await overpass(areaQuery(iso, kind), { timeoutMs: 280000, log: (m) => console.log("  " + m) });
    writeFileSync(file, JSON.stringify(json));
    els = json.elements;
    await sleep(4000);
  }
  console.log(`${kind.padEnd(11)} ${els.length} elements`);
  elements.push(...els);
}
const osmLayer = statewideLayer(elements);
// Places added by hand (node scripts/places-by-hand.mjs) join the layer, labeled as added by hand.
const byHandFile = `${root}qgis/layers/byhand.geojson`;
const byHand = existsSync(byHandFile) ? JSON.parse(readFileSync(byHandFile, "utf8")) : { features: [] };
const layer = withByHand(osmLayer, byHand);
console.log(`${osmLayer.features.length} from the map, ${layer.features.length - osmLayer.features.length} added by hand`);
mkdirSync(`${root}qgis/layers/`, { recursive: true });
writeFileSync(`${root}qgis/layers/statewide.geojson`, JSON.stringify(layer));

const by = (key) => layer.features.reduce((a, f) => ((a[key(f)] = (a[key(f)] || 0) + 1), a), {});
console.log(`${layer.features.length} places across ${iso}:`, by((f) => f.properties.kind));
const regions = readdirSync(`${root}data/regions`).map((id) => ({ id, ...JSON.parse(readFileSync(`${root}data/regions/${id}/region.json`, "utf8")) })).filter((r) => Array.isArray(r.bbox));
console.log("inside a region box (rest elsewhere in the state):", by((f) => regionOfPoint(f.geometry.coordinates, regions) ?? "outside every region box"));
console.log("with hours:", layer.features.filter((f) => f.properties.hours).length, "| with an address:", layer.features.filter((f) => f.properties.address).length, "| with a Google link:", layer.features.filter((f) => f.properties.lookup).length);
