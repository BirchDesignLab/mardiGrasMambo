// Mobile region additions read by hand on 2026-12-23:
//  1. The Senior Bowl Player Parade, missing from the list. The organizer's page gives the date, the hour and the streets.
//  2. The downtown Fairhope route in words, for the three krewes that use it. A local guide publishes the map for 2027
//     (the file itself was drawn in 2022). The streets lie partly off the Mobile map, so a drawn line waits for a recut.
// Idempotent. Usage: node scripts/data-fixes/2026-12-23-mobile-additions.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { addEvent, addSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { writtenRuns } from "../../lib/occurrences.mjs";
import { updateRules } from "../../lib/rules-file.mjs";
import { appendLedger, putRun } from "../../lib/runs-edit.mjs";

const READ = "2026-12-23", SEASON = "2027", REGION = "al-mobile", GUIDE = "fairhope-mardi-gras-guide-2027";
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const events = model.regions[REGION].events;
const at = new Date().toISOString();
const lines = [];
const put = (id, run) => {
  const i = events.findIndex((s) => s.id === id);
  const out = putRun(events[i], SEASON, 0, run, { at, by: "data-fix" });
  events[i] = out.series;
  lines.push(...out.lines);
};

const PUBLISHERS = {
  "senior-bowl": { name: "Senior Bowl", url: "https://www.seniorbowl.com" },
  "fairhope-mardi-gras-guide": { name: "Fairhope Mardi Gras guide", url: "https://fairhopealmardigras.com" },
};
const SOURCES = {
  "senior-bowl-2027": { name: "Senior Bowl, 2027 Friday night events", kind: "organiser", publisher: "senior-bowl", url: "https://www.seniorbowl.com/concert-reveal-2027/" },
  [GUIDE]: { name: "Fairhope Mardi Gras guide, 2027 schedule and route map", kind: "tourism", publisher: "fairhope-mardi-gras-guide", url: "https://fairhopealmardigras.com/" },
};
for (const [id, p] of Object.entries(PUBLISHERS)) if (!model.publishers[id]) { model.publishers[id] = p; appendIds(model, [{ kind: "publisher", id }], READ); }
for (const [id, s] of Object.entries(SOURCES)) if (!flat(model).sources[id]) { addSource(model, REGION, id, s); appendIds(model, [{ kind: "source", id }], READ); }

const BOWL = "senior-bowl-player-parade";
if (!events.some((s) => s.id === BOWL)) {
  if (!appendIds(model, [{ kind: "series", id: BOWL }], READ).length) throw new Error(`reserved id ${BOWL}`);
  addEvent(model, {
    id: BOWL, was: [], kind: "parade", shape: "route", calendar: "carnival", name: "Senior Bowl Player Parade", region: REGION, place: "Mobile", counties: ["Mobile"],
    organiser: null, tags: ["night"], slot: { type: "offset", days: -11 }, usualTime: "18:00",
    route: { status: "none", group: null, note: "Starts at the Renaissance Hotel on Royal Street and goes west on St. Francis Street past Bienville Square." }, follows: null, retired: null, seasons: {},
  });
  put(BOWL, { date: "2027-01-29", time: "18:00", evidence: "confirmed", sources: ["senior-bowl-2027"], checked: READ, note: "Rolls ahead of the Order of Inca parade." });
}

const NOTE = "A local guide's 2027 map has floats leave the Civic Center south on Section Street, then west on Fels Avenue and north on Church Street. They go east on Fairhope Avenue, north on Bancroft Street and west on Magnolia Avenue, then back south on Church, east on Fels and north on Section.";
for (const [id, date, time] of [["knights-of-ecor-rouge", "2027-01-30", "18:30"], ["maids-of-jubilee", "2027-02-05", "18:45"], ["order-of-mystic-magnolias", "2027-02-08", "18:45"]]) {
  const series = events.find((s) => s.id === id);
  const [run] = writtenRuns(series, SEASON);
  if (run.date !== date || run.time !== time) throw new Error(`${id}: the data says ${run.date} ${run.time}, the guide says ${date} ${time}`);
  if (!run.sources.includes(GUIDE)) put(id, { ...run, sources: [...run.sources, GUIDE], checked: READ });
  events.find((s) => s.id === id).seasons[SEASON].route = { status: "none", group: null, note: NOTE };
}

console.log(`${lines.length} ledger lines${dry ? " (dry run)" : ""}`);
if (!dry) {
  writeModel(root, model);
  if (lines.length) appendLedger(root, SEASON, lines);
  updateRules(root, flat(model));
}
