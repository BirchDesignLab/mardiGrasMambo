// Finds the benches, parks, squares and plazas beside every traced route and writes them into
// data/routes/<group>.geojson as properties.sitDown { benches, places }, or removes sitDown when
// a route has none. From open map data, labeled so on the page; nothing here is checked by hand.
//
// Rerun once a year with the state file, after scripts/trace-routes.mjs (a re-trace keeps the
// old sitDown only when the route definition did not change).
//
// Usage: node scripts/build-sit-down.mjs [state file] [--word-list <file>]
// The state file is the one scripts/build-street-extract.mjs describes. No network.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { extractSeats } from "../lib/osm-pbf.mjs";
import { groupRegions, readPerRegion } from "../lib/region-files.mjs";
import { sitDownSpots } from "../lib/sit-down.mjs";
import { markWorked } from "../lib/trace-write.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
// --word-list <file>: the copy check's list (one regular expression per line, # for a comment). A
// place whose name matches one is left out, so a name the public copy check would refuse never
// reaches the data.
const args = process.argv.slice(2);
const wordListAt = args.indexOf("--word-list");
const wordList = wordListAt >= 0
  ? readFileSync(args[wordListAt + 1], "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((l) => new RegExp(l, "i"))
  : [];
const refused = (name) => typeof name === "string" && wordList.some((re) => re.test(name));
const positional = args.filter((a, i) => a !== "--word-list" && args[i - 1] !== "--word-list");
// A state file given on the command line is used for every region; otherwise each region's own.
const input = positional[0] ?? null;
const { regions, events } = flat(readModel(root));
const dir = `${root}data/routes/`;

const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".geojson")).sort() : [];
const routes = files.map((f) => ({ file: f, feature: JSON.parse(readFileSync(dir + f, "utf8")) }));
if (routes.length === 0) {
  console.log("no route files in data/routes");
  process.exit(0);
}

let found;
try {
  found = readPerRegion(root, routes, regions, 1, (state, bbox) => extractSeats(state, bbox), input, groupRegions(events));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const seats = { benches: found.flatMap((s) => s.benches), places: found.flatMap((s) => s.places).filter((p) => !refused(p.name)) };
console.log(`${seats.benches.length} benches and ${seats.places.length} parks, squares and plazas read`);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let changed = 0;
for (const { file, feature } of routes) {
  const found = sitDownSpots(seats, feature.geometry.coordinates, feature.properties.legs);
  const before = feature.properties.sitDown;
  if (found.benches.length === 0 && found.places.length === 0) delete feature.properties.sitDown;
  else feature.properties.sitDown = found;
  const seen = feature.properties.worked?.sitDown === feature.properties.defHash;
  markWorked(feature.properties, "sitDown");
  if (!seen || !same(before, feature.properties.sitDown)) {
    writeFileSync(dir + file, JSON.stringify(feature, null, 2) + "\n");
    changed++;
  }
  const names = found.places.map((p) => `${p.name || `unnamed ${p.kind}`} (${p.metres} m)`).join(", ");
  console.log(`${feature.properties.group}: ${found.benches.length} benches; ${names || "no parks"}`);
}
console.log(`${changed} route files written`);
