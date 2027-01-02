// Parades the data lacked, each opened on 2027-01-02 on a page that gives its 2027 date and calls it a parade
// (or, for two New Orleans walking clubs, lists it in a parade schedule). Also dates three Lafourche parades from
// the parish schedule.
// Looked at and left out, because they are not parades: Mardi Hop in Ocean Springs (a check-in walk between bars),
// the courir in Mermentau Cove and the Tee-Mamou runs (chicken runs), and the Welsh kids' run. Left out for want of
// a 2027 date: the Krewe des Chiens dog parade in Opelousas.
// Idempotent. Usage: node scripts/data-fixes/2027-01-02-missing-parades.mjs [--dry-run]
// Then, for the new town (Mamou): node scripts/build-drive-times.mjs --region=la-acadiana <the Louisiana state file>
import { fileURLToPath } from "node:url";
import { evidenceOf, newProblems } from "../../lib/data-entry.mjs";
import { addEvent, addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { slotDate, writtenRuns } from "../../lib/occurrences.mjs";
import { updateRules } from "../../lib/rules-file.mjs";
import { appendLedger, putRun } from "../../lib/runs-edit.mjs";
import { daysBetween } from "../../lib/calendars/dates.mjs";

const READ = "2027-01-02", SEASON = "2027", MARDI_GRAS = "2027-02-09";
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const before = structuredClone(model);
const at = new Date().toISOString();
const lines = [];

const PUBLISHERS = {
  "les-fous-du-carnaval": ["Les Fous du Carnaval", "https://www.lesfousducarnaval.com"],
  "the-advocate": ["The Times-Picayune | The Advocate", "https://www.theadvocate.com"],
  "krewe-du-pooch": ["Krewe du Pooch", "https://krewedupooch.org"],
  "lafayette-travel": ["Lafayette Travel", "https://www.lafayettetravel.com"],
};
// id: [region, name, kind, publisher, url]
const SOURCES = {
  "les-fous-2027": ["la-nola", "Les Fous du Carnaval", "organiser", "les-fous-du-carnaval", "https://www.lesfousducarnaval.com/"],
  "advocate-2027": ["la-nola", "The Advocate, 2027 New Orleans parades", "news", "the-advocate", "https://www.theadvocate.com/baton_rouge/entertainment_life/mardi-gras-2026-in-new-orleans-all-parade-dates-and-routes/article_aff8471d-63c2-50cc-81c9-f35f541f55c5.html"],
  "krewe-du-pooch-2027": ["la-nola", "Krewe du Pooch", "organiser", "krewe-du-pooch", "https://krewedupooch.org/"],
  "lafourche-gazette-2027": ["la-bayou", "Lafourche Gazette, 2027 parish schedule", "news", "lafourche-gazette", "https://www.lafourchegazette.com/announcements/2027-lafourche-parish-mardi-gras-schedule-released-celebrations-set-to-roll-across-the-bayou/article_85fd227f-a6bc-4ff8-ad79-f9edef0f2f67.html"],
  "sjb-council-minutes-2026-11-24": ["la-bayou", "St. John the Baptist Parish Council, minutes, Nov 24 2026", "city", "st-john-the-baptist-parish", "https://www.sjbparish.gov/files/content/public/v/145/government/st-john-parish-council/council-meeting-minutes/11-24-2026.pdf"],
  "lafayette-travel-mamou-2027": ["la-acadiana", "Lafayette Travel, Mamou Mardi Gras Parade", "tourism", "lafayette-travel", "https://www.lafayettetravel.com/event/mamou-mardi-gras-parade/46644/"],
  "pass-christian-waggus-2027": ["ms-coast", "City of Pass Christian, Krewe of Waggus", "city", "city-of-pass-christian", "https://pass-christian.com/event/krewe-of-waggus-2/"],
};

const NO_ROUTE = "No route published yet.";
// id, name, region, place, county, tags, date, time, sources, where (the route in words), note
const PARADES = [
  ["les-fous-du-carnaval", "Les Fous du Carnaval parade", "la-nola", "New Orleans", "Orleans", ["night", "walking"], "2027-01-15", "20:00", ["les-fous-2027"],
    "From Frenchmen and Decatur Streets along Frenchmen, Royal, St. Philip and Decatur to Jackson Square."],
  ["krewe-of-lafcadio", "Krewe of Lafcadio parade", "la-nola", "New Orleans", "Orleans", ["day", "walking"], "2027-02-06", "14:00", ["advocate-2027"],
    "Starts at Antoine's, 713 St. Louis Street, and ends nearby."],
  ["krewe-of-red-beans", "Krewe of Red Beans parade", "la-nola", "New Orleans", "Orleans", ["day", "walking"], "2027-02-08", "14:00", ["wwoz-2027", "advocate-2027"], "In the Bywater and Marigny."],
  ["half-fast-walking-club", "Half-Fast Walking Club parade", "la-nola", "New Orleans", "Orleans", ["day", "walking"], "2027-02-09", "07:00", ["wwoz-2027", "advocate-2027"],
    "Starts at Commander's Palace.", "The Advocate says 7:45 am."],
  ["societe-de-sainte-anne", "Societe de Sainte Anne parade", "la-nola", "New Orleans", "Orleans", ["day", "walking"], "2027-02-09", null, ["wwoz-2027", "advocate-2027"],
    "From the Bywater through the Marigny to the French Quarter.", "In the morning, at no set time."],
  ["krewe-du-pooch", "Krewe du Pooch parade", "la-nola", "Mandeville", "St. Tammany", ["day", "pets", "walking"], "2027-02-20", "12:00", ["krewe-du-pooch-2027"],
    "Starts at Girod and Jefferson Streets and ends at the Mandeville Trailhead."],
  ["krewe-of-ambrosia", "Krewe of Ambrosia parade", "la-bayou", "Thibodaux", "Lafourche", ["day"], "2027-01-31", "14:00", ["lafourche-gazette-2027"], NO_ROUTE],
  ["krewe-of-agape", "Krewe of Agape parade", "la-bayou", "LaPlace", "St. John the Baptist", ["day"], "2027-02-07", null, ["sjb-council-minutes-2026-11-24"],
    "Leaves the St. John Parish Civic Center on Airline Highway, then Main Street, West 5th Street and Hemlock Street. It crosses Airline onto Carrollwood, then takes Greenwood and Fairway to Belle Terre Boulevard.",
    "The parish permit gives the date and route, not a time."],
  ["mamou-mardi-gras-parade", "Mamou Mardi Gras Parade", "la-acadiana", "Mamou", "Evangeline", ["day"], "2027-01-09", "10:00", ["lafayette-travel-mamou-2027"],
    "Starts at Lyons Market on Poinciana Avenue, turns onto Cajun Drive and ends at the Chevron on 6th Street."],
  ["krewe-of-waggus", "Krewe of Waggus pet parade", "ms-coast", "Pass Christian", "Harrison", ["day", "pets", "walking"], "2027-01-16", "14:00", ["pass-christian-waggus-2027", "wxxv-2027"],
    "No route published. The city lists it at Second Street and Davis Avenue.", "WXXV lists 1 pm; the city says 2 pm."],
];
// Already in the data, with no 2027 date until now: [id, date, time, source]
const DATES = [
  ["krewe-of-cleophas", "2027-02-07", "12:30", "lafourche-gazette-2027"],
  ["krewe-of-neptune", "2027-02-09", "12:00", "lafourche-gazette-2027"],
  ["krewe-of-ghana", "2027-02-09", "13:00", "lafourche-gazette-2027"],
];

for (const [id, [name, url]] of Object.entries(PUBLISHERS)) {
  if (model.publishers[id]) continue;
  model.publishers[id] = { name, url };
  appendIds(model, [{ kind: "publisher", id }], READ);
}
for (const [id, [region, name, kind, publisher, url]] of Object.entries(SOURCES)) {
  if (flat(model).sources[id]) continue;
  addSource(model, region, id, { name, kind, url, publisher });
  appendIds(model, [{ kind: "source", id }], READ);
}

const known = flat(model).sources;
const put = (region, id, date, time, sources, note) => {
  const list = model.regions[region].events;
  const i = list.findIndex((s) => s.id === id);
  const [had] = writtenRuns(list[i], SEASON);
  if (had && had.date !== date) throw new Error(`${id}: the data already says ${had.date}, not ${date}`);
  if (had) return;
  if (slotDate(list[i], Number(SEASON)) !== date) throw new Error(`${id}: ${date} is not its usual day`);
  const evidence = sources.some((s) => evidenceOf(known[s].kind) === "confirmed") ? "confirmed" : "reported";
  const out = putRun(list[i], SEASON, 0, { date, time, evidence, sources, checked: READ, note }, { at, by: "data-fix" });
  list[i] = out.series;
  lines.push(...out.lines);
};

let added = 0;
for (const [id, name, region, place, county, tags, date, time, sources, where, note] of PARADES) {
  if (!model.regions[region].events.some((s) => s.id === id)) {
    if (!appendIds(model, [{ kind: "series", id }], READ).length) throw new Error(`reserved id ${id}`);
    addEvent(model, {
      id, was: [], kind: "parade", shape: "route", calendar: "carnival", name, region, place, counties: [county], organiser: null, tags,
      slot: { type: "offset", days: daysBetween(MARDI_GRAS, date) }, usualTime: time,
      route: { status: "none", group: null, note: where }, follows: null, retired: null, seasons: {},
    });
    added++;
  }
  put(region, id, date, time, sources, note);
}
for (const [id, date, time, source] of DATES) put("la-bayou", id, date, time, [source]);

const places = model.regions["la-acadiana"].region.places;
if (!places.includes("Mamou")) places.splice(places.findIndex((p) => p > "Mamou"), 0, "Mamou");

const problems = newProblems(before, model, { lines: { [SEASON]: lines } });
if (problems.length) {
  console.error(`Not written: the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`${added} parades added, ${lines.length} ledger lines${dry ? " (dry run)" : ""}`);
if (!dry) {
  writeModel(root, model);
  if (lines.length) appendLedger(root, SEASON, lines);
  updateRules(root, flat(model));
}
