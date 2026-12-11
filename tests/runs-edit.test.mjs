import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { followsFor, seasonsOf, writtenRuns } from "../lib/occurrences.mjs";
import { readModel, writeModel } from "../lib/data-files.mjs";
import {
  RUN_KEYS, cleanRun, putRun, setEvidence, setState, setChecked, setSources, recheck, ledgerLine, ledgerText, appendLedger,
} from "../lib/runs-edit.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const base = join(tmpdir(), `mambo-migrate-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const fresh = () => {
  const dir = join(base, `t${++n}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
};

const SERIES_KEYS = ["id", "was", "kind", "shape", "calendar", "name", "region", "place", "counties", "organiser", "tags",
  "slot", "usualTime", "route", "follows", "retired", "seasons"];
const ctx = { at: "2026-12-11T15:00:00Z", by: "made-up-script" };

const run = (over = {}) => ({ date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: ["made-up-paper"], checked: "2026-11-23", ...over });
const madeUp = () => ({
  id: "krewe-of-made-up", was: [], kind: "parade", shape: "route", calendar: "carnival", name: "Krewe of Made Up",
  region: "nowhere", place: "Nowhere Town", counties: ["Nowhere"], organiser: null, tags: ["day"],
  slot: { type: "offset", days: -3 }, usualTime: "12:00", route: { status: "none", group: null, note: "" },
  follows: null, retired: null,
  seasons: {
    "2026": { runs: [run({ date: "2026-02-14" })], follows: "krewe-of-pretend" },
    "2028": { runs: [run({ date: "2028-02-26" })] },
  },
});

test("RUN_KEYS is the S3 run key order", () => {
  assert.deepEqual(RUN_KEYS, ["date", "time", "evidence", "state", "movedFrom", "sources", "checked", "note", "slotException"]);
});

test("cleanRun puts keys in S3 order and drops undefined optional keys", () => {
  const out = cleanRun({ checked: "2026-11-23", note: "rain plan", sources: ["made-up-paper"], state: "moved", evidence: "reported",
    time: null, movedFrom: "2027-02-06", date: "2027-02-07", slotException: undefined });
  assert.deepEqual(Object.keys(out), ["date", "time", "evidence", "state", "movedFrom", "sources", "checked", "note"]);
  assert.deepEqual(Object.keys(cleanRun(run({ note: undefined, state: undefined }))), ["date", "time", "evidence", "sources", "checked"]);
});

test("cleanRun accepts each S3 state", () => {
  cleanRun(run());
  cleanRun(run({ state: "cancelled" }));
  cleanRun(run({ state: "moved", date: "2027-02-07", movedFrom: "2027-02-06" }));
  cleanRun(run({ state: "postponed", date: null, time: null, movedFrom: "2027-02-06" }));
  cleanRun(run({ state: "not-held", date: null, time: null }));
  cleanRun(run({ slotException: "a second run the organiser added" }));
});

test("cleanRun refuses a run that breaks S3, naming the problem", () => {
  const refusals = [
    [run({ evidence: "rumoured" }), /evidence/],
    [run({ sources: [] }), /sources/],
    [run({ sources: [7] }), /sources/],
    [run({ sources: "made-up-paper" }), /sources/],
    [run({ checked: "11/23/2026" }), /checked/],
    [run({ checked: undefined }), /checked/],
    [run({ time: "noon" }), /time/],
    [run({ time: undefined }), /time/],
    [run({ state: "rained-out" }), /state/],
    [run({ date: null }), /date/],
    [run({ state: "cancelled", date: null }), /date/],
    [run({ state: "moved", date: "2027-02-07" }), /movedFrom/],
    [run({ state: "moved", date: "2027-02-06", movedFrom: "2027-02-06" }), /movedFrom/],
    [run({ state: "postponed", date: "2027-02-07", time: null, movedFrom: "2027-02-06" }), /date/],
    [run({ state: "postponed", date: null, time: "12:00", movedFrom: "2027-02-06" }), /time/],
    [run({ state: "not-held", date: "2027-02-06", time: null }), /date/],
    [run({ state: "not-held", date: null, time: "12:00" }), /time/],
    [run({ state: "postponed", date: null, time: null }), /movedFrom/],
    [run({ movedFrom: "2027-02-01" }), /movedFrom/],
    [run({ state: "cancelled", movedFrom: "2027-02-01" }), /movedFrom/],
    [run({ state: "not-held", date: null, time: null, movedFrom: "2027-02-01" }), /movedFrom/],
    [run({ slotException: "" }), /slotException/],
    [run({ colour: "purple" }), /colour/],
  ];
  for (const [bad, message] of refusals) assert.throws(() => cleanRun(bad), message, JSON.stringify(bad));
});

test("putRun appends a run to an existing season: one run line, series key order unchanged", () => {
  const series = madeUp();
  const before = structuredClone(series);
  const added = run({ date: "2026-02-21", note: "a second parade this year", slotException: "the organiser added a night parade" });
  const out = putRun(series, "2026", 1, added, ctx);
  assert.deepEqual(series, before);
  assert.equal(out.season, "2026");
  assert.deepEqual(Object.keys(out.series), SERIES_KEYS);
  assert.match(JSON.stringify(out.series), /"2026":\{"runs":\[.*\],"follows":"krewe-of-pretend"\}/);
  assert.equal(followsFor(out.series, "2026"), "krewe-of-pretend");
  assert.deepEqual(writtenRuns(out.series, "2026"), [writtenRuns(before, "2026")[0], cleanRun(added)]);
  assert.deepEqual(out.lines, [{
    at: ctx.at, kind: "series", id: "krewe-of-made-up", field: "run", from: null, to: cleanRun(added),
    sources: ["made-up-paper"], by: "made-up-script",
  }]);
  assert.deepEqual(Object.keys(out.lines[0]), ["at", "kind", "id", "field", "from", "to", "sources", "by"]);
});

test("putRun creates a missing season and keeps seasons sorted by id", () => {
  const out = putRun(madeUp(), "2027", 0, run(), ctx);
  assert.deepEqual(seasonsOf(out.series), ["2026", "2027", "2028"]);
  assert.deepEqual(writtenRuns(out.series, "2027"), [cleanRun(run())]);
  assert.equal(out.lines.length, 1);
  const named = putRun({ ...madeUp(), seasons: { b: { runs: [run()] } } }, "a", 0, run(), ctx);
  assert.deepEqual(seasonsOf(named.series), ["a", "b"]);
  assert.match(JSON.stringify(named.series), /"a":.*"b":/);
});

test("putRun replaces a run: one line per changed field in RUN_KEYS order", () => {
  const series = madeUp();
  const before = structuredClone(series);
  const next = run({ date: "2026-02-14", time: null, evidence: "reported", sources: ["made-up-radio"], note: "time to come" });
  const out = putRun(series, "2026", 0, next, ctx);
  assert.deepEqual(series, before);
  assert.deepEqual(writtenRuns(out.series, "2026"), [cleanRun(next)]);
  assert.deepEqual(out.lines.map((l) => [l.field, l.from, l.to]), [
    ["time", "12:00", null],
    ["evidence", "confirmed", "reported"],
    ["sources", ["made-up-paper"], ["made-up-radio"]],
    ["note", null, "time to come"],
  ]);
  for (const l of out.lines) {
    assert.equal(l.kind, "series");
    assert.equal(l.id, "krewe-of-made-up");
    assert.deepEqual(l.sources, ["made-up-radio"]);
    assert.equal(l.at, ctx.at);
    assert.equal(l.by, ctx.by);
  }
});

test("putRun with an identical run gives no lines and an equal series", () => {
  const series = madeUp();
  const out = putRun(series, "2026", 0, run({ date: "2026-02-14" }), ctx);
  assert.deepEqual(out.lines, []);
  assert.deepEqual(out.series, madeUp());
});

test("putRun refuses a bad index, a bad run, and a not-held run beside another", () => {
  assert.throws(() => putRun(madeUp(), "2026", 2, run(), ctx), /index/);
  assert.throws(() => putRun(madeUp(), "2026", -1, run(), ctx), /index/);
  assert.throws(() => putRun(madeUp(), "2027", 1, run(), ctx), /index/);
  assert.throws(() => putRun(madeUp(), "2026", 1, run({ evidence: "maybe" }), ctx), /evidence/);
  const notHeld = run({ state: "not-held", date: null, time: null });
  assert.throws(() => putRun(madeUp(), "2026", 1, notHeld, ctx), /not-held/);
  const alone = putRun(madeUp(), "2026", 0, notHeld, ctx).series;
  assert.throws(() => putRun(alone, "2026", 1, run(), ctx), /not-held/);
});

test("the setters change the run at index through putRun", () => {
  const series = madeUp();
  const before = structuredClone(series);

  const ev = setEvidence(series, "2026", 0, "reported", ["made-up-radio"], ctx);
  assert.deepEqual(ev.lines.map((l) => [l.field, l.from, l.to]), [["evidence", "confirmed", "reported"], ["sources", ["made-up-paper"], ["made-up-radio"]]]);

  const ch = setChecked(series, "2026", 0, "2026-12-11", ctx);
  assert.deepEqual(writtenRuns(ch.series, "2026")[0].checked, "2026-12-11");
  // A checked date is never a change worth a ledger line, alone or beside one.
  assert.deepEqual(ch.lines, []);

  const so = setSources(series, "2026", 0, ["made-up-paper", "made-up-radio"], ctx);
  assert.deepEqual(so.lines.map((l) => [l.field, l.to]), [["sources", ["made-up-paper", "made-up-radio"]]]);

  const moved = setState(series, "2026", 0, { state: "moved", date: "2026-02-15", movedFrom: "2026-02-14" }, ctx);
  assert.deepEqual(writtenRuns(moved.series, "2026")[0], run({ date: "2026-02-15", state: "moved", movedFrom: "2026-02-14" }));
  assert.deepEqual(moved.lines.map((l) => [l.field, l.from, l.to]), [["date", "2026-02-14", "2026-02-15"], ["state", null, "moved"], ["movedFrom", null, "2026-02-14"]]);

  const postponed = setState(series, "2026", 0, { state: "postponed", date: null, time: null, movedFrom: "2026-02-14" }, ctx);
  assert.deepEqual(Object.keys(writtenRuns(postponed.series, "2026")[0]), ["date", "time", "evidence", "state", "movedFrom", "sources", "checked"]);

  for (const state of ["scheduled", undefined]) {
    const back = setState(moved.series, "2026", 0, { state, date: "2026-02-14" }, ctx);
    assert.deepEqual(writtenRuns(back.series, "2026")[0], run({ date: "2026-02-14" }));
    assert.deepEqual(back.lines.map((l) => [l.field, l.from, l.to]), [["date", "2026-02-15", "2026-02-14"], ["state", "moved", null], ["movedFrom", "2026-02-14", null]]);
  }

  const cancelled = setState(series, "2026", 0, { state: "cancelled" }, ctx);
  assert.deepEqual(cancelled.lines.map((l) => [l.field, l.to]), [["state", "cancelled"]]);

  assert.deepEqual(series, before);
  assert.throws(() => setChecked(series, "2026", 1, "2026-12-11", ctx), /no run/);
  assert.throws(() => setChecked(series, "2027", 0, "2026-12-11", ctx), /no run/);
});

test("a real change beside a moved checked date writes lines for the real change only", () => {
  const series = madeUp();
  const out = putRun(series, "2026", 0, { ...writtenRuns(series, "2026")[0], evidence: "reported", checked: "2026-12-11" }, ctx);
  assert.equal(writtenRuns(out.series, "2026")[0].checked, "2026-12-11");
  assert.deepEqual(out.lines.map((l) => [l.field, l.from, l.to]), [["evidence", "confirmed", "reported"]]);
});

test("recheck moves checked with no ledger line", () => {
  const series = madeUp();
  const before = structuredClone(series);
  const re = recheck(series, "2026", 0, "2026-12-11", ctx);
  assert.equal(writtenRuns(re.series, "2026")[0].checked, "2026-12-11");
  assert.deepEqual(re.lines, []);
  assert.deepEqual(series, before);
  assert.throws(() => recheck(series, "2027", 0, "2026-12-11", ctx), /no run/);
});

test("ledgerLine puts keys in S4 order, nulls undefined from and to, and refuses a bad line", () => {
  const line = ledgerLine({ by: "made-up-script", sources: ["made-up-paper"], to: { status: "drawn" }, field: "route", id: "krewe-of-made-up", kind: "series", at: ctx.at });
  assert.deepEqual(Object.keys(line), ["at", "kind", "id", "field", "from", "to", "sources", "by"]);
  assert.equal(line.from, null);
  assert.equal(ledgerLine({ ...line, to: undefined }).to, null);
  ledgerLine({ ...line, kind: "group" });
  ledgerLine({ ...line, kind: "notice", sources: [] });
  ledgerLine({ ...line, at: "2026-12-11T09:00:00.123-06:00" });
  for (const [bad, message] of [
    [{ at: "2026-12-11" }, /ledger at/],
    [{ at: "yesterday" }, /ledger at/],
    [{ kind: "region" }, /ledger kind/],
    [{ id: "" }, /ledger id/],
    [{ field: "" }, /ledger field/],
    [{ by: "" }, /ledger by/],
    [{ by: undefined }, /ledger by/],
    [{ sources: "made-up-paper" }, /ledger sources/],
    [{ sources: [1] }, /ledger sources/],
  ]) assert.throws(() => ledgerLine({ ...line, ...bad }), message, JSON.stringify(bad));
});

const line = (at, field = "checked") => ledgerLine({ at, kind: "series", id: "krewe-of-made-up", field, from: null, to: "x", sources: ["made-up-paper"], by: "made-up-script" });

test("ledgerText writes one JSON line per line and refuses lines out of at order", () => {
  const a = line("2026-12-11T15:00:00Z");
  const b = line("2026-12-11T15:00:00Z", "time");
  const c = line("2026-12-11T16:00:00Z");
  assert.equal(ledgerText([a, b, c]), [a, b, c].map((l) => JSON.stringify(l) + "\n").join(""));
  assert.equal(ledgerText([]), "");
  assert.throws(() => ledgerText([c, a]), /order/);
});

test("appendLedger appends to data/ledger/<season>.jsonl and refuses an out-of-order line", () => {
  const root = fresh();
  const path = join(root, "data", "ledger", "2027.jsonl");
  assert.equal(appendLedger(root, "2027", []), path);
  assert.equal(existsSync(path), false);
  const first = [line("2026-12-11T15:00:00Z"), line("2026-12-11T15:00:00Z", "time")];
  const second = [line("2026-12-11T16:00:00Z")];
  assert.equal(appendLedger(root, "2027", first), path);
  assert.equal(appendLedger(root, "2027", second), path);
  assert.equal(readFileSync(path, "utf8"), ledgerText([...first, ...second]));
  assert.throws(() => appendLedger(root, "2027", [line("2026-12-11T15:30:00Z")]), /order/);
  assert.equal(readFileSync(path, "utf8"), ledgerText([...first, ...second]));
});

test("an edit to a real series leaves every other series byte-identical after writeModel", () => {
  const model = readModel(repo);
  const root = fresh();
  writeModel(root, model);
  const file = "data/regions/ms-coast/events.json";
  const beforeText = readFileSync(join(root, file), "utf8");
  assert.equal(beforeText, model.texts[file]);

  const events = model.regions["ms-coast"].events;
  const at = 1;
  const target = events[at];
  const season = seasonsOf(target)[0];
  const { series, lines } = setChecked(target, season, 0, "2026-12-31", ctx);
  assert.deepEqual(lines, []);
  const edited = { ...model, regions: { ...model.regions, "ms-coast": { ...model.regions["ms-coast"], events: events.with(at, series) } } };
  assert.deepEqual(writeModel(root, edited), [file]);

  const before = beforeText.split("\n");
  const afterLines = readFileSync(join(root, file), "utf8").split("\n");
  const startOf = (id) => before.findIndex((l, i) => l === `      "id": ${JSON.stringify(id)},` && before[i - 1] === "    {") - 1;
  const start = startOf(target.id);
  const end = startOf(events[at + 1].id);
  assert.ok(start > 0 && end > start);
  assert.equal(afterLines.length, before.length);
  assert.deepEqual(afterLines.slice(0, start), before.slice(0, start));
  assert.deepEqual(afterLines.slice(end), before.slice(end));
  assert.notDeepEqual(afterLines.slice(start, end), before.slice(start, end));
  assert.deepEqual(readModel(repo).regions["ms-coast"].events, events);
});

test("putRun with a real series' own run gives no lines and an equal series", () => {
  const model = readModel(repo);
  const target = model.regions["ms-coast"].events[0];
  const season = seasonsOf(target)[0];
  const out = putRun(target, season, 0, writtenRuns(target, season)[0], ctx);
  assert.deepEqual(out.lines, []);
  assert.deepEqual(out.series, target);
});

test("cleanRun refuses a date that is not on the calendar", () => {
  assert.throws(() => cleanRun(run({ checked: "2026-02-30" })), /checked/);
  assert.throws(() => cleanRun(run({ date: "2027-13-01" })), /date/);
  assert.throws(() => cleanRun(run({ state: "moved", date: "2027-02-06", movedFrom: "2027-02-29" })), /movedFrom/);
});

test("putRun and appendLedger refuse a season id that is not a season id", () => {
  for (const season of ["", "__proto__", "20 27", "../x"]) {
    assert.throws(() => putRun(madeUp(), season, 0, run(), ctx), /season/, season);
  }
  assert.throws(() => appendLedger(fresh(), 2027, [ledgerLine({ ...ctx, kind: "series", id: "x", field: "date", from: null, to: null, sources: [] })]), /season/);
});

test("appendLedger starts a new line when the file lacks a trailing newline", () => {
  const root = fresh();
  const line = (at) => ledgerLine({ at, kind: "notice", id: "made-up-notice", field: "text", from: "a", to: "b", sources: ["made-up-paper"], by: "made-up-script" });
  mkdirSync(join(root, "data", "ledger"), { recursive: true });
  const path = join(root, "data", "ledger", "2027.jsonl");
  const first = JSON.stringify(line("2026-12-11T15:00:00Z"));
  writeFileSync(path, first);
  appendLedger(root, "2027", [line("2026-12-11T16:00:00Z")]);
  const lines = readFileSync(path, "utf8").split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[0], first);
  assert.equal(JSON.parse(lines[1]).at, "2026-12-11T16:00:00Z");
  assert.equal(lines[2], "");
});
