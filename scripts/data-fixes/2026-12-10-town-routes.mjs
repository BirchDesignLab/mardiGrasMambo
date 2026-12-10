// One-off, 12-10-26. Town routes in the New Orleans and Mobile areas, traced from the route as
// written. Each route below was read on its source page this day:
//   - MardiGrasNewOrleans.com's page for each parade (the route text under "Parade Route"; the dates
//     on that site are projections and are not used):
//       Slidell: Titans, Antheia and Dionysus from Spartan Drive and Highway 11 (Pontchartrain Drive in
//         the open data), north to Gause Boulevard, east to "just east of" Kensington Boulevard.
//         Poseidon starts at Berkley Street and Spartan Drive, northwest on Spartan to Highway 11.
//         Selene ends at Corporate Square Drive.
//       Abita Springs (Push Mow; the page says the route may change). Folsom and Bush are not traced:
//         in the open data Olive and Garfield streets do not meet, and Cowart Road reaches Highway 41
//         only over an unnamed stretch.
//   - Covington Police, 2025 route pages (MardiGrasNewOrleans.com's Covington text agrees but says
//     Taylor Street where the police say Tyler Street):
//       Olympia: south on N. Columbia St to E. Boston St, west on Boston to S. Jefferson Ave, south on
//         Jefferson to E. 15th Ave, west on 15th to S. Tyler St, north on Tyler to W. 23rd Ave, east on
//         23rd to N. Jefferson Ave, south on Jefferson to E. Boston St, east on Boston to N. Columbia St,
//         north on Columbia to N. Jefferson Ave, where it ends.
//       Carnival in Covington on Mardi Gras day (the Covington Lions Club, then the Krewe of Bogue
//         Falaya): the same loop to W. 23rd Ave and N. Jefferson Ave, then north on N. Jefferson Ave,
//         ending at W. 26th Avenue. (MardiGrasNewOrleans.com gives 25th and 27th; the police page wins.)
//   - St. Bernard Sheriff's Office (Nemesis): W. Judge Perez Drive from the Sigur Civic Center west
//     to a U-turn at Dr. Meraux, east to a U-turn at Campagna Drive, back to the Civic Center.
//   - City of Gulf Shores (2026): from Clubhouse Drive south on Highway 59 to Highway 182.
//   - Bham Now's 2026 list: Daphne along Main Street from Whispering Pines Road to College Avenue.
// Routes whose streets the open data leaves unnamed (Pearl River's LA 41, Saraland's US 43) or
// whose text names no end (Dauphin Island, Foley, Orange Beach) stay in words.
// Run: node scripts/data-fixes/2026-12-10-town-routes.mjs
// Then: node scripts/trace-routes.mjs <groups>, the boxed-in, sit-down and lots scripts, npm run check
import { readFileSync, writeFileSync } from "node:fs";
import { editData } from "../../lib/data-edit.mjs";

const root = new URL("../../", import.meta.url);
const file = new URL("data/parades.json", root);
const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const data = JSON.parse(text);
const defsFile = new URL("data/route-defs.json", root);
const defs = JSON.parse(readFileSync(defsFile, "utf8"));
const only = process.argv.slice(2);

const MGNO = "https://www.mardigrasneworleans.com/parades/";
const mgno = (id, page, krewe) => [id, { name: `MardiGrasNewOrleans.com: ${krewe} parade route`, kind: "tourism", url: MGNO + page }];
const sources = Object.fromEntries([
  mgno("mgno-slidell-route-2026", "krewe-of-titans", "Krewe of Titans"),
  mgno("mgno-poseidon-route-2026", "krewe-of-poseidon", "Krewe of Poseidon"),
  mgno("mgno-selene-route-2026", "krewe-of-selene", "Krewe of Selene"),
  mgno("mgno-push-mow-route-2026", "krewe-of-push-mow", "Krewe of Push Mow"),
  ["covington-pd-olympia-2025", { name: "Covington Police: Krewe of Olympia parade route and safety information (2025)", kind: "city", url: "https://www.covla.com/?p=14907" }],
  ["covington-pd-mardi-gras-day-2025", { name: "Covington Police: Carnival in Covington parade route and safety information (2025)", kind: "city", url: "https://www.covla.com/news-from-cpd/carnival-in-covington-mardi-gras-parade-route-and-safety-information/" }],
]);

const base = (year, read) => ({ year, review: "unreviewed", directionKnown: true, "read from": read });
const SLIDELL_BOX = [30.23, -89.81, 30.3, -89.74];
const SLIDELL_START = { street: "Spartan Drive", cross: "Pontchartrain Drive" };
const SLIDELL_LEGS = [
  { along: "Pontchartrain Drive", to: "Front Street" },
  { along: "Front Street", to: "Gause Boulevard" },
  { along: "Gause Boulevard", to: "Kensington Boulevard" },
];
const SLIDELL_ALIASES = { "Gause Boulevard": ["Gause Boulevard West", "Gause Boulevard East"] };
const SLIDELL_NOTE = "Highway 11 is Pontchartrain Drive, then Front Street, in the open data. The text ends just east of Kensington Boulevard; the line ends at the corner.";
const COV_BOX = [30.46, -90.12, 30.49, -90.09];
const COV_START = { street: "North Columbia Street", cross: "North Jefferson Avenue" };
const COV_LOOP = [
  { along: "North Columbia Street", to: "East Boston Street" },
  { along: "East Boston Street", to: "South Jefferson Avenue" },
  { along: "South Jefferson Avenue", to: "15th Avenue" },
  { along: "15th Avenue", to: "Tyler Street" },
  { along: "Tyler Street", to: "23rd Avenue" },
  { along: "23rd Avenue", to: "North Jefferson Avenue" },
];
const COV_ALIASES = {
  "15th Avenue": ["East 15th Avenue", "West 15th Avenue"],
  "23rd Avenue": ["East 23rd Avenue", "West 23rd Avenue"],
  "East Boston Street": ["East 21st Avenue"],
  "Tyler Street": ["South Tyler Street", "North Tyler Street"],
};
const COV_JOIN = 70;
const COV_NOTE = "The two Covington routes share the loop and differ only at the end. West of Theard Street, Boston Street (US 190 Business) is East 21st Avenue in the open data, and the open data has no street through its junction with Jefferson Avenue (about 70 m across), so that corner is joined straight across.";

const routes = {
  "slidell-gause": {
    town: "Slidell", bbox: SLIDELL_BOX, ...base(2026, ["mgno-slidell-route-2026"]), aliases: SLIDELL_ALIASES,
    start: SLIDELL_START, legs: SLIDELL_LEGS, note: SLIDELL_NOTE,
  },
  "slidell-poseidon": {
    town: "Slidell", bbox: SLIDELL_BOX, ...base(2026, ["mgno-poseidon-route-2026"]), aliases: SLIDELL_ALIASES,
    start: { street: "Spartan Drive", cross: "Berkley Street" },
    legs: [{ along: "Spartan Drive", to: "Pontchartrain Drive" }, ...SLIDELL_LEGS], note: SLIDELL_NOTE,
  },
  "slidell-selene": {
    town: "Slidell", bbox: SLIDELL_BOX, ...base(2026, ["mgno-selene-route-2026"]), aliases: SLIDELL_ALIASES,
    start: SLIDELL_START, legs: [SLIDELL_LEGS[0], SLIDELL_LEGS[1], { along: "Gause Boulevard", to: "Corporate Square Drive" }],
    note: "Highway 11 is Pontchartrain Drive, then Front Street, in the open data.",
  },
  "covington-mardi-gras-day": {
    town: "Covington", bbox: COV_BOX, ...base(2025, ["covington-pd-mardi-gras-day-2025"]), aliases: COV_ALIASES, joinCornersMetres: COV_JOIN,
    start: COV_START, legs: [...COV_LOOP, { along: "North Jefferson Avenue", to: "West 26th Avenue" }],
    note: COV_NOTE + " The police page has the parades go north on Jefferson to Columbia Street but end at West 26th Avenue, the corner before it; the line ends at 26th.",
  },
  "covington-olympia": {
    town: "Covington", bbox: COV_BOX, ...base(2025, ["covington-pd-olympia-2025"]), aliases: COV_ALIASES, joinCornersMetres: COV_JOIN,
    start: COV_START,
    legs: [...COV_LOOP, { along: "North Jefferson Avenue", to: "East Boston Street" }, { along: "East Boston Street", to: "North Columbia Street" }, { along: "North Columbia Street", to: "North Jefferson Avenue" }],
    note: COV_NOTE,
  },
  "abita-push-mow": {
    town: "Abita Springs", bbox: [30.47, -90.045, 30.49, -90.025], ...base(2026, ["mgno-push-mow-route-2026"]),
    joinCornersMetres: 60,
    start: { street: "Pine Street", cross: "Danny Park Drive" },
    legs: [
      { along: "Pine Street", to: "Level Street" },
      { along: "Level Street", to: "Hickory Street" },
      { along: "Hickory Street", to: "Main Street" },
      { along: "Main Street", to: "Pine Street" },
      { along: "Pine Street", to: "Danny Park Drive" },
    ],
    note: "The page says the route may change. It starts and ends at the recreation district park on Danny Park; in the open data Danny Park Drive stops about 50 m short of Pine Street, so the corner is joined across that gap and the line starts and ends there.",
  },
  "chalmette-nemesis": {
    town: "Chalmette", bbox: [29.92, -89.995, 29.97, -89.94], ...base(2026, ["sbso-2026"]),
    aliases: { "Judge Perez Drive": ["West Judge Perez Drive", "East Judge Perez Drive"] },
    start: { street: "Judge Perez Drive", cross: "Campagna Drive" },
    legs: [
      { along: "Judge Perez Drive", to: "Dr Meraux Boulevard" },
      { along: "Judge Perez Drive", to: "Campagna Drive" },
    ],
    note: "The text starts and ends at the Sigur Civic Center, between the two U-turns; the line runs U-turn to U-turn.",
  },
  "gulf-shores": {
    town: "Gulf Shores", bbox: [30.24, -87.71, 30.29, -87.67], ...base(2026, ["gulf-shores-city-2026"]),
    start: { street: "Gulf Shores Parkway", cross: "Clubhouse Drive" },
    legs: [{ along: "Gulf Shores Parkway", to: "East Beach Boulevard" }],
    note: "Highway 59 is Gulf Shores Parkway in the open data; Highway 182 is Beach Boulevard.",
  },
  "daphne-main": {
    town: "Daphne", bbox: [30.59, -87.92, 30.63, -87.9], ...base(2026, ["bhamnow-2026"]),
    start: { street: "Main Street", cross: "Whispering Pines Road" },
    legs: [{ along: "Main Street", to: "College Avenue" }],
    note: "The list gives it from Whispering Pines Road to College Avenue; the line runs that way.",
  },
};

const groups = {
  "slidell-gause": ["krewe-of-titans", "krewe-of-antheia", "krewe-of-dionysus"],
  "slidell-poseidon": ["krewe-of-poseidon"],
  "slidell-selene": ["krewe-of-selene"],
  "covington-mardi-gras-day": ["covington-lions-club", "krewe-of-bogue-fayala"],
  "covington-olympia": ["krewe-of-olympia"],
  "abita-push-mow": ["krewe-of-push-mow"],
  "chalmette-nemesis": ["knights-of-nemesis"],
  "gulf-shores": ["gulf-shores-mardi-gras"],
  "daphne-main": ["apollos-mystic-ladies", "shadow-barons", "loyal-order-of-the-firetruck"],
};

// The police pages carry the route as a map picture too; both Covington lines were checked against them.
const MAP_SEEN = ["covington-mardi-gras-day", "covington-olympia"];
const routeIds = [];
const usedSources = new Set();
for (const [group, ids] of Object.entries(groups)) {
  if (only.length && !only.includes(group)) continue;
  if (defs.routes[group]) throw new Error(`route ${group} already defined`);
  defs.routes[group] = routes[group];
  for (const s of routes[group]["read from"]) usedSources.add(s);
  for (const id of ids) {
    const p = data.parades.find((x) => x.id === id);
    if (!p) throw new Error(`no parade ${id}`);
    if (p.route.group) throw new Error(`${id} already has a route`);
    p.route = { status: MAP_SEEN.includes(group) ? "map-seen" : "text", group, note: "" };
    routeIds.push(id);
  }
}
const newSources = [];
for (const [id, s] of Object.entries(sources)) {
  if (!usedSources.has(id)) continue;
  if (data.sources[id]) throw new Error(`source ${id} already exists`);
  data.sources[id] = s;
  newSources.push(id);
}

writeFileSync(file, editData(text, data, { routeParadeIds: routeIds, sourceIds: newSources }));
writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
console.log(`defined ${Object.keys(groups).filter((g) => !only.length || only.includes(g)).join(", ")}; ${routeIds.length} parades on them`);
