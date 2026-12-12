// Turns the backend's cancelled, moved and postponed statuses into a change to the dated record: the
// run's state, date, movedFrom, checked and the source it cites (lib/status-pull.mjs). Prints each
// change; with --apply writes it through the run editor and the formatter, adds the season ledger lines and
// rebuilds the backend's rules. Rolled, delayed and ended are same-day and never written. It never
// commits: read the change, run the checker, then open a branch and a pull request.
//
// Usage: MAMBO_ADMIN_KEY=<key> node scripts/admin/pull-status.mjs [--since YYYY-MM-DD] [--apply]
//          [--kind organiser|city|transit|tourism|news --publisher <id>] [--api <address>] [--root <dir>] [--checked YYYY-MM-DD]
//   The key needs live:status. The backend address defaults to `live` in data/edition.json.
//   --kind and --publisher fill a new source's two fields that a status cannot give; a page already
//   in the sources is reused. --checked defaults to today in the edition's time zone.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { today } from "../../lib/occurrences.mjs";
import { appendLedger } from "../../lib/runs-edit.mjs";
import { planPull } from "../../lib/status-pull.mjs";
import { buildWorkerRules } from "../../lib/worker-data.mjs";

const usage = "usage: MAMBO_ADMIN_KEY=<key> node scripts/admin/pull-status.mjs [--since YYYY-MM-DD] [--apply] [--kind <kind> --publisher <id>] [--api <address>]";
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

let values;
try {
  ({ values } = parseArgs({
    options: {
      since: { type: "string" }, apply: { type: "boolean" }, kind: { type: "string" }, publisher: { type: "string" },
      api: { type: "string" }, root: { type: "string" }, checked: { type: "string" },
    },
  }));
} catch (e) {
  fail(`${e.message}\n${usage}`);
}

const key = process.env.MAMBO_ADMIN_KEY;
const root = values.root ?? fileURLToPath(new URL("../../", import.meta.url));
const model = readModel(root);
const api = (values.api ?? model.edition.live ?? "").replace(/\/+$/, "");
if (!key || !api) fail(`${key ? "No backend address: set `live` in data/edition.json or pass --api." : "Set MAMBO_ADMIN_KEY to a key that may post statuses."}\n${usage}`);

let query = "";
if (values.since !== undefined) {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(values.since) ? Date.parse(`${values.since}T00:00:00Z`) : NaN;
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== values.since) fail(`--since ${values.since} is not a date, YYYY-MM-DD`);
  query = `?since=${ms}`;
}
const res = await fetch(`${api}/v1/admin/status${query}`, { headers: { authorization: `Bearer ${key}` } });
if (!res.ok) fail(`GET /v1/admin/status: ${res.status} ${await res.text()}`);
const { statuses } = await res.json();

const checked = values.checked ?? today(model.edition.timeZone);
const ledgerDir = join(root, "data", "ledger");
const seasonLedgers = existsSync(ledgerDir)
  ? Object.fromEntries(readdirSync(ledgerDir).filter((n) => n.endsWith(".jsonl")).map((n) => [n.slice(0, -".jsonl".length), readFileSync(join(ledgerDir, n), "utf8")]))
  : {};
const plan = planPull(model, statuses, { checked, at: new Date().toISOString(), kind: values.kind, publisher: values.publisher, seasonLedgers });

if (plan.stops.length) {
  console.error(`Stopped, nothing written:\n${plan.stops.map((s) => `  ${s}`).join("\n")}`);
  if (plan.stops.some((s) => /needs a kind|needs a publisher|a kind \(|a publisher \(/.test(s))) {
    console.error("Give --kind <organiser|city|transit|tourism|news> and --publisher <id from data/publishers.json> for the new source, then run again.");
  }
  process.exit(1);
}
if (plan.problems.length) fail(`Not written: the data checker refuses the result:\n${plan.problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}`);

for (const c of plan.changes) console.log(c.text);
if (plan.skipped.length) console.log(`${plan.skipped.length} same-day status(es) left alone (rolled, delayed, ended).`);
if (plan.changes.length === 0) {
  console.log("No cancelled, moved or postponed status to write.");
  process.exit(0);
}
if (!values.apply) {
  console.log("Not written. Add --apply to write these.");
  process.exit(0);
}

const written = writeModel(root, plan.after);
for (const [season, lines] of Object.entries(plan.lines)) {
  appendLedger(root, season, lines);
  if (lines.length) written.push(`data/ledger/${season}.jsonl`);
}
// The backend bundles the written runs, so its slice is rebuilt with them.
const routesDir = join(root, "data", "routes");
const routeFiles = existsSync(routesDir)
  ? Object.fromEntries(readdirSync(routesDir).filter((n) => n.endsWith(".geojson")).map((n) => [n.slice(0, -".geojson".length), JSON.parse(readFileSync(join(routesDir, n), "utf8"))]))
  : {};
const rulesPath = join(root, "worker", "src", "rules.json");
const rulesText = `${JSON.stringify(buildWorkerRules(flat(plan.after), routeFiles), null, 2)}\n`;
if (!existsSync(rulesPath) || readFileSync(rulesPath, "utf8").replaceAll("\r\n", "\n") !== rulesText) {
  mkdirSync(dirname(rulesPath), { recursive: true });
  writeFileSync(rulesPath, rulesText);
  written.push("worker/src/rules.json");
}
console.log(written.length ? `Wrote ${written.join(", ")}.` : "Nothing changed: the data already says this.");
console.log("Nothing is committed. Next: npm run check, then open a branch and a pull request with these changes.");
