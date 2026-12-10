// One-off, 12-10-26. Posted rules and closures for the towns that had none, from the official pages
// that publish any. Each page was read this day:
//   - Covington Police, 2025 route and safety pages for the Krewe of Olympia and for Carnival in
//     Covington on Mardi Gras day: no parking on the route from 36 hours before until 24 hours after,
//     towing, private property, the streets with no parking, no driving on the closed route, stay
//     behind the barricades.
//   - City of Orange Beach, Mardi Gras page (2027): the Mystics of Pleasure on Saturday, Feb. 6 at
//     6 pm, Moon Pies on Main on Monday, Feb. 8 (kid and pet parade at 4 pm, floats at 6 pm), the
//     city's parade on Tuesday, Feb. 9 at 2 pm; both routes; Perdido Beach Boulevard closing times.
//     The city's page makes those 2027 dates Confirmed.
//   - City of Gulf Shores, Mardi Gras Parade page (2026): staging closures from 7 am, Hwy 59 closed
//     from 9:35 am.
// Searched with nothing official found (no page, or only a schedule): Slidell, Mandeville, Pearl
// River, Madisonville, Abita Springs, Bush, Folsom, Lacombe, Chalmette, Fairhope, Daphne (2020
// calendar entries only), Foley, Fort Morgan, Dauphin Island, Saraland, Prichard. Jefferson Parish's
// public safety page refuses automated reads, so Marrero has none either.
// Run: node scripts/data-fixes/2026-12-10-town-rules.mjs, then node scripts/build-worker-data.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { editData } from "../../lib/data-edit.mjs";

const root = new URL("../../", import.meta.url);
const file = new URL("data/parades.json", root);
const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const data = JSON.parse(text);
const CHECKED = "2026-12-10";

const sources = {
  "orange-beach-city-2027": { name: "City of Orange Beach: Mardi Gras parades (2027)", kind: "city", url: "https://orangebeachal.gov/427/Mardi-Gras" },
};
for (const [id, s] of Object.entries(sources)) {
  if (data.sources[id]) throw new Error(`source ${id} already exists`);
  data.sources[id] = s;
}
for (const id of ["covington-pd-olympia-2025", "covington-pd-mardi-gras-day-2025", "gulf-shores-city-2026"]) {
  if (!data.sources[id]) throw new Error(`source ${id} missing; run on top of the town routes`);
}

const COV = ["krewe-of-olympia", "covington-lions-club", "krewe-of-bogue-fayala"];
const COV_SOURCES = ["covington-pd-olympia-2025", "covington-pd-mardi-gras-day-2025"];
const notices = [
  {
    id: "covington-tow-window-2025", kind: "tow", year: 2025, parades: COV,
    text: "No parking on the route from 36 hours before the parade until 24 hours after it; cars parked there can be towed. Cars on private property without the owner's permission can be towed too.",
    sources: COV_SOURCES, checked: CHECKED,
  },
  {
    id: "covington-rule-no-parking-streets-2025", kind: "rule", year: 2025, parades: COV,
    text: "No street parking on N. Columbia St (E. Boston St to W. 30th Ave), E. Boston St (Jefferson Ave to N. Florida St), and stretches of N. Madison, N. and S. Jackson, S. Harrison and N. and S. Taylor streets near the route.",
    sources: COV_SOURCES, checked: CHECKED,
  },
  {
    id: "covington-rule-barricades-2025", kind: "rule", year: 2025, parades: COV,
    text: "No driving on the route once it closes, and not after the parade until police say it is safe. Stay behind the barricades and do not run into the street for throws.",
    sources: COV_SOURCES, checked: CHECKED,
  },
  {
    id: "orange-beach-closure-mystics-2027", kind: "closure", year: 2027, parades: ["mystics-of-pleasure"], time: null,
    text: "Perdido Beach Boulevard (Hwy 182) closes through Orange Beach from as early as 4 pm until as late as 7:30 pm; police keep it open as long as they can. The Hwy 161 intersection closes as the parade nears.",
    sources: ["orange-beach-city-2027"], checked: CHECKED,
  },
  {
    id: "orange-beach-closure-city-parade-2027", kind: "closure", year: 2027, parades: ["orange-beach-mardi-gras"], time: null,
    text: "Perdido Beach Boulevard (Hwy 182) closes through Orange Beach from as early as 1 pm until as late as 4 pm; police keep it open as long as they can. The Hwy 161 intersection closes as the parade nears.",
    sources: ["orange-beach-city-2027"], checked: CHECKED,
  },
  {
    id: "gulf-shores-closure-2026", kind: "closure", year: 2026, parades: ["gulf-shores-mardi-gras"], time: "09:35",
    text: "Hwy 59 closes both ways at 9:35 am, from the south end of the W.C. Holmes Bridge (20th Avenue) to Beach Boulevard. Staging streets by Clubhouse Drive and West 1st and 2nd streets close from 7 am.",
    sources: ["gulf-shores-city-2026"], checked: CHECKED,
  },
];
const noticeIds = [];
for (const n of notices) {
  if (data.notices.some((x) => x.id === n.id)) throw new Error(`notice ${n.id} already exists`);
  data.notices.push(n);
  noticeIds.push(n.id);
}

const OB = ["orange-beach-city-2027", "gulf-shores-tourism-2027"];
const year2027 = {
  "mystics-of-pleasure": { date: "2027-02-06", time: "18:00", note: "The city gives Saturday, February 6; the tourism page's heading says Friday, February 5." },
  "moonpies-on-main": { date: "2027-02-08", time: "18:00", note: "The float parade is at 6 pm; a kid and pet parade goes first, at 4 pm." },
  "orange-beach-mardi-gras": { date: "2027-02-09", time: "14:00" },
};
const routeNotes = {
  "mystics-of-pleasure": "In 2027 west to east on Perdido Beach Boulevard, from near Phoenix West to Hwy 161 in front of Publix, per the City of Orange Beach. (In 2026 it ran east to west.)",
  "orange-beach-mardi-gras": "East on Perdido Beach Boulevard from the traffic signal at Wolf Bay Lodge, east of Phoenix West, to Hwy 161 just past Publix, per the City of Orange Beach. From the Romar Beach Access median it uses the eastbound lanes.",
};
const paradeIds = [];
for (const [id, y] of Object.entries(year2027)) {
  const p = data.parades.find((x) => x.id === id);
  if (!p) throw new Error(`no parade ${id}`);
  const old = p.years["2027"];
  if (!old || old.date !== y.date) throw new Error(`${id}: 2027 date is not ${y.date}`);
  p.years["2027"] = { date: y.date, time: y.time, status: "confirmed", sources: OB, checked: CHECKED, ...(y.note ? { note: y.note } : {}) };
  if (routeNotes[id]) p.route = { ...p.route, note: routeNotes[id] };
  paradeIds.push(id);
}
const mystics = data.parades.find((p) => p.id === "mystics-of-pleasure");
mystics.usualTime = "18:00";
mystics.years["2026"].note = "Bham Now gives 2 pm; the City of Orange Beach says the parade rolls at 6 pm each year.";

writeFileSync(file, editData(text, data, { newNoticeIds: noticeIds, wholeParadeIds: paradeIds, sourceIds: Object.keys(sources) }));
console.log(`${noticeIds.length} notices; ${paradeIds.length} Orange Beach parades confirmed for 2027`);
