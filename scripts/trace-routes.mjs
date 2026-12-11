// Usage: node scripts/trace-routes.mjs [--online] [group...]
// Looks each route in data/route-defs.json up in open street data, builds the line
// and writes data/routes/<group>.geojson. A line a newer season's line replaces is first kept under
// data/routes/history/ (lib/route-history.mjs); a correction within one season just overwrites.
// Street data comes from the local extract of the route's region (.cache/osm/streets-<region>.json, made by
// scripts/build-street-extract.mjs; no network). With --online, or when there is no extract,
// it asks the public street-data service instead (cached in .cache/street-data/).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { keepRouteVersion, routeChangeLedger } from "../lib/route-history.mjs";
import { buildLine } from "../lib/route-line.mjs";
import { carryBoxedIn } from "../lib/boxed-in-build.mjs";
import { carrySitDown } from "../lib/sit-down.mjs";
import { carryLots } from "../lib/lots.mjs";
import { fetchStreets, routeStreetNames, defHash } from "../lib/street-data.mjs";
import { streetsNamed, applyAliases, namesWithAliases, bridgeGaps, joinCorners } from "../lib/osm-pbf.mjs";
import { regionOfBox, extractReader } from "../lib/region-files.mjs";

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

const args = process.argv.slice(2);
const online = args.includes("--online");
const wanted = args.filter((a) => a !== "--online");
// Each route reads the extract of the region its box sits in (data/regions/<id>/region.json).
const { regions } = flat(readModel(fileURLToPath(root)));
const extractOf = extractReader(root);
console.log(online ? "street data: public service" : "street data: local extract per region, public service where none");
const streetsFor = async (def) => {
  const names = namesWithAliases(routeStreetNames(def), def.aliases);
  const region = regionOfBox(def.bbox, regions);
  const extract = !online && region ? extractOf(region) : null;
  const ways = extract
    ? streetsNamed(extract.streets, names, def.bbox)
    : await fetchStreets(names, def.bbox, { fetchFn: fetch, cacheDir, now: Date.now });
  return joinCorners(bridgeGaps(applyAliases(ways, def.aliases), def.bridgeGapsMetres), def.joinCornersMetres);
};
const groups = wanted.length ? wanted : Object.keys(defs.routes ?? {});
const round2 = (n) => Math.round(n * 100) / 100;

let traced = 0;
let failed = 0;
for (const group of groups) {
  try {
    const def = defs.routes?.[group];
    if (!def) throw new Error("no such route in data/route-defs.json");
    const ways = await streetsFor(def);
    const line = buildLine(def, ways);
    const outFile = new URL(`${group}.geojson`, outDir);
    let earlier;
    try {
      earlier = JSON.parse(readFileSync(outFile, "utf8")).properties;
    } catch {
      earlier = undefined;
    }
    const feature = {
      type: "Feature",
      properties: carryLots(earlier, carrySitDown(earlier, carryBoxedIn(earlier, {
        group,
        town: def.town,
        year: def.year,
        review: def.review,
        directionKnown: def.directionKnown,
        ...(def["checked by script"] ? { scriptChecked: def["checked by script"].read, ...(def["checked by script"].against === "map" ? { scriptCheckedAgainst: "map" } : {}) } : {}),
        lengthMiles: round2(line.lengthMiles),
        legs: line.legs.map((l) => ({ ...l, lengthMiles: round2(l.lengthMiles) })),
        defHash: defHash(def),
        attribution: "\u00a9 OpenStreetMap contributors",
      }))),
      geometry: { type: "LineString", coordinates: line.coordinates },
    };
    const kept = keepRouteVersion(fileURLToPath(root), group, feature);
    writeFileSync(outFile, JSON.stringify(feature, null, 2) + "\n");
    if (kept) routeChangeLedger(fileURLToPath(root), group, earlier, feature.properties, def["read from"] ?? [], new Date().toISOString());
    console.log(`${group}: ${feature.properties.lengthMiles} miles${kept ? `; the ${earlier.year} line is kept in data/routes/history/` : ""}`);
    traced++;
  } catch (e) {
    console.log(`${group}: FAILED ${e.message}`);
    failed++;
  }
}
console.log(`traced ${traced}, failed ${failed}`);
process.exit(failed ? 1 : 0);
