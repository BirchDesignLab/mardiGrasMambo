// Writes qgis/layers/byhand.geojson from places/by-hand.json (gitignored: it holds business names; places/by-hand.example.json shows the format): places the map lacks, added by hand from local knowledge.
// Authoring time only. Run: node scripts/places-by-hand.mjs
// Each entry needs a real address or a pin. An address is looked up once with OpenStreetMap's public address search
// (first the U.S. Census Bureau's address geocoder, which matches along street ranges and handles rural addresses well, then
// OpenStreetMap's Nominatim; only the address and the parish go out, about a request a second, answers saved in
// qgis/layers/geocode-cache.json). A match along a street range can be off by a block or two.
// An entry that cannot be placed is listed and left out: nothing is ever put in a town by guess.
// statewide-places.mjs adds these to the statewide layer, labeled "added by hand".
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { byHandLayer, entryProblems, geocodeQuery } from "../lib/by-hand.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const file = `${root}places/by-hand.json`;
if (!existsSync(file)) { console.error("no places/by-hand.json: copy places/by-hand.example.json to it and edit (it is gitignored, because it holds business names)"); process.exit(2); }
const entries = JSON.parse(readFileSync(file, "utf8")).places;
const problems = entryProblems(entries).filter((p) => !p.includes("it is not placed by guess"));
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }

mkdirSync(`${root}qgis/layers/`, { recursive: true });
const cachePath = `${root}qgis/layers/geocode-cache.json`;
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
const positions = {};
const unplaced = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function census(q) {
  const res = await fetch(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(q)}`);
  const m = res.ok ? (await res.json()).result?.addressMatches?.[0] : null;
  return m ? [m.coordinates.x, m.coordinates.y, m.matchedAddress, "census"] : null;
}
async function nominatim(q) {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(q)}`, { headers: { "user-agent": "mardi-gras-places-by-hand/0.1" } });
  const j = res.ok ? await res.json() : [];
  return j[0] ? [Number(j[0].lon), Number(j[0].lat), j[0].display_name, "nominatim"] : null;
}
for (const e of entries) {
  if (Number.isFinite(e.lat) && Number.isFinite(e.lon)) continue;
  if (!e.address) { unplaced.push(`${e.name}: no address or pin yet`); continue; }
  const q = geocodeQuery(e);
  if (!(q in cache)) {
    cache[q] = await census(q) ?? (await nominatim(q));
    writeFileSync(cachePath, JSON.stringify(cache, null, 1));
    await sleep(1200);
  }
  if (cache[q]) positions[e.name] = [cache[q][0], cache[q][1]];
  else unplaced.push(`${e.name}: no address search found for "${q}"`);
}
const layer = byHandLayer(entries, positions);
writeFileSync(`${root}qgis/layers/byhand.geojson`, JSON.stringify(layer));
console.log(`${layer.features.length} points from ${entries.length - unplaced.length} of ${entries.length} entries`);
for (const u of unplaced) console.log("  not placed, " + u);
