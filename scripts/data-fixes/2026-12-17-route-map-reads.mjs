// One-off: #320 map reads. Routes read from published maps and fuller pages on 12-17-26.
// Adds the sources, reserves the route group ids and writes the route definitions (data/route-defs.json).
// Tracing is separate (node scripts/trace-routes.mjs <group>...). A parade is linked to its group only once
// the group has a traced line in data/routes/, so run this again after tracing.
// Usage: node scripts/data-fixes/2026-12-17-route-map-reads.mjs [--dry-run]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";

// [region, id, source]
const newSources = [
  ["la-acadiana", "lafayette-route-map-2026", { name: "City of Lafayette, 2026 Mardi Gras route map", kind: "city", url: "https://www.lafayettela.gov/media/m1xpsq0p/mardi-gras-map-2026.png", publisher: "city-of-lafayette" }],
  ["la-capital", "mutts-parade-map", { name: "CAAWS, Mystic Krewe of Mutts parade map", kind: "organiser", url: "https://caaws.org/wp-content/uploads/2020/06/Parade-Map.jpg", publisher: "caaws" }],
  ["la-nola", "barkus-route-map-2026", { name: "Krewe of Barkus, route map (photo dated 01-20-26)", kind: "organiser", url: "https://cdn.shopify.com/s/files/1/1408/6056/files/IMG_20260120_143032.jpg", publisher: "krewe-of-barkus" }],
];

const L = (...pairs) => pairs.map(([along, to]) => ({ along, to }));
const mk = (o) => ({
  town: o.town, bbox: o.bbox, year: o.year, review: "unreviewed", directionKnown: true,
  ...(o.aliases ? { aliases: o.aliases } : {}), ...(o.join ? { joinCornersMetres: o.join } : {}), start: o.start, legs: o.legs, "read from": o.src, note: o.note,
});

const lafTail = [["West Vermilion Street", "Johnston Street"], ["Johnston Street", "North College Drive"], ["North College Drive", "Reinhardt Drive"]];
const lafNote = "Read from the City of Lafayette's 2026 map. The map turns north on Reinhardt Drive and ends inside the Cajun Field lots; the end is placed at the corner of North College Road and Reinhardt Drive, the nearest cross street.";
const lafBox = [30.195, -92.06, 30.24, -91.99];
const lafAlias = { "Jefferson Street": ["Rue Jefferson", "Jefferson Boulevard"], "Chestnut Street": ["North Chestnut Street"], "West Vermilion Street": ["Rue Vermilion Ouest", "East Vermilion Street", "Rue Vermilion Est"], "North College Drive": ["North College Road"] };

const defs = {
  "lafayette-childrens": mk({
    town: "Lafayette", bbox: lafBox, year: 2026, aliases: lafAlias, join: 30,
    start: { street: "Lafayette Street", cross: "West Vermilion Street" },
    legs: L(...lafTail),
    src: ["lafayette-2026", "lafayette-route-map-2026"],
    note: `${lafNote} The Children's Parade starts at Lafayette Street and West Vermilion Street, per the city.`,
  }),
  "baton-rouge-mutts": mk({
    town: "Baton Rouge", bbox: [30.438, -91.196, 30.46, -91.172], year: 2027,
    aliases: { "St. Ferdinand Street": ["Saint Ferdinand Street"], "8th Street": ["North 8th Street"], "4th Street": ["North 4th Street"] },
    start: { street: "North Boulevard", cross: "St. Ferdinand Street" },
    legs: L(["North Boulevard", "8th Street"], ["8th Street", "North Boulevard"], ["North Boulevard", "4th Street"]),
    src: ["mutts-2027", "mutts-parade-map"],
    note: "Read from the organizer's parade map (undated image) and the 2027 page, which says the parade rolls on North Boulevard from a lineup on St. Ferdinand Street. Up one side of North Boulevard, around at 8th Street, back down the other side to 4th Street.",
  }),
  "new-orleans-barkus": mk({
    town: "New Orleans", bbox: [29.952, -90.076, 29.966, -90.059], year: 2026,
    aliases: { "St. Ann Street": ["Saint Ann Street"], "Orleans Avenue": ["Orleans Street"] },
    start: { street: "St. Ann Street", cross: "North Rampart Street" },
    legs: L(["North Rampart Street", "Dumaine Street"], ["Dumaine Street", "Burgundy Street"], ["Burgundy Street", "St. Ann Street"], ["St. Ann Street", "Dauphine Street"], ["Dauphine Street", "Dumaine Street"], ["Dumaine Street", "Royal Street"], ["Royal Street", "Orleans Avenue"], ["Orleans Avenue", "North Rampart Street"]),
    src: ["krewe-of-barkus-site-2027", "barkus-route-map-2026"],
    note: "Read from the krewe's route map, a photo dated 01-20-26 on its 2027 parade page, which also says the parade is 15 blocks, stops at Good Friends Bar at Dauphine and St. Ann, and ends inside Armstrong Park through the Basin Street entrance.",
  }),
  "shreveport-highland": mk({
    town: "Shreveport", bbox: [32.465, -93.756, 32.508, -93.725], year: 2027,
    aliases: { "Gladstone Street": ["Gladstone Boulevard"] },
    start: { street: "Gilbert Drive", cross: "Gregg Avenue" },
    legs: L(["Gilbert Drive", "Gladstone Street"], ["Gladstone Street", "Creswell Avenue"], ["Creswell Avenue", "Herndon Street"], ["Herndon Street", "Centenary Boulevard"], ["Centenary Boulevard", "Gladstone Street"], ["Gladstone Street", "Gilbert Drive"]),
    src: ["highland-2027"],
    note: "Read from the route graphic on the krewe's page, made for the 2020 season. The 2027 page text agrees: the parade starts at Gilbert and Ockley (Gregg Avenue) and ends when the float turns south from Centenary Boulevard and Gladstone Street onto Gilbert Drive. The map's west street is Creswell Avenue.",
  }),
  "larose-versailles": mk({
    town: "Larose", bbox: [29.53, -90.39, 29.59, -90.33], year: 2027,
    start: { street: "East Main Street", cross: "East 5th Street" },
    legs: L(["East Main Street", "ABC Lane"]),
    src: ["lafourche-tourism-krewe-of-versailles-2027"],
    note: "Read from the route image on the tourism page (undated): from East 5th Street in Larose along Main Street, across the bayou, to Cut Off Elementary on West 5th Street, Cut Off.",
  }),
  "larose-bon-temps": mk({
    town: "Larose", bbox: [29.50, -90.39, 29.59, -90.33], year: 2027,
    start: { street: "West Main Street", point: [-90.3743, 29.5678] },
    legs: L(["West Main Street", "West 79th Street"]),
    src: ["krewe-du-bon-temps-2027"],
    note: "Read from the route image on the tourism page (undated): from West 15th Street in Larose (the start is the point on West Main Street nearest the end of West 15th Street, which does not touch it in the street data) along West Main Street (LA 1, the west bank of the bayou) to the Cut Off Youth Center at West 79th Street.",
  }),
};

// [series id, group, route.status, note]
const links = [
  ...["krewe-of-hercules", "krewe-of-aquarius", "krewe-of-titans-houma", "krewe-of-aphrodite", "krewe-of-cleopatra-houma", "krewe-of-houmas", "krewe-of-kajuns"]
    .map((id) => [id, "houma-bayou-gardens", "text", "West Houma route. Explore Houma's 2024 route map shows the same streets."]),
  ["lafayette-childrens", "lafayette-childrens", "map-seen", "The city's 2026 route; the 2027 route is not out yet."],
  ["mystic-krewe-of-mutts", "baton-rouge-mutts", "text", ""],
  ["krewe-of-barkus", "new-orleans-barkus", "text", "The krewe's 2026 route map; check the krewe's page for 2027."],
  ["krewe-of-highland", "shreveport-highland", "text", "The krewe's route graphic is from the 2020 season; the 2027 page agrees on the start and the end."],
  ["krewe-of-versailles", "larose-versailles", "text", ""],
  ["krewe-du-bon-temps", "larose-bon-temps", "text", ""],
];

const model = readModel(root);
const { events, sources } = flat(model);
for (const [region, id, source] of newSources) {
  if (sources[id]) continue;
  addSource(model, region, id, source);
  appendIds(model, [{ kind: "source", id }], checked);
}
appendIds(model, Object.keys(defs).map((id) => ({ kind: "group", id })), checked);

const defsPath = `${root}data/route-defs.json`;
const routeDefs = JSON.parse(readFileSync(defsPath, "utf8"));
for (const [id, def] of Object.entries(defs)) routeDefs.routes[id] = def;

for (const [id, group, status, note] of links) {
  const series = events.find((e) => e.id === id);
  if (!series) throw new Error(`no series ${id}`);
  if (!existsSync(`${root}data/routes/${group}.geojson`)) { console.log(`${id}: waits for a traced ${group}`); continue; }
  if (series.route.status !== "none") { console.log(`${id}: already ${series.route.status} ${series.route.group}`); continue; }
  series.route = { status, group, note };
  console.log(`${id}: ${group}`);
}
if (!dry) {
  writeModel(root, model);
  writeFileSync(defsPath, `${JSON.stringify(routeDefs, null, 2)}\n`);
}
