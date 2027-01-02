// Tests for the review notes deferred from the first data-layer run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, weekdayOf } from "../lib/calendars/dates.mjs";
import { fatTuesday } from "../lib/calendars/carnival.mjs";
import { resolveSlot } from "../lib/calendars/slots.mjs";
import { checkData } from "../lib/check-data.mjs";
import { seasonRows, summary } from "../lib/season.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { withRuns, writtenRuns } from "../lib/occurrences.mjs";
import { formatJson } from "../lib/format-data.mjs";
import { model } from "./fixtures/build.mjs";
import { MODEL_ROOT } from "./fixtures/model.mjs";

const real = () => flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
const script = (name) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
const run = (name, ...args) => spawnSync(process.execPath, [script(name), ...args], { encoding: "utf8" });

function has(mutate, where, expected) {
  const m = model();
  mutate(m);
  const found = checkData(m);
  assert.ok(
    found.some((p) => p.where.includes(where) && p.problem.includes(expected)),
    `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`,
  );
}

const p1 = (m) => m.regions.r.events[0];
const editRun2027 = (m, fields) => {
  const runs = writtenRuns(p1(m), "2027");
  Object.assign(runs[0], fields);
  m.regions.r.events[0] = withRuns(p1(m), "2027", runs);
};

test("dates: impossible calendar dates are refused", () => {
  assert.throws(() => addDays("2026-02-30", 0), /invalid ISO date/);
  assert.throws(() => weekdayOf("2027-13-01"), /invalid ISO date/);
  assert.equal(addDays("2028-02-29", 0), "2028-02-29");
});

test("dates: a bad year is named as a bad year", () => {
  for (const y of [1.5, "27", "20x7", NaN, undefined, 0, 99999]) {
    assert.throws(() => fatTuesday(y), /year/);
    assert.throws(() => resolveSlot({ type: "offset", days: 0 }, y, "carnival"), /year/);
  }
});

test("checker: prototype names are not organisers, places or sources", () => {
  has((m) => { p1(m).organiser = "__proto__"; }, "p1", "unknown organiser");
  has((m) => { p1(m).organiser = "constructor"; }, "p1", "unknown organiser");
  has((m) => editRun2027(m, { sources: ["__proto__"] }), "p1", "unknown source");
  has((m) => editRun2027(m, { sources: ["toString"] }), "p1", "unknown source");
  has((m) => { m.regions.r.sources.org.publisher = "toString"; }, "sources.org", "unknown publisher");
});

test("checker: an empty slotException does not silence slot agreement", () => {
  for (const bad of ["", "   ", null, false, 0, true]) {
    has((m) => editRun2027(m, { date: "2027-02-07", slotException: bad }), "p1", "does not match slot");
    has((m) => editRun2027(m, { slotException: bad }), "p1", "slotException must be");
  }
});

test("checker: region entries need a name and counties", () => {
  has((m) => { delete m.regions.r.region.counties; }, "regions.r", "counties");
  has((m) => { m.regions.r.region.counties = []; }, "regions.r", "counties");
  has((m) => { m.regions.r.region.counties = ["A", 3]; }, "regions.r", "counties");
  has((m) => { delete m.regions.r.region.name; }, "regions.r", "needs a name");
  has((m) => { m.regions.r.region = "x"; }, "regions.r", "not an object");
});

test("checker: stray text in a series is reported under the series id", () => {
  has((m) => editRun2027(m, { note: "a \u2014 b" }), "p1", "em dash");
});

// A copy of the frozen model in a temp folder, for the script to read.
function copyModel() {
  const dir = mkdtempSync(join(tmpdir(), "mambo-check-"));
  cpSync(join(MODEL_ROOT, "data"), join(dir, "data"), { recursive: true });
  return dir;
}

function checkAt(day, ...args) {
  const clock = `data:text/javascript,Date.now=()=>${Date.parse(day)}`;
  return spawnSync(process.execPath, ["--import", clock, script("check-data.mjs"), ...args], { encoding: "utf8" });
}

test("check-data script: clean data exits 0 with the summary line", () => {
  const r = checkAt("2026-06-01T12:00Z");
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^\d+ series, 0 problems\s*$/);
});

// The frozen model has a few problems of its own (files it does not carry), so its answer out of season is the baseline.
test("check-data script: stale checks warn in season and add no problem", () => {
  const before = checkAt("2026-06-01T12:00Z", "--root", MODEL_ROOT);
  const r = checkAt("2027-01-29T12:00Z", "--root", MODEL_ROOT);
  assert.match(r.stderr, /Warning: .* was last checked .*Recheck .*https:/);
  assert.equal(r.stdout, before.stdout);
  assert.equal(r.status, before.status);
});

test("check-data script: bad data exits 1, lists problems, then the summary", () => {
  const dir = copyModel();
  const file = join(dir, "data", "regions", "ms-coast", "events.json");
  const events = JSON.parse(readFileSync(file, "utf8"));
  events.events[0].tags = ["bogus"];
  writeFileSync(file, formatJson(events));
  const r = run("check-data.mjs", "--root", dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /unknown tag: bogus/);
  assert.match(r.stdout, /\d+ series, [1-9]\d* problems\s*$/);
});

test("check-data script: a missing or broken file exits 1 with a summary", () => {
  const empty = mkdtempSync(join(tmpdir(), "mambo-check-"));
  const missing = run("check-data.mjs", "--root", empty);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /0 series, 1 problems\s*$/);
  const dir = copyModel();
  writeFileSync(join(dir, "data", "edition.json"), "{ not json");
  const broken = run("check-data.mjs", "--root", dir);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /0 series, 1 problems\s*$/);
});

test("season: rows do not share arrays with the data", () => {
  const data = real();
  const before = JSON.stringify(data);
  for (const row of seasonRows(data, "2027")) row.sources.push("tampered");
  assert.equal(JSON.stringify(data), before);
});

test("season script: a bad year exits 1 and says so on stderr", () => {
  for (const arg of ["", "abc", "20x7", "1.5", "27"]) {
    const r = run("season.mjs", arg);
    assert.equal(r.status, 1, `arg ${JSON.stringify(arg)}`);
    assert.match(r.stderr, /bad year/);
    assert.equal(r.stdout, "");
  }
});

test("season script: a good year prints the season", () => {
  const r = run("season.mjs", "2027");
  assert.equal(r.status, 0);
  const s = summary(seasonRows(real(), "2027"));
  assert.ok(r.stdout.includes(`2027: ${s.total} parades (${s.confirmed} confirmed, ${s.reported} reported, ${s.expected} expected)`), r.stdout);
});
