// One-off, 12-10-26 (issue 115). Jefferson Parish's routes, read by eye off the parish tourism
// board's 2025 route maps (Visit Jefferson Parish, "Mardi Gras Parade Routes": pictures, no text),
// and the 2026 dates JP Transit's Mardi Gras brochure gives.
//   - Metairie: "All Metairie parades take the following route": Veterans Memorial Boulevard from
//     Clearview Parkway east, up Severn Avenue to 18th Street and back, up Bonnabel Boulevard to Nero
//     Street and back, ending at Martin Behrman Avenue. The map's start sits a little east of
//     Clearview, with a turn back west to it; the route here starts at the corner.
//   - Kenner (Krewe of Isis): West Esplanade Avenue from Esplanade Mall west to Loyola Drive, north
//     to Vintage Drive, east to Chateau Boulevard, north to Joe Yenni Boulevard, east to Williams
//     Boulevard by the Pontchartrain Center.
//   - Westbank (Marrero): Lapalco Boulevard from Berger Road east, north on a street the map leaves
//     unnamed, then east on the Westbank Expressway past Walkertown Way. Not traced: in the open data
//     August Avenue meets Barataria Boulevard, but Walkertown Way lies west of Barataria and east of
//     Ames Boulevard, so the map fits neither street cleanly. The route stays in words.
// JP Transit's 2026 brochure: Krewe of Isis on Saturday, Feb. 14, and two Marrero parades the list
// held (their parish was unclear): the Mystic Krewe of Music on Monday, Feb. 9 and the Krewe of
// Nandi on Wednesday, Feb. 11 (transit, so Confirmed). WAFB's 2026 list gives both at 6 pm. Visit
// Jefferson Parish says Music follows Nandi's route.
// Run: node scripts/data-fixes/2026-12-10-jefferson-routes.mjs
// Then: node scripts/trace-routes.mjs, the boxed-in, sit-down and lots scripts, npm run check
import { readFileSync, writeFileSync } from "node:fs";
import { editData } from "../../lib/data-edit.mjs";

const root = new URL("../../", import.meta.url);
const file = new URL("data/parades.json", root);
const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const data = JSON.parse(text);
const defsFile = new URL("data/route-defs.json", root);
const defs = JSON.parse(readFileSync(defsFile, "utf8"));
const CHECKED = "2026-12-10";

const sources = {
  "visit-jefferson-routes-2025": { name: "Visit Jefferson Parish: Mardi Gras parade routes", kind: "tourism", url: "https://www.visitjeffersonparish.com/events/festivals/mardi-gras/mardi-gras-parade-routes/" },
  "wafb-2026": { name: "WAFB: 2026 Mardi Gras parade schedule", kind: "news", url: "https://www.wafb.com/2026/01/06/2026-mardi-gras-parade-schedule-routes-times/" },
};
const WESTBANK_NOTE = "Through Marrero: Lapalco Boulevard east from Berger Road, north on a street the parish's 2025 map leaves unnamed, then east on the Westbank Expressway to its end past Walkertown Way. Not drawn here, since the map does not name that street.";
const westbankParades = [
  { id: "krewe-of-nandi", name: "Krewe of Nandi parade", date: "2026-02-11", days: -6 },
  { id: "mystic-krewe-of-music", name: "Mystic Krewe of Music parade", date: "2026-02-09", days: -8 },
];
const newIds = [];
for (const w of westbankParades) {
  if (data.parades.some((p) => p.id === w.id)) throw new Error(`parade ${w.id} already exists`);
  data.parades.push({
    id: w.id, name: w.name, region: "la-nola", city: "Marrero", counties: ["Jefferson"], organiser: null, tags: ["night"],
    slot: { type: "offset", days: w.days }, usualTime: "18:00", follows: null,
    route: { status: "none", group: null, note: WESTBANK_NOTE },
    years: { 2026: { date: w.date, time: "18:00", status: "confirmed", sources: ["jp-transit-2026", "wafb-2026"], checked: CHECKED } },
  });
  newIds.push(w.id);
}
const READ = ["visit-jefferson-routes-2025"];
const base = { year: 2025, review: "unreviewed", directionKnown: true, "read from": READ };

const routes = {
  "jefferson-metairie": {
    town: "Metairie", bbox: [29.99, -90.195, 30.025, -90.125], ...base,
    start: { street: "Veterans Memorial Boulevard", cross: "Clearview Parkway" },
    legs: [
      { along: "Veterans Memorial Boulevard", to: "Severn Avenue" },
      { along: "Severn Avenue", to: "18th Street" },
      { along: "Severn Avenue", to: "Veterans Memorial Boulevard" },
      { along: "Veterans Memorial Boulevard", to: "Bonnabel Boulevard" },
      { along: "Bonnabel Boulevard", to: "Nero Street" },
      { along: "Bonnabel Boulevard", to: "Veterans Memorial Boulevard" },
      { along: "Veterans Memorial Boulevard", to: "Martin Behrman Avenue" },
    ],
    note: "Read off the parish's 2025 route map. The map starts a little east of Clearview Parkway and turns back west to it; this line starts at the corner.",
  },
  "jefferson-kenner": {
    town: "Kenner", bbox: [30.0, -90.29, 30.05, -90.22], ...base,
    start: { street: "West Esplanade Avenue", cross: "Williams Boulevard" },
    legs: [
      { along: "West Esplanade Avenue", to: "Loyola Drive" },
      { along: "Loyola Drive", to: "Vintage Drive" },
      { along: "Vintage Drive", to: "Chateau Boulevard" },
      { along: "Chateau Boulevard", to: "Joe Yenni Boulevard" },
      { along: "Joe Yenni Boulevard", to: "Williams Boulevard" },
    ],
    note: "Read off the parish's 2025 route map for the Krewe of Isis. The map starts by Esplanade Mall, near Williams Boulevard.",
  },
};

const METAIRIE = ["krewe-of-little-rascals", "krewe-of-excalibur", "magical-krewe-of-mad-hatters", "krewe-of-symphony", "krewe-of-athena", "krewe-of-centurions", "krewe-of-atlas", "krewe-of-argus", "krewe-of-elks-jeffersonians"];
const KENNER = ["krewe-of-isis"];
const groups = { "jefferson-metairie": METAIRIE, "jefferson-kenner": KENNER };

const routeIds = [];
for (const [group, ids] of Object.entries(groups)) {
  if (defs.routes[group]) throw new Error(`route ${group} already defined`);
  defs.routes[group] = routes[group];
  for (const id of ids) {
    const p = data.parades.find((x) => x.id === id);
    if (!p) throw new Error(`no parade ${id}`);
    p.route = { status: "map-seen", group, note: "" };
    routeIds.push(id);
  }
}
const isis = data.parades.find((p) => p.id === "krewe-of-isis");
if (Object.keys(isis.years).length) throw new Error("krewe-of-isis already has dates");
isis.years = { 2026: { date: "2026-02-14", time: null, status: "confirmed", sources: ["jp-transit-2026"], checked: CHECKED } };
for (const [id, s] of Object.entries(sources)) {
  if (data.sources[id]) throw new Error(`source ${id} already exists`);
  data.sources[id] = s;
}

writeFileSync(file, editData(text, data, { newParadeIds: newIds, routeParadeIds: routeIds, paradeIds: ["krewe-of-isis", ...newIds], sourceIds: Object.keys(sources) }));
writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
console.log(`defined ${Object.keys(groups).join(", ")}; ${routeIds.length} parades on them; Isis 2026 date`);
