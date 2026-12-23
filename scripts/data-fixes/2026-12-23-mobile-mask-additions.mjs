// Five Mobile area parades from the Mobile Mask 2027 schedule, read by hand on 2026-12-23. The Gulf Shores & Orange
// Beach tourism calendar also lists the Riff Raff parade; no other organizer, city or tourism page with a 2027 date
// was found, and FOX10's 2027 list leaves all five out, so each date is "reported". Mobile Mask writes the Rolling River's place as "DIP", Dauphin Island Parkway; the Gulf Shores
// tourism listing for an earlier year gives that stretch a Theodore address. It is not Dauphin Island itself.
// Elberta and Theodore are new towns: run scripts/build-drive-times.mjs afterwards.
// Idempotent. Usage: node scripts/data-fixes/2026-12-23-mobile-mask-additions.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { addEvent, addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { updateRules } from "../../lib/rules-file.mjs";
import { appendLedger, putRun } from "../../lib/runs-edit.mjs";

const READ = "2026-12-23", SEASON = "2027", REGION = "al-mobile", MASK = "mobile-mask-parade-schedule-routes-2027";
const PIRATES = "gulf-shores-tourism-pirates-cove-2027";
const NONE = "No route published yet.";
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const { events, region } = model.regions[REGION];
const at = new Date().toISOString();
const lines = [];

const NEW = [
  { id: "order-of-raskalz", name: "Order of Raskalz", place: "Elberta", county: "Baldwin", days: -17, date: "2027-01-23", time: "12:00", note: NONE },
  { id: "order-of-the-rolling-river", name: "Order of the Rolling River", place: "Theodore", county: "Mobile", days: -17, date: "2027-01-23", time: "14:00", note: "Listed on Dauphin Island Parkway, on the mainland south of Mobile. No 2027 route published yet." },
  { id: "owa-parade", name: "OWA Parade", place: "Foley", county: "Baldwin", days: -2, date: "2027-02-07", time: "14:00", note: NONE },
  { id: "royal-disorder-of-riff-raff", name: "Royal Disorder of Riff Raff", place: "Elberta", county: "Baldwin", days: -2, date: "2027-02-07", time: "15:00", note: "Listed at Pirates Cove. No route published yet.", also: [PIRATES] },
  { id: "societe-du-boeuf-gras", name: "Société du Boeuf Gras", place: "Mobile", county: "Mobile", days: 0, date: "2027-02-09", time: "09:00", note: "Listed as downtown Mobile. No route published yet." },
];
if (!flat(model).sources[PIRATES]) {
  addSource(model, REGION, PIRATES, { name: "Gulf Shores & Orange Beach Tourism, Pirates Cove parade 2027", kind: "tourism", url: "https://www.gulfshores.com/events-calendar/holiday/pirates-cove-mardi-gras-parade-ball-2027/", publisher: "gulf-shores-orange-beach-tourism" });
  appendIds(model, [{ kind: "source", id: PIRATES }], READ);
}
for (const n of NEW) {
  if (events.some((s) => s.id === n.id)) continue;
  if (!appendIds(model, [{ kind: "series", id: n.id }], READ).length) throw new Error(`reserved id ${n.id}`);
  if (!region.places.includes(n.place)) region.places = [...region.places, n.place].sort();
  addEvent(model, {
    id: n.id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: n.name, region: REGION, place: n.place, counties: [n.county],
    organiser: null, tags: ["day"], slot: { type: "offset", days: n.days }, usualTime: n.time,
    route: { status: "none", group: null, note: n.note }, follows: null, retired: null, seasons: {},
  });
  const i = events.findIndex((s) => s.id === n.id);
  const out = putRun(events[i], SEASON, 0, { date: n.date, time: n.time, evidence: "reported", sources: [MASK, ...(n.also ?? [])], checked: READ }, { at, by: "data-fix" });
  events[i] = out.series;
  lines.push(...out.lines);
}

console.log(`${lines.length} ledger lines${dry ? " (dry run)" : ""}`);
if (!dry && lines.length) {
  writeModel(root, model);
  appendLedger(root, SEASON, lines);
  updateRules(root, flat(model));
}
