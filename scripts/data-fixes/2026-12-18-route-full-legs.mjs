// One-off: #320 routes with full street legs, read 12-17-26. Krewe of Centaur and Krewe of Gemini (Shreveport).
// Adds the city notice source, reserves the route group id and writes the route definition (data/route-defs.json).
// Tracing is separate (node scripts/trace-routes.mjs shreveport-centaur-gemini). A parade is linked to its group
// only once the group has a traced line in data/routes/, so run this again after tracing.
//
// NOT RUN YET: npm run build refuses the traced line ("shreveport-centaur-gemini (la-north): 43 of 81 points off the
// map; cut la-north again"). The route's map box leaves the la-north map band, so this waits for the developer's yes to
// a la-north map recut. After the recut: run this script, node scripts/trace-routes.mjs shreveport-centaur-gemini,
// run this script again (it links the two parades), then node scripts/build-worker-data.mjs and the checks.
// The street legs resolve in the street data (5.12 miles); the one join is the interchange noted in the route's note.
//
// Left out, and why (none of these has a start or end the street data can place):
//   zachary-mardi-gras: the start is Church Street Park; Church Street never meets Main Street in the data, so the
//     nearest cross street on Main Street cannot be told without the park's position.
//   pointe-coupee-carnival-club: the start is Rosenwald Elementary on New Roads Street; the data has no position for it.
//   new-roads-lions-club: the route is given to Community Street with no end.
//   krewe-of-oshun-baton-rouge: the start is an address, 8415 Howell Boulevard; the data has no address points and
//     Howell Boulevard has two cross streets, one at each end.
// Usage: node scripts/data-fixes/2026-12-18-route-full-legs.mjs [--dry-run]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";

// [region, id, source]
const newSources = [
  ["la-north", "shreveport-centaur-gemini-psa-2024", { name: "City of Shreveport, Centaur and Gemini parade notice (2024)", kind: "city", url: "https://www.shreveportla.gov/DocumentCenter/View/23772/02012024ParadeInfoTheKreweCentaurGeminiPSA", publisher: "city-of-shreveport" }],
];

const defs = {
  "shreveport-centaur-gemini": {
    town: "Shreveport", bbox: [32.455, -93.76, 32.515, -93.69], year: 2027, review: "unreviewed", directionKnown: true,
    aliases: {
      "Clyde Fant Parkway": ["Clyde Fant Memorial Parkway"],
      "Shreveport-Barksdale Highway": ["Shreveport Barksdale Highway"],
    },
    joinCornersMetres: 120,
    start: { street: "Clyde Fant Parkway", cross: "Lake Street" },
    legs: [
      { along: "Clyde Fant Parkway", to: "Shreveport-Barksdale Highway" },
      { along: "Shreveport-Barksdale Highway", to: "East Kings Highway" },
      { along: "East Kings Highway", to: "East Preston Avenue" },
    ],
    "read from": ["krewe-of-centaur-route", "shreveport-centaur-gemini-psa-2024"],
    note: "Read from the Krewe of Centaur's parade day page (shown for 2027): south on Clyde Fant Parkway from Lake Street to Shreveport-Barksdale Highway, west to East Kings Highway, south on East Kings Highway, and \"The parade ENDS just before Preston St.\" The end is placed at the corner of East Preston Avenue, the nearest cross street, so the line may run a little past the true end. The city's 2024 notice gives the Krewe of Gemini the same streets and ends \"on East Preston Avenue\". The open data spells the parkway \"Clyde Fant Memorial Parkway\". The parkway and the highway meet at an interchange whose ramps the open data does not name, so the trace joins them with one straight piece of about 340 feet. That is longer than any other join in this file; check it against the map.",
  },
};

// [series id, group, route.status, note]
const links = [
  ["krewe-of-centaur", "shreveport-centaur-gemini", "text", "The krewe's parade day page (shown for 2027). The end is placed at East Preston Avenue, the nearest cross street to \"just before Preston St.\""],
  ["krewe-of-gemini-shreveport", "shreveport-centaur-gemini", "text", "The city's 2024 notice gives Gemini these streets. No 2025 to 2027 notice for Gemini has been read, so check the krewe's page for 2027."],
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
