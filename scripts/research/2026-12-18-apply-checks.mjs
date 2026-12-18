// The December 18 date check: applies a list of runs a person read against their cited pages and
// found on the same date, in one pass, through the same writer `scripts/add-run.mjs` uses (so each
// change is checked by the data checker and goes through the season ledger). Never changes a date.
// Input: a tab-separated file, one row each:
//   publisher <TAB> <id> <TAB> <name> <TAB> <home page>        a new organizer site
//   confirm   <TAB> <series> <TAB> <source id>                  a page already in the data names the run's date
//   confirm-new <TAB> <series> <TAB> <id|name|kind|publisher|url>   an organizer's own page not yet in the data
// Usage: node scripts/research/2026-12-18-apply-checks.mjs <file> [--season 2027] [--dry-run]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { addRun, addSource, newProblems, parseSourceSpec } from "../../lib/data-entry.mjs";
import { addSource as putSource, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { today, writtenRuns } from "../../lib/occurrences.mjs";
import { appendLedger } from "../../lib/runs-edit.mjs";
import { RULES_FILE, updateRules } from "../../lib/rules-file.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { season: { type: "string", default: "2027" }, "dry-run": { type: "boolean" } } });
const root = fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const after = structuredClone(model);
const checked = today(model.edition.timeZone);
const start = Date.now();
let tick = 0;
const lines = [];

for (const row of readFileSync(positionals[0], "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"))) {
  const [kind, a, b, c] = row.split("\t");
  if (kind === "publisher") {
    after.publishers[a] = { name: b, url: c };
    appendIds(after, [{ kind: "publisher", id: a }], checked);
    continue;
  }
  const series = flat(after).events.find((s) => s.id === a);
  if (!series) throw new Error(`unknown series ${a}`);
  const runs = writtenRuns(series, values.season);
  if (runs.length !== 1) throw new Error(`${a} has ${runs.length} runs in ${values.season}; do it by hand`);
  let source = b;
  if (kind === "confirm-new") {
    const spec = parseSourceSpec(b);
    const out = addSource(flat(after).sources, spec);
    if (out.added) {
      putSource(after, series.region, out.id, out.sources[out.id]);
      appendIds(after, [{ kind: "source", id: out.id }], checked);
    }
    source = out.id;
  } else if (kind !== "confirm") throw new Error(`unknown row kind ${kind}`);
  const out = addRun(after.regions[series.region].events, flat(after).sources, {
    series: a, date: runs[0].date, source, checked, at: new Date(start + tick++).toISOString(),
  });
  after.regions[series.region].events = out.events;
  lines.push(...out.lines);
  console.log(out.change);
}

const ledgerDir = join(root, "data", "ledger");
const seasonLedgers = existsSync(ledgerDir)
  ? Object.fromEntries(readdirSync(ledgerDir).filter((n) => n.endsWith(".jsonl")).map((n) => [n.slice(0, -".jsonl".length), readFileSync(join(ledgerDir, n), "utf8")]))
  : {};
const problems = newProblems(model, after, { seasonLedgers, lines: { [values.season]: lines } });
if (problems.length) {
  console.error(`Not written: the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);
  process.exit(1);
}
if (values["dry-run"]) {
  console.log(`dry run: ${lines.length} ledger lines, nothing written`);
  process.exit(0);
}
const written = writeModel(root, after);
if (lines.length) {
  appendLedger(root, values.season, lines);
  written.push(`data/ledger/${values.season}.jsonl`);
}
if (updateRules(root, flat(after))) written.push(RULES_FILE);
console.log(`Wrote ${written.join(", ")} (${lines.length} ledger lines). Then: npm run check.`);
