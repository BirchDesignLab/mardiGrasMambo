// One-off, 12-10-26 (issue 117). The Mardi Gras parades in Baldwin County and in Mobile County
// outside the City of Mobile, read on 12-10-26. No 2027 schedule for these towns was found on a
// town, county or organiser page, so most parades get their 2026 date and a slot worked out from
// it; the page shows 2027 as Expected, with 2026's date and sources.
//
// Sources, best first:
//   - Mobile County's Mardi Gras page, headed "2026 parades in Mobile County": Dauphin Island's
//     Krewe de la Dauphine, Saraland's Krewe of Sparta, Prichard's two parades. Confirmed.
//   - The City of Gulf Shores' parade page: 2026, Fat Tuesday at 10 am, and its route. Confirmed.
//   - Gulf Shores & Orange Beach Tourism's Mardi Gras page: 2027 dates for the Orange Beach
//     parades and LuLu's boat parade (tourism, so reported).
//   - Bham Now's "Mardi Gras 2026 in Alabama" list (news, updated 01-09-26): every other date.
// Not added: Elberta's Order of Raskalz (its pages did not load), Loxley's and OWA's (no 2026 date
// found), Fairhope's own schedule site (refuses automated reads). Routes are in words only, in the
// parade's note, where a source gives one; none is traced.
// Run: node scripts/data-fixes/2026-12-10-baldwin-county-towns.mjs
// Then: node scripts/build-drive-times.mjs, node scripts/build-worker-data.mjs, npm run check
import { readFileSync, writeFileSync } from "node:fs";
import { editData } from "../../lib/data-edit.mjs";
import { fatTuesday } from "../../lib/carnival.mjs";
import { daysBetween } from "../../lib/season.mjs";

const file = new URL("../../data/parades.json", import.meta.url);
const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const data = JSON.parse(text);
const CHECKED = "2026-12-10";

const sources = {
  "mobile-county-2026": { name: "Mobile County: Mardi Gras", kind: "city", url: "https://www.mobilecountyal.gov/mardi-gras/" },
  "gulf-shores-city-2026": { name: "City of Gulf Shores: Mardi Gras Parade", kind: "city", url: "https://gulfshoresal.gov/1427/Mardi-Gras-Parade" },
  "gulf-shores-tourism-2027": { name: "Gulf Shores & Orange Beach Tourism: Mardi Gras", kind: "tourism", url: "https://www.gulfshores.com/attraction/mardi-gras/" },
  "bhamnow-2026": { name: "Bham Now: Mardi Gras 2026 in Alabama", kind: "news", url: "https://bhamnow.com/2026/01/09/alabama-mardi-gras-2026-parade-schedules-routes/" },
};

const FAIRHOPE = "In downtown Fairhope, per Bham Now's 2026 list. No route map found.";
const DAPHNE = "Along Main Street from Whispering Pines Road to College Avenue, per Bham Now's 2026 list.";
const ISLAND = "Along Bienville Boulevard, per Bham Now's 2026 list.";

// [id, name, city, county, organiser, 2026 date, 2026 time, 2026 sources, route note, extra]
const rows = [
  ["krewe-de-la-dauphine", "Krewe de la Dauphine parade", "Dauphin Island", "Mobile", "Krewe de la Dauphine", "2026-01-17", "13:00", ["mobile-county-2026", "bhamnow-2026"], ISLAND],
  ["dauphin-island-peoples-parade", "Dauphin Island People's Parade", "Dauphin Island", "Mobile", null, "2026-01-24", "13:00", ["bhamnow-2026"], ISLAND],
  ["massacre-island-secret-society", "Massacre Island Secret Society parade", "Dauphin Island", "Mobile", "Massacre Island Secret Society", "2026-02-01", "18:30", ["bhamnow-2026"], ISLAND],
  ["krewe-of-sparta-saraland", "Krewe of Sparta parade", "Saraland", "Mobile", "Krewe of Sparta", "2026-02-07", "12:00", ["mobile-county-2026"], "Along U.S. Highway 43 from Bayou Avenue to Jacintoport Avenue, per Mobile County's 2026 page."],
  ["krewe-of-goats", "Krewe of Goats parade", "Prichard", "Mobile", "Krewe of Goats", "2026-02-14", "12:00", ["mobile-county-2026"], "No route published."],
  ["prichard-carnival-association", "Prichard Carnival Association parade", "Prichard", "Mobile", "Prichard Carnival Association", "2026-02-14", null, ["mobile-county-2026"], "No route published.", { follows: "krewe-of-goats", tags: ["day"] }],
  ["mystic-mutts-of-revelry", "Mystic Mutts of Revelry parade", "Fairhope", "Baldwin", "Mystic Mutts of Revelry", "2026-02-07", "15:00", ["bhamnow-2026"], FAIRHOPE],
  ["knights-of-ecor-rouge", "Knights of Ecor Rouge parade", "Fairhope", "Baldwin", "Knights of Ecor Rouge", "2026-02-07", "18:45", ["bhamnow-2026"], FAIRHOPE],
  ["maids-of-jubilee", "Maids of Jubilee parade", "Fairhope", "Baldwin", "Maids of Jubilee", "2026-02-13", "18:45", ["bhamnow-2026"], FAIRHOPE],
  ["krewe-of-mullet-mates", "Krewe of Mullet Mates parade", "Fairhope", "Baldwin", "Krewe of Mullet Mates", "2026-02-14", "14:00", ["bhamnow-2026"], "Listed under Fairhope by Bham Now's 2026 list; other lists place it at Mullet Point, south of Fairhope. No route map found."],
  ["order-of-mystic-magnolias", "Order of Mystic Magnolias parade", "Fairhope", "Baldwin", "Order of Mystic Magnolias", "2026-02-16", "18:45", ["bhamnow-2026"], FAIRHOPE],
  ["apollos-mystic-ladies", "Apollo's Mystic Ladies parade", "Daphne", "Baldwin", "Apollo's Mystic Ladies", "2026-02-06", "18:45", ["bhamnow-2026"], DAPHNE],
  ["shadow-barons", "Shadow Barons parade", "Daphne", "Baldwin", "Shadow Barons", "2026-02-14", "18:45", ["bhamnow-2026"], DAPHNE],
  ["loyal-order-of-the-firetruck", "Loyal Order of the Firetruck parade", "Daphne", "Baldwin", "Loyal Order of the Firetruck", "2026-02-15", "14:29", ["bhamnow-2026"], DAPHNE],
  ["mystics-of-pleasure", "Mystics of Pleasure parade", "Orange Beach", "Baldwin", "Mystics of Pleasure", "2026-02-14", "14:00", ["bhamnow-2026"], "From Highway 161 and Perdido Beach Boulevard, in front of Publix, to the traffic light east of Phoenix West, per the tourism page.",
    { tags: ["night"], note2026: "Bham Now gives 2 pm; the tourism page calls it a night parade at 6 pm.", y2027: { date: "2027-02-06", time: "18:00", sources: ["gulf-shores-tourism-2027"], note: "The tourism page's heading says Friday, February 5; its text says February 6, with the Marshals at 5:30 pm." } }],
  ["moonpies-on-main", "MoonPies on Main parade", "Orange Beach", "Baldwin", "The Wharf", "2026-02-16", "18:00", ["bhamnow-2026"], "Along Main Street at The Wharf. A walking kids' and pets' parade goes first, at 4 pm, per the tourism page.",
    { y2027: { date: "2027-02-08", time: "18:00", sources: ["gulf-shores-tourism-2027"] } }],
  ["orange-beach-mardi-gras", "Orange Beach Mardi Gras parade", "Orange Beach", "Baldwin", "City of Orange Beach", "2026-02-17", "14:00", ["bhamnow-2026"], "About two miles along Perdido Beach Boulevard (Highway 182), starting in front of Publix, per the tourism page.",
    { y2027: { date: "2027-02-09", time: "14:00", sources: ["gulf-shores-tourism-2027"] } }],
  ["gulf-shores-mardi-gras", "Gulf Shores Mardi Gras parade", "Gulf Shores", "Baldwin", "City of Gulf Shores", "2026-02-17", "10:00", ["gulf-shores-city-2026", "bhamnow-2026"], "In 2026, from Clubhouse Drive south on Highway 59 to Highway 182 (Beach Boulevard), per the City of Gulf Shores."],
  ["lulus-boat-parade", "LuLu's Fat Tuesday boat parade", "Gulf Shores", "Baldwin", "LuLu's", null, null, null, "A boat parade on the water at LuLu's. No route published.",
    { tags: ["day"], y2027: { date: "2027-02-09", time: "16:00", sources: ["gulf-shores-tourism-2027"] } }],
  ["foley-mardi-gras", "Foley Mardi Gras parade", "Foley", "Baldwin", null, "2026-02-14", "11:00", ["bhamnow-2026"], "Starts at Alston Street and W. Roosevelt Avenue, per Bham Now's 2026 list."],
  ["fort-morgan-parading-society", "Fort Morgan Parading Society parade", "Fort Morgan", "Baldwin", "Fort Morgan Parading Society", "2026-02-15", "13:00", ["bhamnow-2026"], "Along Fort Morgan Road from Triple Tail Lane to Bernard Court East, per Bham Now's 2026 list."],
];

const PRIMARY = new Set(["organiser", "city", "transit"]);
const status = (ids) => (ids.some((s) => PRIMARY.has(sources[s]?.kind ?? data.sources[s]?.kind)) ? "confirmed" : "reported");
const offsetOf = (date) => daysBetween(fatTuesday(Number(date.slice(0, 4))), date);

const added = [];
for (const [id, name, city, county, organiser, date, time, srcs, routeNote, extra = {}] of rows) {
  if (data.parades.some((p) => p.id === id)) throw new Error(`parade ${id} already exists`);
  const anchor = date ?? extra.y2027.date;
  const usualTime = time ?? extra.y2027?.time ?? null;
  const years = {};
  if (date) years["2026"] = { date, time, status: status(srcs), sources: srcs, checked: CHECKED, ...(extra.note2026 ? { note: extra.note2026 } : {}) };
  if (extra.y2027) years["2027"] = { date: extra.y2027.date, time: extra.y2027.time, status: status(extra.y2027.sources), sources: extra.y2027.sources, checked: CHECKED, ...(extra.y2027.note ? { note: extra.y2027.note } : {}) };
  data.parades.push({
    id, name, region: "al-mobile", city, counties: [county], organiser,
    tags: extra.tags ?? [usualTime && usualTime >= "17:00" ? "night" : "day"],
    slot: { type: "offset", days: offsetOf(anchor) },
    usualTime,
    follows: extra.follows ?? null,
    route: { status: "none", group: null, note: routeNote },
    years,
  });
  added.push(id);
}
for (const [id, s] of Object.entries(sources)) {
  if (data.sources[id]) throw new Error(`source ${id} already exists`);
  data.sources[id] = s;
}

writeFileSync(file, editData(text, data, { sourceIds: Object.keys(sources), newParadeIds: added, paradeIds: added }));
console.log(`added ${added.length} parades and ${Object.keys(sources).length} sources`);
