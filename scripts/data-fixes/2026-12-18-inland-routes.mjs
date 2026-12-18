// One-off: #320 routes for the inland Alabama and Mississippi parades, read 12-18-26. Writes the route definition for
// the Carnegie Carnival Parade (Decatur) into data/route-defs.json and reserves its group id.
// Tracing is separate (node scripts/trace-routes.mjs carnegie-carnival-parade). A parade is linked to its group only once
// the group has a traced line in data/routes/, so run this again after tracing. Then node scripts/build-worker-data.mjs.
//
// Left out, and why:
//   huntsville-mardi-gras-grand-parade: the city's 2026 notice gives the legs (Meridian Street and Cleveland Avenue, south on
//     Meridian, west on Monroe, south on Spragins, east on Holmes, south on Washington, end near Greene Street and Eustis
//     Avenue, north on Greene to the start). Cleveland Avenue has no segment that reaches Meridian Street in the street data
//     (the one named way ends about 0.3 mile west), so the start and the finish cannot be placed without a guess; Washington
//     Street also never meets Eustis Avenue in the data. No 2027 date or route is out yet.
//   hattiesburg-caerus-mardi-gras-parade: the city's 2026 notice gives only "along Hardy Street ... to North 39th Avenue"
//     with no start, and older notices (2019 and earlier) give a different start and end.
//   La Petite Parade (Headland): lines up and ends at Douglas Park, no streets given.
//   Millbrook, Wetumpka, Auburn, Gadsden, St. Catherine, Olive Branch, Meridian: the pages give no streets.
//   Cullman and Prattville: the pages refuse plain requests (bot checks), not read.
// Usage: node scripts/data-fixes/2026-12-18-inland-routes.mjs [--dry-run]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-18";

const defs = {
  "carnegie-carnival-parade": {
    town: "Decatur", bbox: [34.598, -86.995, 34.615, -86.972], year: 2027, review: "unreviewed", directionKnown: true,
    aliases: {
      "Lee Street": ["Lee Street Northeast"],
      "2nd Avenue": ["2nd Avenue Northeast", "2nd Avenue Southeast"],
      "Grant Street": ["Grant Street Southeast"],
    },
    start: { street: "Bank Street", cross: "Lee Street" },
    legs: [
      { along: "Lee Street", to: "2nd Avenue" },
      { along: "2nd Avenue", to: "Grant Street" },
    ],
    "read from": ["carnegie-carnival-parade-2027"],
    note: "Read from the organizer's parade page (2027): the route begins on Bank Street at Founder's Park near the Old State Bank, continues on Lee Street to 2nd Avenue and ends at Grant Street. The start is placed at the corner of Bank Street and Lee Street, the nearest cross street to the park, and the line turns south on 2nd Avenue, the street the page ends on, to Grant Street. The open data names the streets with a direction (Lee Street Northeast, 2nd Avenue Northeast and Southeast, Grant Street Southeast). Check the turn onto 2nd Avenue against the map.",
  },
};

// [series id, group, route.status, note]
const links = [
  ["carnegie-carnival-parade", "carnegie-carnival-parade", "text", "The organizer's 2027 parade page: Bank Street at Founder's Park, Lee Street to 2nd Avenue, ending at Grant Street. The start is placed at Bank Street and Lee Street."],
];

const model = readModel(root);
const { events } = flat(model);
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
