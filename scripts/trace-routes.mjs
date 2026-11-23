// Usage: node scripts/trace-routes.mjs [group...]
// Looks each route in data/route-defs.json up in open street data, builds the line
// and writes data/routes/<group>.geojson. Uses the network (cached in .cache/street-data/).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildLine } from "../lib/route-line.mjs";
import { fetchStreets, routeStreetNames, defHash } from "../lib/street-data.mjs";

const root = new URL("../", import.meta.url);
let defs;
try {
  defs = JSON.parse(readFileSync(new URL("data/route-defs.json", root), "utf8"));
} catch (e) {
  console.log(`data/route-defs.json: ${e.message}`);
  process.exit(1);
}
const cacheDir = new URL(".cache/street-data/", root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const outDir = new URL("data/routes/", root);
mkdirSync(outDir, { recursive: true });

const wanted = process.argv.slice(2);
const groups = wanted.length ? wanted : Object.keys(defs.routes ?? {});
const round2 = (n) => Math.round(n * 100) / 100;

let traced = 0;
let failed = 0;
for (const group of groups) {
  try {
    const def = defs.routes?.[group];
    if (!def) throw new Error("no such route in data/route-defs.json");
    const ways = await fetchStreets(routeStreetNames(def), def.bbox, { fetchFn: fetch, cacheDir, now: Date.now });
    const line = buildLine(def, ways);
    const feature = {
      type: "Feature",
      properties: {
        group,
        town: def.town,
        year: def.year,
        review: def.review,
        directionKnown: def.directionKnown,
        lengthMiles: round2(line.lengthMiles),
        legs: line.legs.map((l) => ({ ...l, lengthMiles: round2(l.lengthMiles) })),
        defHash: defHash(def),
        attribution: "\u00a9 OpenStreetMap contributors",
      },
      geometry: { type: "LineString", coordinates: line.coordinates },
    };
    writeFileSync(new URL(`${group}.geojson`, outDir), JSON.stringify(feature, null, 2) + "\n");
    console.log(`${group}: ${feature.properties.lengthMiles} miles`);
    traced++;
  } catch (e) {
    console.log(`${group}: FAILED ${e.message}`);
    failed++;
  }
}
console.log(`traced ${traced}, failed ${failed}`);
process.exit(failed ? 1 : 0);
