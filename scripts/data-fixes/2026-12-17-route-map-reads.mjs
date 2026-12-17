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
  ["la-acadiana", "youngsville-route-map-2026", { name: "City of Youngsville, 2026 Mardi Gras parade route map", kind: "city", url: "https://www.youngsville.us/wp-content/uploads/2026/02/Parade-Route-Map-20261.pdf", publisher: "city-of-youngsville" }],
  ["la-north", "dionysos-route-map-2026", { name: "Krewe of Dionysos, 2026 parade route map (revised)", kind: "organiser", url: "https://kreweofdionysos.com/wp-content/uploads/2025/12/2026-parade-route-revised.png", publisher: "krewe-of-dionysos" }],
  ["la-capital", "mutts-parade-map", { name: "CAAWS, Mystic Krewe of Mutts parade map", kind: "organiser", url: "https://caaws.org/wp-content/uploads/2020/06/Parade-Map.jpg", publisher: "caaws" }],
  ["la-nola", "barkus-route-map-2026", { name: "Krewe of Barkus, route map (photo dated 01-20-26)", kind: "organiser", url: "https://cdn.shopify.com/s/files/1/1408/6056/files/IMG_20260120_143032.jpg", publisher: "krewe-of-barkus" }],
];

const L = (...pairs) => pairs.map(([along, to]) => ({ along, to }));
const mk = (o) => ({
  town: o.town, bbox: o.bbox, year: o.year, review: "unreviewed", directionKnown: true,
  ...(o.aliases ? { aliases: o.aliases } : {}), start: o.start, legs: o.legs, "read from": o.src, note: o.note,
});

const lafTail = [["West Vermilion Street", "Johnston Street"], ["Johnston Street", "North College Drive"], ["North College Drive", "Reinhardt Drive"], ["Reinhardt Drive", "Cajundome Boulevard"]];
const lafNote = "Read from the City of Lafayette's 2026 map. The map ends the line at Cajun Field inside the stadium lots; the end is placed at the nearest cross street on Reinhardt Drive.";
const lafBox = [30.195, -92.04, 30.24, -91.99];
const lafAlias = { "West Vermilion Street": ["East Vermilion Street"] };

const defs = {
  "lafayette-downtown": mk({
    town: "Lafayette", bbox: lafBox, year: 2026, aliases: lafAlias,
    start: { street: "Jefferson Street", cross: "Surrey Street" },
    legs: L(["Jefferson Street", "Chestnut Street"], ["Chestnut Street", "North Grant Street"], ["North Grant Street", "West Congress Street"], ["West Congress Street", "Lafayette Street"], ["Lafayette Street", "West Vermilion Street"], ...lafTail),
    src: ["lafayette-2026", "lafayette-route-map-2026"],
    note: `${lafNote} The map labels the diagonal between Chestnut Street and West Congress Street North Grant Street, then Buchanan Street.`,
  }),
  "lafayette-childrens": mk({
    town: "Lafayette", bbox: lafBox, year: 2026, aliases: lafAlias,
    start: { street: "Lafayette Street", cross: "West Vermilion Street" },
    legs: L(...lafTail),
    src: ["lafayette-2026", "lafayette-route-map-2026"],
    note: `${lafNote} The Children's Parade starts at Lafayette Street and West Vermilion Street, per the city.`,
  }),
  "youngsville-main": mk({
    town: "Youngsville", bbox: [30.07, -92.01, 30.12, -91.96], year: 2026,
    start: { street: "Chemin Metairie Road", cross: "Finnegan Way" },
    legs: L(["Chemin Metairie Road", "East Milton Avenue"], ["East Milton Avenue", "Bonin Road"], ["Bonin Road", "Iberia Street"], ["Iberia Street", "Youngsville Highway"]),
    src: ["youngsville-route-map-2026"],
    note: "Read from the City of Youngsville's 2026 map. The road running north from the curve at the sports complex is read as Chemin Metairie Road continuing. The end is the Clock roundabout, placed at Iberia Street and Youngsville Highway.",
  }),
  "natchitoches-dionysos": mk({
    town: "Natchitoches", bbox: [31.74, -93.115, 31.775, -93.07], year: 2026,
    start: { street: "South Drive", cross: "Keyser Avenue" },
    legs: L(["South Drive", "Keyser Avenue"], ["Keyser Avenue", "Jefferson Street"], ["Jefferson Street", "Front Street"], ["Front Street", "Texas Street"], ["Texas Street", "Second Street"], ["Second Street", "Church Street"]),
    src: ["dionysos-route-map-2026", "krewe-of-dionysos-route"],
    note: "Read from the krewe's revised 2026 route map; the tourism page lists the same streets. Keyser Avenue crosses the Cane River on the Keyser Bridge.",
  }),
  "baton-rouge-mutts": mk({
    town: "Baton Rouge", bbox: [30.438, -91.196, 30.46, -91.172], year: 2027,
    start: { street: "North Boulevard", cross: "St. Ferdinand Street" },
    legs: L(["North Boulevard", "8th Street"], ["8th Street", "North Boulevard"], ["North Boulevard", "4th Street"]),
    src: ["mutts-2027", "mutts-parade-map"],
    note: "Read from the organizer's parade map (undated image) and the 2027 page, which says the parade rolls on North Boulevard from a lineup on St. Ferdinand Street. Up one side of North Boulevard, around at 8th Street, back down the other side to 4th Street.",
  }),
  "new-orleans-barkus": mk({
    town: "New Orleans", bbox: [29.952, -90.076, 29.966, -90.059], year: 2026,
    start: { street: "St. Ann Street", cross: "North Rampart Street" },
    legs: L(["North Rampart Street", "Dumaine Street"], ["Dumaine Street", "Burgundy Street"], ["Burgundy Street", "St. Ann Street"], ["St. Ann Street", "Dauphine Street"], ["Dauphine Street", "Dumaine Street"], ["Dumaine Street", "Royal Street"], ["Royal Street", "Orleans Avenue"], ["Orleans Avenue", "North Rampart Street"]),
    src: ["krewe-of-barkus-site-2027", "barkus-route-map-2026"],
    note: "Read from the krewe's route map, a photo dated 01-20-26 on its 2027 parade page, which also says the parade is 15 blocks, stops at Good Friends Bar at Dauphine and St. Ann, and ends inside Armstrong Park through the Basin Street entrance.",
  }),
  "shreveport-highland": mk({
    town: "Shreveport", bbox: [32.484, -93.756, 32.512, -93.728], year: 2027,
    start: { street: "Gilbert Drive", cross: "Gregg Avenue" },
    legs: L(["Gilbert Drive", "Gladstone Street"], ["Gladstone Street", "Cornwall Avenue"], ["Cornwall Avenue", "Herndon Street"], ["Herndon Street", "Centenary Boulevard"], ["Centenary Boulevard", "Gladstone Street"], ["Gladstone Street", "Gilbert Drive"]),
    src: ["highland-2027"],
    note: "Read from the route graphic on the krewe's page, made for the 2020 season. The 2027 page text agrees: the parade starts at Gilbert and Ockley (Gregg Avenue) and ends when the float turns south from Centenary Boulevard and Gladstone Street onto Gilbert Drive. The map's west street reads as Cornwall Avenue.",
  }),
  "larose-versailles": mk({
    town: "Larose", bbox: [29.53, -90.39, 29.59, -90.33], year: 2027,
    start: { street: "East Main Street", cross: "East 5th Street" },
    legs: L(["East Main Street", "West 5th Street"]),
    src: ["lafourche-tourism-krewe-of-versailles-2027"],
    note: "Read from the route image on the tourism page (undated): from East 5th Street in Larose along Main Street, across the bayou, to Cut Off Elementary on West 5th Street, Cut Off.",
  }),
  "larose-bon-temps": mk({
    town: "Larose", bbox: [29.53, -90.39, 29.59, -90.33], year: 2027,
    start: { street: "East Main Street", cross: "West 15th Street" },
    legs: L(["East Main Street", "West 79th Street"]),
    src: ["krewe-du-bon-temps-2027"],
    note: "Read from the route image on the tourism page (undated): from West 15th Street in Larose along East Main Street to the Cut Off Youth Center at West 79th Street.",
  }),
  "huntsville-downtown": mk({
    town: "Huntsville", bbox: [34.715, -86.6, 34.75, -86.57], year: 2026,
    start: { street: "Meridian Street", cross: "Cleveland Avenue" },
    legs: L(["Meridian Street", "Monroe Street"], ["Monroe Street", "Spragins Street"], ["Spragins Street", "Holmes Avenue"], ["Holmes Avenue", "Washington Street"], ["Washington Street", "Eustis Avenue"], ["Eustis Avenue", "Greene Street"], ["Greene Street", "Cleveland Avenue"]),
    src: ["huntsville-mardi-gras-grand-parade-2026"],
    note: "City of Huntsville police notice for the 2026 parade. It ends near Greene Street and Eustis Avenue, then heads north on Greene Street and finishes near Meridian Street and Cleveland Avenue; the last block along Cleveland Avenue is not drawn.",
  }),
};

// [series id, group, route.status, note]
const links = [
  ...["krewe-of-hercules", "krewe-of-aquarius", "krewe-of-titans-houma", "krewe-of-aphrodite", "krewe-of-cleopatra-houma", "krewe-of-houmas", "krewe-of-kajuns"]
    .map((id) => [id, "houma-bayou-gardens", "text", "West Houma route. Explore Houma's 2024 route map shows the same streets."]),
  ...["lafayette-kick-off", "krewe-of-bonaparte", "lafayette-monday-night", "king-gabriels", "lafayette-mardi-gras-festival", "lafayette-independent", "krewe-of-rio"]
    .map((id) => [id, "lafayette-downtown", "map-seen", "The city's 2026 route; the 2027 route is not out yet."]),
  ["lafayette-childrens", "lafayette-childrens", "map-seen", "The city's 2026 route; the 2027 route is not out yet."],
  ["youngsville-mardi-gras", "youngsville-main", "map-seen", "The city's 2026 route; the 2027 route is not out yet."],
  ["krewe-of-dionysos", "natchitoches-dionysos", "map-seen", "The krewe's 2026 route; the 2027 route is not out yet."],
  ["mystic-krewe-of-mutts", "baton-rouge-mutts", "text", ""],
  ["krewe-of-barkus", "new-orleans-barkus", "text", "The krewe's 2026 route map; check the krewe's page for 2027."],
  ["krewe-of-highland", "shreveport-highland", "text", "The krewe's route graphic is from the 2020 season; the 2027 page agrees on the start and the end."],
  ["krewe-of-versailles", "larose-versailles", "text", ""],
  ["krewe-du-bon-temps", "larose-bon-temps", "text", ""],
  ["huntsville-mardi-gras-grand-parade", "huntsville-downtown", "text", "The city's 2026 route; no 2027 route yet."],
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
for (const [id, def] of Object.entries(defs)) routeDefs.routes[id] ??= def;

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
