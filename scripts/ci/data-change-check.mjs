// CI: the tests must survive the weekly data bot. Copies the repo, changes the model files the way
// the bot does (through lib/data-files.mjs and lib/runs-edit.mjs: a Coast run confirmed by a new
// city source, a Coast run added on its slot date, every other 2027 checked date moved, the season
// ledger lines appended), then rebuilds the worker rules and runs the data check and the whole
// test suite on the copy.
//   node scripts/ci/data-change-check.mjs
import { spawnSync, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { addSource, appendIds, readModel, writeModel } from "../../lib/data-files.mjs";
import { slotDate, writtenRuns } from "../../lib/occurrences.mjs";
import { appendLedger, putRun, recheck } from "../../lib/runs-edit.mjs";
import { toLegacy } from "../migrations/2026-12-events-with-runs.lib.mjs";

const SEASON = "2027";
const CHECKED = "2026-12-17";
const COAST = "ms-coast";
const BY = "data-change-check";

// A changed copy of the model and the ledger lines the changes wrote; the input is left alone.
export function mutateLikeTheBot(input, at) {
  const model = structuredClone(input);
  const ctx = { at, by: BY };
  const lines = [];
  const one = (s) => {
    const r = writtenRuns(s, SEASON);
    return r.length === 1 ? r[0] : null;
  };
  const confirm = model.regions[COAST].events.find((s) => one(s)?.evidence === "reported" && !one(s).state);
  const add = model.regions[COAST].events.find((s) => writtenRuns(s, SEASON).length === 0 && !(s.retired && SEASON >= s.retired.since));

  for (const r of Object.values(model.regions)) {
    r.events = r.events.map((s) => {
      let next = s;
      writtenRuns(s, SEASON).forEach((_, i) => { next = recheck(next, SEASON, i, CHECKED, ctx).series; });
      return next;
    });
  }
  const swap = (id, change) => {
    const list = model.regions[COAST].events;
    const i = list.findIndex((s) => s.id === id);
    const { series, lines: written } = change(list[i]);
    list[i] = series;
    lines.push(...written);
  };
  if (confirm || add) {
    model.publishers["ci-fixture"] = { name: "Fixture publisher", url: "https://example.test" };
    appendIds(model, [{ kind: "publisher", id: "ci-fixture" }], CHECKED);
  }
  if (confirm) {
    addSource(model, COAST, "ci-fixture-city", { name: "Fixture city page", kind: "city", url: "https://example.test/city", publisher: "ci-fixture" });
    appendIds(model, [{ kind: "source", id: "ci-fixture-city" }], CHECKED);
    swap(confirm.id, (s) => putRun(s, SEASON, 0, { ...one(s), evidence: "confirmed", sources: ["ci-fixture-city"], checked: CHECKED }, ctx));
  }
  if (add) {
    addSource(model, COAST, "ci-fixture-news", { name: "Fixture news story", kind: "news", url: "https://example.test/news", publisher: "ci-fixture" });
    appendIds(model, [{ kind: "source", id: "ci-fixture-news" }], CHECKED);
    swap(add.id, (s) => putRun(s, SEASON, 0, { date: slotDate(s, SEASON), time: null, evidence: "reported", sources: ["ci-fixture-news"], checked: CHECKED }, ctx));
  }
  return { model, lines };
}

function run() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const copy = join(tmpdir(), `mambo-data-change-${process.pid}`);
  rmSync(copy, { recursive: true, force: true });
  // New files count too, so a fixture not yet committed still comes along.
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    .toString("utf8").split("\0").filter(Boolean);
  for (const f of files) {
    if (!existsSync(join(root, f))) continue;
    mkdirSync(dirname(join(copy, f)), { recursive: true });
    copyFileSync(join(root, f), join(copy, f));
  }
  const { model, lines } = mutateLikeTheBot(readModel(copy), new Date().toISOString());
  if (!model.regions[COAST].sources["ci-fixture-city"]) console.warn("warning: no reported Coast run to confirm; that change was not tested");
  if (!model.regions[COAST].sources["ci-fixture-news"]) console.warn("warning: no Coast series without a 2027 run; the added run was not tested");
  writeModel(copy, model);
  appendLedger(copy, SEASON, lines);
  // Scripts not yet moved to the model still read the legacy file while it exists; keep it in step.
  const legacy = join(copy, "data", "parades.json");
  if (existsSync(legacy)) writeFileSync(legacy, `${JSON.stringify(toLegacy(model), null, 2)}\n`);

  const steps = [
    ["rebuild the worker rules", ["scripts/build-worker-data.mjs"]],
    ["data check", ["scripts/check-data.mjs"]],
    ["unit tests", ["--test"]],
  ];
  for (const [name, args] of steps) {
    const r = spawnSync(process.execPath, args, { cwd: copy, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) {
      process.stdout.write(r.stdout ?? "");
      process.stderr.write(r.stderr ?? "");
      console.error(`Data change check failed at: ${name}. The copy is kept at ${copy}`);
      process.exit(1);
    }
  }
  rmSync(copy, { recursive: true, force: true });
  console.log("Data change check passed: the tests survive a confirmed run, an added run and moved checked dates.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run();
