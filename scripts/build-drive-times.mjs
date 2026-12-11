// Works out road distance and drive time between every pair of towns that has a parade, from the
// downloaded OpenStreetMap state file, and writes data/drive-times.json. No network, no traffic:
// the figures are estimates at typical speeds and are labeled that way wherever they are shown.
//
// The state file is the one scripts/build-street-extract.mjs describes (see the top of that
// script). Run once a year, after a series or a region's places change: node scripts/build-drive-times.mjs [state file]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { readPlaces, extractRoads } from "../lib/osm-pbf.mjs";
import { buildGraph, driveTable, townOf } from "../lib/drive-graph.mjs";
import { stateFileUrl } from "../lib/region-files.mjs";

// Kinds of place a town name may be, largest first.
const KINDS = ["city", "town", "village", "hamlet", "census_designated_place"];

// OpenStreetMap writes "Saint" where the parade list writes "St.".
const spell = (name) => name.replace(/\bSt\.? /g, "Saint ").toLowerCase();

const root = fileURLToPath(new URL("..", import.meta.url));
// A state file given on the command line is used for every region; otherwise each region's own.
const input = process.argv[2] ?? null;
const output = `${root}data/drive-times.json`;

const data = flat(readModel(root));
const towns = {};
const pairs = {};
// Each region with parades: its towns, read from its state file inside its box. Pairs are between
// towns of the same region.
for (const [id, region] of Object.entries(data.regions)) {
  const names = [...new Set(data.events.filter((p) => p.region === id).map((p) => townOf(p.place)))].sort();
  if (names.length === 0) continue;
  const BBOX = region.bbox;
  const path = input ?? (region.osm ? stateFileUrl(root, region) : null);
  if (!BBOX || !path || !existsSync(path)) {
    console.error(`${id}: state file or box not found; see the top of scripts/build-street-extract.mjs`);
    process.exit(1);
  }
  const file = readFileSync(path);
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
      console.error(`${id}: no place node found for ${name}`);
      process.exit(1);
    }
  }
  const mine = Object.fromEntries(names.map((n) => [n, found.get(n).point]));
  const graph = buildGraph(extractRoads(file, BBOX));
  try {
    Object.assign(pairs, driveTable(graph, mine));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  Object.assign(towns, mine);
  console.log(`${id}: ${names.length} towns`);
}
writeFileSync(output, JSON.stringify({
  built: new Date().toISOString().slice(0, 10),
  method: "Shortest road route at typical speeds, no traffic.",
  attribution: "(c) OpenStreetMap contributors",
  towns,
  pairs,
}, null, 2) + "\n");
console.log(`${Object.keys(towns).length} towns, ${Object.keys(pairs).length} pairs written to data/drive-times.json`);
