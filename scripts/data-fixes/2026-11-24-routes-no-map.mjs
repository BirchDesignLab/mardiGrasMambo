// One-off, 11-24-26. Routes for five parades that had no traced line (issue 15). The developer:
// "go pull historical data", then "solid and partial and i'll lookup up whatever".
//
// From earlier years' written routes (news schedules, city pages):
// - Lizana: a loop from the school, Cable Bridge Road, right on Northrop Cuevas Road, right on
//   Moran Road, left back onto Cable Bridge Road (2023 and 2026 schedules agree). The open data
//   spells it "Northrup Cuevas Road". Solid.
// - Krewe of Kids, Bay St. Louis: south on Dunbar Avenue, right on Boardman Avenue, B Street, left on
//   Leonhard Avenue, back north on Dunbar (WLOX 2022). The open data spells it "Leonard Avenue". The
//   real start is a little north on Dunbar, by Dunbar Village; the line starts where the loop closes.
// - King's Parade, Moss Point: from Southgate (Main Street at Jefferson) north to McInnis past City
//   Hall (2024), "along Main Street to the Downtown Riverfront" (2026). Traced to McInnis only; where
//   it ends at the riverfront is not named. Partial.
// - Jeep-A-Gras, Long Beach: from the high school lot to Jeff Davis Avenue at Fifth Street (2022, 2026).
//   No street between is named. Traced along Jeff Davis Avenue from the railroad to East 5th Street
//   only. Partial.
// - Gautier: starts at the Dolphin Drive roundabout; 2026 closures name Dolphin Drive, Gautier Vancleave
//   Road and US 90 (and William Payn Adam Boulevard and Beasley Road, which the 2026 "extended route"
//   adds and the open data does not place). The loop order is from an undated listing that would not
//   load. Direction unknown. Partial.
//
// Barkloxi is left as it is: its only route is the 2023 one, and it has been at Point Cadet since 2024.
// Every new line is "unreviewed" until the developer looks at it.
// Research: the session's private notes. Run: node scripts/data-fixes/2026-11-24-routes-no-map.mjs
// Then: node scripts/trace-routes.mjs lizana krewe-of-kids moss-point-main jeep-a-gras gautier
//       node scripts/build-boxed-in.mjs && node scripts/build-sit-down.mjs && npm run check
import { readFileSync, writeFileSync } from "node:fs";

const defsFile = new URL("../../data/route-defs.json", import.meta.url);
const dataFile = new URL("../../data/parades.json", import.meta.url);
const defs = JSON.parse(readFileSync(defsFile, "utf8"));
const data = JSON.parse(readFileSync(dataFile, "utf8"));

const SOURCES = {
  "wlox-2023": { name: "WLOX 2023 parade schedule list", kind: "news", url: "https://www.wlox.com/2023/01/04/list-2023-mardi-gras-parade-schedule/" },
  "wlox-kids-2022": { name: "WLOX report on the 2022 Krewe of Kids parade", kind: "news", url: "https://www.wlox.com/2022/02/13/krewe-kids-hit-streets-bay-st-louis/" },
  "gcw-2024": { name: "Gulf Coast Weekend copy of the 2024 parade schedule", kind: "news", url: "https://www.gulfcoastweekend.com/2023/12/29/list-2024-mardi-gras-parades-events-schedule/" },
  "wxxv-jeep-2022": { name: "WXXV report on the first Jeep-A-Gras parade, 2022", kind: "news", url: "https://www.wxxv25.com/?p=593391" },
  "wxxv-jeep-2026": { name: "WXXV 2026 Jeep-A-Gras report", kind: "news", url: "https://www.wxxv25.com/?p=2953007" },
};
for (const [id, s] of Object.entries(SOURCES)) {
  if (data.sources[id] && JSON.stringify(data.sources[id]) !== JSON.stringify(s)) throw new Error(`source ${id} already exists and differs`);
  data.sources[id] = s;
}

const leg = (along, to) => ({ along, to });
const ROUTES = {
  lizana: {
    town: "Lizana", bbox: [30.47, -89.29, 30.56, -89.17], year: 2026, review: "unreviewed", directionKnown: true,
    start: { street: "Cable Bridge Road", cross: "Lizana School Road" },
    legs: [leg("Cable Bridge Road", "Northrup Cuevas Road"), leg("Northrup Cuevas Road", "Moran Road"), leg("Moran Road", "Cable Bridge Road"), leg("Cable Bridge Road", "Lizana School Road")],
    aliases: { "Northrup Cuevas Road": ["Cemetery Road"] },
    "read from": ["wlox-2026", "wlox-2023"],
    note: "Written routes, 2023 and 2026: from Lizana Elementary up Cable Bridge Road, right on Northrop Cuevas Road (spelled Northrup in the open data), right on Moran Road, left back onto Cable Bridge Road to the school. No published map. In the open data Northrup Cuevas meets Cable Bridge through a few metres of Cemetery Road.",
  },
  "krewe-of-kids": {
    town: "Bay St. Louis", bbox: [30.30, -89.36, 30.35, -89.31], year: 2022, review: "unreviewed", directionKnown: true,
    start: { street: "Dunbar Avenue", cross: "Leonard Avenue" },
    legs: [leg("Dunbar Avenue", "Boardman Avenue"), leg("Boardman Avenue", "B Street"), leg("B Street", "Leonard Avenue"), leg("Leonard Avenue", "Dunbar Avenue")],
    "read from": ["wlox-kids-2022"],
    note: "Written route, 2022: from Dunbar Village south on Dunbar Avenue, right on Boardman Avenue, B Street, left on Leonhard Avenue (Leonard in the open data), back north on Dunbar. The line starts where the loop closes; the walkers gather a little north on Dunbar.",
  },
  "moss-point-main": {
    town: "Moss Point", bbox: [30.37, -88.57, 30.44, -88.51], year: 2026, review: "unreviewed", directionKnown: true,
    start: { street: "Main Street", cross: "Jefferson Avenue" },
    legs: [leg("Main Street", "Mc Innis Avenue")],
    "read from": ["wlox-2026", "gcw-2024"],
    note: "Written routes: from Southgate Shopping Center (Main Street at Jefferson) north to McInnis past City Hall, then to the riverfront (2024); along Main Street to the Downtown Riverfront (2026). Traced to McInnis only: no source names where it ends at the riverfront.",
  },
  "jeep-a-gras": {
    town: "Long Beach", bbox: [30.33, -89.18, 30.37, -89.13], year: 2026, review: "unreviewed", directionKnown: true,
    start: { street: "Jeff Davis Avenue", cross: "East Railroad Street" },
    legs: [leg("Jeff Davis Avenue", "East 5th Street")],
    "read from": ["wxxv-jeep-2026", "wxxv-jeep-2022"],
    note: "Written routes, 2022 and 2026: from the Long Beach High School lot to Jeff Davis Avenue, ending at Fifth Street. No street between is named, so the line covers Jeff Davis Avenue only, from the railroad south to Fifth Street.",
  },
  gautier: {
    town: "Gautier", bbox: [30.35, -88.70, 30.42, -88.62], year: 2026, review: "unreviewed", directionKnown: false,
    start: { street: "Dolphin Drive", cross: "Gautier Vancleave Road" },
    legs: [leg("Gautier Vancleave Road", "US 90"), leg("US 90", "Dolphin Drive"), leg("Dolphin Drive", "Gautier Vancleave Road")],
    bridgeGapsMetres: 30,
    "read from": ["wxxv-gautier-2026", "gcw-2024"],
    note: "Starts at the Dolphin Drive roundabout. The 2026 closures name Dolphin Drive, Gautier-Vancleave Road and US 90, plus William Payn Adam Boulevard and Beasley Road for the new extended route, which this line does not include. The loop order comes from an undated listing; which way round is not known.",
  },
};
for (const [group, def] of Object.entries(ROUTES)) {
  defs.routes[group] = def;
  delete defs.pending?.[group];
}

const parade = (id) => {
  const p = data.parades.find((x) => x.id === id);
  if (!p) throw new Error(`no such parade: ${id}`);
  return p;
};
parade("lizana").route = { status: "text", group: "lizana", note: "" };
parade("jeep-a-gras").route = { status: "text", group: "jeep-a-gras", note: "" };

writeFileSync(defsFile, JSON.stringify(defs, null, 2) + "\n");
writeFileSync(dataFile, JSON.stringify(data, null, 2) + "\n");
console.log("route-defs and parades updated");
