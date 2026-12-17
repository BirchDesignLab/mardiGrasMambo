import { test } from "node:test";
import assert from "node:assert/strict";
import { STALE_DAYS, STALE_FAIL_DAYS, SHOW_AGE_AFTER_DAYS, newestChecked, staleLine, oldestFirst, inSeason } from "../lib/stale.mjs";
import { inSeason as healthInSeason } from "../lib/source-health.mjs";
import { run, series } from "./fixtures/build.mjs";

const at = (id, ...checked) => series({ id, seasons: { 2027: { runs: checked.map((c, i) => run({ date: `2027-02-0${i + 1}`, checked: c })) } } });
const open = { inSeason: () => true };

test("warn at 3 days, fail at 7 (developer, 12-17-26); the age shown on a row is unchanged", () => {
  assert.equal(STALE_DAYS, 3);
  assert.equal(STALE_FAIL_DAYS, 7);
  assert.equal(SHOW_AGE_AFTER_DAYS, 7);
});

test("inSeason: one window for the list line and the dashboard", () => {
  assert.equal(inSeason, healthInSeason);
  assert.equal(inSeason("2026-11-30"), false);
  assert.equal(inSeason("2026-12-01"), true);
  assert.equal(inSeason("2027-02-09"), true);
  assert.equal(inSeason("2027-02-10"), false);
});

test("newestChecked: the newest checked among the written runs of the season", () => {
  const events = [at("a", "2026-11-20", "2026-12-01"), at("b", "2026-11-25")];
  assert.equal(newestChecked(events, "2027"), "2026-12-01");
});

test("newestChecked: computed runs and other seasons carry nothing, so none is null", () => {
  const computedOnly = series({ id: "c", seasons: {} });
  const other = series({ id: "d", seasons: { 2026: { runs: [run({ checked: "2026-01-05" })] } } });
  assert.equal(newestChecked([computedOnly, other], "2027"), null);
  assert.equal(newestChecked([], "2027"), null);
  assert.equal(newestChecked([computedOnly, at("a", "2026-11-20")], "2027"), "2026-11-20");
});

test("staleLine: says when the newest checked date is older than the limit", () => {
  assert.equal(staleLine("2026-11-23", "2026-12-12", open), "Dates in this region were last checked Nov 23, 19 days ago. Check the source on the day.");
  assert.equal(staleLine("2026-12-01", "2026-12-16", open), "Dates in this region were last checked Dec 1, 15 days ago. Check the source on the day.");
});

test("staleLine: nothing at the limit or newer, with nothing to go on, or out of season", () => {
  assert.equal(staleLine("2026-12-12", "2026-12-15", open), null);
  assert.equal(staleLine("2026-12-11", "2026-12-15", open), "Dates in this region were last checked Dec 11, 4 days ago. Check the source on the day.");
  assert.equal(staleLine("2026-12-14", "2026-12-15", open), null);
  assert.equal(staleLine(null, "2026-12-15", open), null);
  assert.equal(staleLine("2026-11-23", "2026-12-12", { inSeason: () => false }), null);
});

test("staleLine: the season decides when no answer is given", () => {
  assert.match(staleLine("2026-11-23", "2026-12-12"), /^Dates in this region were last checked Nov 23, 19 days ago/);
  assert.equal(staleLine("2027-01-01", "2027-02-09"), "Dates in this region were last checked Jan 1, 39 days ago. Check the source on the day.");
  assert.equal(staleLine("2027-01-01", "2027-02-10"), null);
  assert.equal(staleLine("2026-06-01", "2026-11-30"), null);
});

test("staleLine: plain words, no dash and no clock time", () => {
  const line = staleLine("2026-11-23", "2026-12-12", open);
  assert.doesNotMatch(line, /\u2014|\u2013|\d:\d\d|\bcancel/i);
});

test("oldestFirst: each run past the limit, oldest first, ties by id", () => {
  const events = [
    at("c", "2026-11-23"), at("a", "2026-11-23"), at("old", "2026-11-01", "2026-11-10"), at("fresh", "2026-12-10"),
    at("edge", "2026-12-09"), at("over", "2026-12-08"), series({ id: "none", seasons: {} }),
  ];
  assert.deepEqual(oldestFirst(events, "2027", "2026-12-12"), [
    { id: "old", date: "2027-02-01", checked: "2026-11-01", days: 41 },
    { id: "old", date: "2027-02-02", checked: "2026-11-10", days: 32 },
    { id: "a", date: "2027-02-01", checked: "2026-11-23", days: 19 },
    { id: "c", date: "2027-02-01", checked: "2026-11-23", days: 19 },
    { id: "over", date: "2027-02-01", checked: "2026-12-08", days: 4 },
  ]);
});

test("oldestFirst: a series is judged by its newest written run in that season only", () => {
  const events = [series({ id: "x", seasons: { 2026: { runs: [run({ checked: "2026-01-01" })] }, 2027: { runs: [run({ checked: "2026-12-10" })] } } })];
  assert.deepEqual(oldestFirst(events, "2027", "2026-12-12"), []);
});
