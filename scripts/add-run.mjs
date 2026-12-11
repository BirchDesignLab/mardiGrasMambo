// The date pass by hand: lists what a region's season still lacks, or adds one run read from a page
// (lib/data-entry.mjs). Writes the region files through the formatter and the season ledger line,
// only when the data checker finds nothing new in the result.
// Usage:
//   node scripts/add-run.mjs --todo <region> [--season 2027]
//   node scripts/add-run.mjs --series <id> --date YYYY-MM-DD [--time HH:MM] --source <id>
//     [--new-source "<id>|<name>|<kind>|<publisher>|<url>"] [--checked YYYY-MM-DD] [--note "..."]
//     [--state moved --moved-from YYYY-MM-DD] [--slot-exception "<reason>"] [--dry-run] [--root <dir>]
// An organiser, city or transit source makes the run confirmed; tourism and news make it reported.
// --checked defaults to today in the edition's time zone; --root to this checkout.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { addRun, addSource, newProblems, parseSourceSpec, todo, todoLine } from "../lib/data-entry.mjs";
import { addSource as putSource, appendIds, flat, readModel, writeModel } from "../lib/data-files.mjs";
import { today } from "../lib/occurrences.mjs";
import { appendLedger } from "../lib/runs-edit.mjs";
import { buildWorkerRules } from "../lib/worker-data.mjs";

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

let values;
try {
  ({ values } = parseArgs({
    options: {
      todo: { type: "string" }, season: { type: "string" }, series: { type: "string" }, date: { type: "string" },
      time: { type: "string" }, source: { type: "string" }, "new-source": { type: "string" }, checked: { type: "string" },
      note: { type: "string" }, state: { type: "string" }, "moved-from": { type: "string" }, "slot-exception": { type: "string" },
      "dry-run": { type: "boolean" }, root: { type: "string" },
    },
  }));
} catch (e) {
  fail(`${e.message}\nSee the top of scripts/add-run.mjs for the usage.`);
}

const root = values.root ?? fileURLToPath(new URL("../", import.meta.url));
const model = readModel(root);
const day = today(model.edition.timeZone);

if (values.todo !== undefined) {
  const region = model.regions[values.todo];
  if (!region) fail(`unknown region ${values.todo}; known: ${Object.keys(model.regions).join(", ")}`);
  const items = todo(region.events, { region: values.todo, season: values.season, today: day, sources: flat(model).sources });
  for (const item of items) console.log(todoLine(item));
  const season = values.season ?? items[0]?.season ?? "the coming season";
  console.log(`${items.length} open in ${values.todo}, season ${season}`);
  process.exit(0);
}

if (!values.series) fail("give --series, or --todo <region>");
const series = flat(model).events.find((s) => s.id === values.series);
if (!series) fail(`unknown series ${values.series}`);
const after = structuredClone(model);
const checked = values.checked ?? day;
let source = values.source;
try {
  if (values["new-source"] !== undefined) {
    const spec = parseSourceSpec(values["new-source"]);
    if (source !== undefined && source !== spec.id) fail(`--source ${source} and --new-source ${spec.id} name two sources; give one`);
    const out = addSource(flat(after).sources, spec);
    if (out.added) {
      putSource(after, series.region, out.id, out.sources[out.id]);
      appendIds(after, [{ kind: "source", id: out.id }], checked);
    } else console.log(`${spec.url} is already source ${out.id}; using it`);
    source = out.id;
  }
  if (source === undefined) fail("give --source <id> or --new-source");
  const out = addRun(after.regions[series.region].events, flat(after).sources, {
    series: values.series, date: values.date, time: values.time, source, checked, note: values.note,
    state: values.state, movedFrom: values["moved-from"], slotException: values["slot-exception"],
    at: new Date().toISOString(),
  });
  after.regions[series.region].events = out.events;
  const ledgerDir = join(root, "data", "ledger");
  const seasonLedgers = existsSync(ledgerDir)
    ? Object.fromEntries(readdirSync(ledgerDir).filter((n) => n.endsWith(".jsonl")).map((n) => [n.slice(0, -".jsonl".length), readFileSync(join(ledgerDir, n), "utf8")]))
    : {};
  const problems = newProblems(model, after, { seasonLedgers, lines: { [out.season]: out.lines } });
  if (problems.length) {
    const offSlot = problems.some((p) => /does not match slot|needs a slotException/.test(p.problem));
    fail(`Not written: the data checker refuses the result:\n${problems.map((p) => `  ${p.where}: ${p.problem}`).join("\n")}` +
      (offSlot ? '\nA date off the slot, or a second run in a season, needs --slot-exception "<reason>".' : ""));
  }
  if (values["dry-run"]) {
    console.log(`${out.change} (dry run: nothing written)`);
    process.exit(0);
  }
  const written = writeModel(root, after);
  if (out.lines.length) {
    appendLedger(root, out.season, out.lines);
    written.push(`data/ledger/${out.season}.jsonl`);
  }
  // The backend bundles the written runs, so its slice is rebuilt with them.
  const routesDir = join(root, "data", "routes");
  const routeFiles = existsSync(routesDir)
    ? Object.fromEntries(readdirSync(routesDir).filter((n) => n.endsWith(".geojson")).map((n) => [n.slice(0, -".geojson".length), JSON.parse(readFileSync(join(routesDir, n), "utf8"))]))
    : {};
  const rulesPath = join(root, "worker", "src", "rules.json");
  const rulesText = `${JSON.stringify(buildWorkerRules(flat(after), routeFiles), null, 2)}\n`;
  if (!existsSync(rulesPath) || readFileSync(rulesPath, "utf8").replaceAll("\r\n", "\n") !== rulesText) {
    mkdirSync(dirname(rulesPath), { recursive: true });
    writeFileSync(rulesPath, rulesText);
    written.push("worker/src/rules.json");
  }
  console.log(out.change);
  console.log(`Wrote ${written.join(", ")}. Then: npm run check.`);
} catch (e) {
  fail(e.message);
}
