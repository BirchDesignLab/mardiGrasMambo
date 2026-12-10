// One-off, 12-10-26 (issue 116). St. Tammany and St. Bernard parades: their 2026 dates, slots
// that fit them, routes in words, five parades the list lacked, and Covington's posted rules.
//
// Read 12-10-26:
//   - Visit The Northshore's "2026 Mardi Gras Parade Schedule" (the parish tourism board,
//     12-14-25): every St. Tammany date and time. Tourism, so the 2026 dates are reported.
//   - St. Bernard Sheriff's Office, its 2026 Nemesis post: date, time and route. Confirmed.
//   - MardiGrasNewOrleans.com's page for each parade: the route in words, given in the note with
//     its source. Its dates are laid out from each parade's usual day (a projection, not a
//     published date), so none is used.
//   - Covington Police's "Mardi Gras Safety Tips" (undated; its image is filed under 01-2024).
// No 2027 date is published by any town, parish or krewe yet, so 2027 stays Expected, worked out
// from the slot. The seeded slots came from the projection; where 2026's real date does not fit,
// the slot is set from 2026's date, and the usual time from 2026's time.
// Not added: Krewe du Pooch (the schedule names no town).
// Run: node scripts/data-fixes/2026-12-10-northshore-st-bernard.mjs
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
  "northshore-2026": { name: "Visit The Northshore: 2026 Mardi Gras parade schedule", kind: "tourism", url: "https://www.visitthenorthshore.com/articles/post/visit-the-northshore-announces-2026-mardi-gras-parade-schedule/" },
  "sbso-2026": { name: "St. Bernard Parish Sheriff's Office: Nemesis parade", kind: "city", url: "https://sbso.org/sbso-to-provide-deputies-along-parade-route-live-social-media-updates-the-st-bernard-sheriffs/" },
  "covington-pd-2024": { name: "Covington Police: Mardi Gras safety tips", kind: "city", url: "https://www.covla.com/?p=13081" },
};

const MG = "per MardiGrasNewOrleans.com";
const SLIDELL = `From Spartan Drive and Highway 11, north on Highway 11 to Gause Boulevard (Highway 190), then east to just past Kensington Boulevard, ${MG}.`;
const COVINGTON = (end) => `From N. Jefferson Ave and N. Columbia St: south on Columbia to E. Boston St, west, then S. Jefferson Ave, E. 15th Ave, S. Taylor St to W. 23rd Ave, and back to N. Jefferson Ave, ending ${end}, ${MG}.`;
const NTH_SAT_2 = { type: "nth-weekday", month: 1, n: 2, weekday: "sat" }; // the Saturday after Twelfth Night

// id: [2026 date, 2026 time, name (null keeps it), route note, extra]
const existing = {
  "mande-kings-day": ["2026-01-10", "15:00", "Mande Milkshakers King's Day parade", "No route published yet.", { slot: NTH_SAT_2 }],
  "fools-of-misrule": ["2026-01-10", "18:00", "St. John Fools of Misrule Twelfth Night march", "A walking march in Covington. No route published yet.", { slot: NTH_SAT_2, tags: ["night", "walking"] }],
  "krewe-of-titans": ["2026-01-30", "18:30", "Mystic Krewe of Titans parade", SLIDELL],
  "krewe-of-bilge": ["2026-01-31", "12:00", "Krewe of Bilge boat parade", `A boat parade through the Eden Isles canals: from Phil's Marina Cafe through the marina basin, the Clipper and Firehouse canals and the Lakeview Drive canal toward Highway 11, ${MG}.`],
  "krewe-of-poseidon": ["2026-01-31", "18:00", null, `From Berkley Street and Spartan Drive, northwest on Spartan Drive to Highway 11, north to Gause Boulevard, then east to just past Kensington Boulevard, ${MG}.`],
  "pearl-river-lions": ["2026-02-01", "13:00", "Krewe of Pearl River Lions Club parade", `From Oak and Ash streets north, left on Church Street past Town Hall, right on Spur 41 to LA 3081, right to LA 41, and right to Taylor Street, where it ends, ${MG}.`],
  "krewe-of-antheia": ["2026-02-01", "13:00", null, SLIDELL],
  "krewe-of-eve": ["2026-02-06", "19:00", null, `From Ashbury Drive and Highway 190 west through town on 190 and Highway 22, then the West Causeway Approach, under N. Causeway Blvd, and back east on the East Causeway Approach to 190, ${MG}.`],
  "krewe-of-tchefuncte": ["2026-02-07", "12:00", "Krewe of Tchefuncte boat parade", `A boat parade on the Tchefuncte River: from Salty's Marina south past the Maritime Museum, looping back to dock north of the Madisonville Bridge, ${MG}.`],
  "krewe-of-push-mow": ["2026-02-07", "12:30", null, `From the Abita Springs Recreation District 11 park: north on Danny Park to Pine St, west on Level St, north on Hickory St, east on Main St and back south on Pine St, ${MG}, which says it may change.`],
  "krewe-of-olympia": ["2026-02-07", "18:00", "Mystic Krewe of Olympia parade", COVINGTON("on Boston St and Columbia St across from the Justice Center")],
  "krewe-of-mona-lisa-and-moonpie": ["2026-02-07", "19:00", null, "No route published yet."],
  "krewe-of-dionysus": ["2026-02-08", "13:00", null, SLIDELL],
  "krewe-of-selene": ["2026-02-13", "18:30", null, `From Spartan Drive and Highway 11, north on Highway 11 to Gause Boulevard (Highway 190), then east to Corporate Square Drive, ${MG}.`],
  "krewe-of-bush": ["2026-02-14", "09:00", null, `From the St. Tammany Recreation Center south on Watt-Thomas Road, left on Cowart Road to Highway 41, left on 41 and left on Watt-Thomas Road back to the center, ${MG}.`],
  "krewe-of-bogue-fayala": ["2026-02-17", "10:00", "Krewe of Bogue Falaya parade", COVINGTON("at N. Jefferson Ave and W. 27th Ave")],
  "covington-lions-club": ["2026-02-17", "11:00", "Krewe of Covington Lions Club parade", COVINGTON("at N. Jefferson Ave and W. 25th Ave"), { note2026: "Listed together with the Mystic Krewe of Covington." }],
  "krewe-of-folsom": ["2026-02-17", "14:00", null, `From Magnolia Park (Olive and Garfield streets) north on Olive, right on Cleveland, right on Orange Street (Highway 25) and right on Jackson Street back to the park, ${MG}.`],
  "knights-of-nemesis": ["2026-02-07", "13:00", null, "From the Sigur Civic Center on W. Judge Perez Drive west to a U-turn at Dr. Meraux, east to a U-turn at Campagna Drive, and back to the Civic Center, per the St. Bernard Sheriff's Office.", { sources: ["sbso-2026"] }],
};

// New parades: [id, name, city, date, time, tags, route note]
const added = [
  ["st-tammany-kids-krewe", "Children's Museum of St. Tammany Kids Krewe parade", "Mandeville", "2026-02-16", "11:00", ["day", "kids"], "No route published yet."],
  ["bogue-falaya-second-line", "Krewe of Bogue Falaya Lundi Gras second line", "Covington", "2026-02-16", "16:00", ["day", "walking"], "No route published yet."],
  ["mardi-gras-in-olde-towne", "Mardi Gras in Olde Towne parade", "Slidell", "2026-02-17", "10:00", ["day"], "No route published yet."],
  ["krewe-of-chahta", "Krewe of Chahta parade", "Lacombe", "2026-02-17", "13:00", ["day"], "No route published yet."],
  ["mystic-krewe-of-mardi-paws", "Mystic Krewe of Mardi Paws parade", "Covington", "2026-02-22", "14:00", ["day", "pets"], "No route published yet."],
];

const PRIMARY = new Set(["organiser", "city", "transit"]);
const status = (ids) => (ids.some((s) => PRIMARY.has((sources[s] ?? data.sources[s])?.kind)) ? "confirmed" : "reported");
const offsetOf = (date) => ({ type: "offset", days: daysBetween(fatTuesday(Number(date.slice(0, 4))), date) });
const fits = (slot, date) => slot.type === "offset" && daysBetween(fatTuesday(Number(date.slice(0, 4))), date) === slot.days;

const changed = [];
for (const [id, [date, time, name, note, extra = {}]] of Object.entries(existing)) {
  const p = data.parades.find((x) => x.id === id);
  if (!p) throw new Error(`no parade ${id}`);
  if (Object.keys(p.years).length) throw new Error(`${id} already has dates`);
  const srcs = extra.sources ?? ["northshore-2026"];
  if (name) p.name = name;
  if (extra.slot) p.slot = extra.slot;
  else if (!fits(p.slot, date)) p.slot = offsetOf(date);
  if (extra.tags) p.tags = extra.tags;
  p.usualTime = time;
  p.route = { status: "none", group: null, note };
  p.years = { 2026: { date, time, status: status(srcs), sources: srcs, checked: CHECKED, ...(extra.note2026 ? { note: extra.note2026 } : {}) } };
  changed.push(id);
}
const newIds = [];
for (const [id, name, city, date, time, tags, note] of added) {
  if (data.parades.some((p) => p.id === id)) throw new Error(`parade ${id} already exists`);
  data.parades.push({
    id, name, region: "la-nola", city, counties: ["St. Tammany"], organiser: null, tags,
    slot: offsetOf(date), usualTime: time, follows: null,
    route: { status: "none", group: null, note },
    years: { 2026: { date, time, status: "reported", sources: ["northshore-2026"], checked: CHECKED } },
  });
  newIds.push(id);
}

const COV = { cities: ["Covington"] };
const notices = [
  { id: "covington-rule-glass-2024", kind: "rule", year: 2024, ...COV, text: "No drinking from open glass containers on or near the parade route or in the street.", sources: ["covington-pd-2024"] },
  { id: "covington-rule-ladders-2024", kind: "rule", year: 2024, ...COV, text: "Set ladders back from the curb at least as far as they are tall, and never chain them to poles or to each other. No ladders, chairs or coolers in intersections, on medians or in the street.", sources: ["covington-pd-2024"] },
  { id: "covington-tow-2024", kind: "tow", year: 2024, ...COV, text: "Do not park on the route, in a fire lane, or across a driveway, crosswalk or hydrant. Illegally parked cars can be ticketed and towed.", sources: ["covington-pd-2024"] },
];
for (const n of notices) {
  if (data.notices.some((x) => x.id === n.id)) throw new Error(`notice ${n.id} already exists`);
  data.notices.push({ ...n, checked: CHECKED });
}
for (const [id, s] of Object.entries(sources)) {
  if (data.sources[id]) throw new Error(`source ${id} already exists`);
  data.sources[id] = s;
}

writeFileSync(file, editData(text, data, { wholeParadeIds: changed, newParadeIds: newIds, paradeIds: newIds, sourceIds: Object.keys(sources), newNoticeIds: notices.map((n) => n.id) }));
console.log(`updated ${changed.length} parades, added ${newIds.length} parades, ${notices.length} notices and ${Object.keys(sources).length} sources`);
