// Works out road distance and drive time between every pair of towns that has a parade, from the
// downloaded OpenStreetMap state file, and writes data/drive-times.json. No network, no traffic:
// the figures are estimates at typical speeds and are labeled that way wherever they are shown.
//
// The state file is the one scripts/build-street-extract.mjs describes (see the top of that
// script). Run once a year, after data/parades.json changes: node scripts/build-drive-times.mjs [state file]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readPlaces, extractRoads } from "../lib/osm-pbf.mjs";
import { buildGraph, driveTable, townOf } from "../lib/drive-graph.mjs";

// The three coastal counties, with a margin. [south, west, north, east]
const BBOX = [30.1, -89.75, 30.75, -88.35];
// Kinds of place a town name may be, largest first.
const KINDS = ["city", "town", "village", "hamlet", "census_designated_place"];

// OpenStreetMap writes "Saint" where the parade list writes "St.".
const spell = (name) => name.replace(/\bSt\.? /g, "Saint ").toLowerCase();

const root = fileURLToPath(new URL("..", import.meta.url));
const input = process.argv[2] ?? `${root}.cache/osm/mississippi-latest.osm.pbf`;
const output = `${root}data/drive-times.json`;

const parades = JSON.parse(readFileSync(`${root}data/parades.json`, "utf8"));
const names = [...new Set(parades.parades.map((p) => townOf(p.city)))].sort();

let file;
try {
  file = readFileSync(input);
} catch {
  console.error("state file not found; see the top of scripts/build-street-extract.mjs for where to get it");
  process.exit(1);
}

// The place node for each town: of those with that name inside the box, the largest kind.
const wanted = new Map(names.map((n) => [spell(n), n]));
const found = new Map();
readPlaces(file, ({ name, place, lon, lat }) => {
  const rank = KINDS.indexOf(place);
  const town = wanted.get(spell(name));
  if (rank < 0 || !town) return;
  if (lat < BBOX[0] || lat > BBOX[2] || lon < BBOX[1] || lon > BBOX[3]) return;
  const have = found.get(town);
  if (!have || rank < have.rank) found.set(town, { rank, point: [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5] });
});
for (const name of names) {
  if (!found.has(name)) {
    console.error(`no place node found for ${name}`);
    process.exit(1);
  }
}
const towns = Object.fromEntries(names.map((n) => [n, found.get(n).point]));

const graph = buildGraph(extractRoads(file, BBOX));
let pairs;
try {
  pairs = driveTable(graph, towns);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
writeFileSync(output, JSON.stringify({
  built: new Date().toISOString().slice(0, 10),
  method: "Shortest road route at typical speeds, no traffic.",
  attribution: "(c) OpenStreetMap contributors",
  towns,
  pairs,
}, null, 2) + "\n");
console.log(`${names.length} towns, ${Object.keys(pairs).length} pairs written to data/drive-times.json`);
