// Season data reread by hand on 2027-01-02: runs the season run could not match on their pages (a page
// that names several parades' dates, or a list that only repeats the usual days).
// Each page below was opened that day and still gives the same date and time: only `checked` moves.
// A run whose date or time differs from the one written here stops the script, so a date is never
// called checked without having been read. Idempotent.
// Usage: node scripts/data-fixes/2027-01-02-first-weeks-recheck.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { readModel, writeModel } from "../../lib/data-files.mjs";
import { writtenRuns } from "../../lib/occurrences.mjs";
import { putRun } from "../../lib/runs-edit.mjs";

const READ = "2027-01-02";
const SEASON = "2027";
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);

// [date, time, id], under the source that was read.
const REREAD = [
  // St. Landry Parish tourism calendar
  ["2027-01-16", "13:00", "lebeau-mardi-gras"],
  // City of Gretna, events: "details to be announced at a later date", so still no time
  ["2027-01-16", null, "krewe-of-kuties"],
  // City of Donaldsonville's front page
  ["2027-01-17", "14:00", "krewe-of-dville"],
  // City of Loxley event page
  ["2027-01-23", "18:30", "azalea-dles-femmes"],
  // FOX10 2027 schedule
  ["2027-01-23", "10:00", "salty-paws-pet-parade"],
  // WTVY
  ["2027-01-23", "10:00", "la-petite-parade-headland"],
  // The krewe's own front page
  ["2027-01-23", "19:00", "krewedelusion"],
  // Driftwood Park Civic Association calendar
  ["2027-01-23", null, "krewe-of-driftwood"],
];

let moved = 0;
for (const [date, time, id] of REREAD) {
  const region = Object.values(model.regions).find((r) => r.events.some((s) => s.id === id));
  if (!region) throw new Error(`unknown series ${id}`);
  const i = region.events.findIndex((s) => s.id === id);
  const runs = writtenRuns(region.events[i], SEASON);
  const [run] = runs;
  if (runs.length !== 1 || run.date !== date || run.time !== time) {
    throw new Error(`${id}: the data says ${runs.map((r) => `${r.date} ${r.time}`).join(", ")}, the page said ${date} ${time}`);
  }
  if (run.checked >= READ) continue;
  const out = putRun(region.events[i], SEASON, 0, { ...run, checked: READ }, { at: new Date().toISOString(), by: "data-fix" });
  if (out.lines.length) throw new Error(`${id}: more than the checked date would change`);
  region.events[i] = out.series;
  moved++;
}
console.log(`${moved} runs reread${dry ? " (dry run)" : ""}`);
if (!dry) writeModel(root, model);
