// New Orleans & Company's parade schedule repeats the computed dates (the season data run flags it
// as an echo: 46 of 46 on the usual slot), so its dates are not evidence (lib/echo.mjs). Runs that
// cite only that list were written as reported; this takes their 2027 run out, so the page shows
// the usual-slot date labeled expected until a page that is evidence names it. The date shown does
// not change. Idempotent: a second run finds nothing.
// Usage: node scripts/data-fixes/2026-12-18-echo-runs-to-expected.mjs [--dry-run]
import { fileURLToPath } from "node:url";
import { readModel, writeModel } from "../../lib/data-files.mjs";
import { appendLedger, ledgerLine } from "../../lib/runs-edit.mjs";
import { slotDate } from "../../lib/occurrences.mjs";

const ECHO = "neworleans-com-2027";
const SEASON = "2027";
const dry = process.argv.includes("--dry-run");
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const at = new Date().toISOString();
const lines = [];

for (const region of Object.values(model.regions)) {
  for (const series of region.events) {
    const runs = series.seasons?.[SEASON]?.runs ?? [];
    if (runs.length !== 1) continue;
    const [run] = runs;
    if (run.evidence !== "reported" || run.sources.length !== 1 || run.sources[0] !== ECHO) continue;
    if (run.state && run.state !== "scheduled") continue;
    const slot = slotDate(series, Number(SEASON));
    if (slot !== run.date) {
      console.log(`kept ${series.id}: ${run.date} is not the usual-slot date ${slot}`);
      continue;
    }
    lines.push(ledgerLine({ at, kind: "series", id: series.id, field: "run", from: run, to: null, sources: [ECHO], by: "data-fix" }));
    delete series.seasons[SEASON];
    console.log(`expected ${series.id} ${run.date}`);
  }
}

console.log(`${lines.length} runs`);
if (!dry && lines.length) {
  writeModel(root, model);
  appendLedger(root, SEASON, lines);
}
