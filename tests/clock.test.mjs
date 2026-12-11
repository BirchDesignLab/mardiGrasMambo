import { test } from "node:test";
import assert from "node:assert/strict";
import { planClock, shouldRerender, CLOCK_INTERVAL_MS } from "../lib/clock.mjs";

const CHICAGO = "America/Chicago";
const at = (iso) => Date.parse(iso);

test("planClock: hidden gives no interval, visible gives fifteen minutes", () => {
  const now = at("2027-01-02T18:00:00Z");
  assert.equal(CLOCK_INTERVAL_MS, 900000);
  assert.equal(planClock({ timeZone: CHICAGO, now, visible: false }).intervalMs, null);
  assert.equal(planClock({ timeZone: CHICAGO, now, visible: true }).intervalMs, 900000);
});

test("planClock: the midnight timeout is set whether or not the page is visible", () => {
  const now = at("2027-01-02T18:00:00Z"); // noon in Chicago
  assert.equal(planClock({ timeZone: CHICAGO, now, visible: false }).midnightMs, 12 * 3600000);
});

test("planClock: 10 seconds to midnight at 23:59:50 local", () => {
  const now = at("2027-01-03T05:59:50Z"); // 23:59:50 CST
  assert.equal(planClock({ timeZone: CHICAGO, now, visible: true }).midnightMs, 10000);
});

test("planClock: across the spring daylight saving change the day is 23 hours", () => {
  const now = at("2027-03-14T06:00:00Z"); // 00:00 CST, the day clocks go forward
  assert.equal(planClock({ timeZone: CHICAGO, now, visible: true }).midnightMs, 23 * 3600000);
});

test("planClock: across the autumn change the day is 25 hours", () => {
  const now = at("2027-11-07T05:00:00Z"); // 00:00 CDT, the day clocks go back
  assert.equal(planClock({ timeZone: CHICAGO, now, visible: true }).midnightMs, 25 * 3600000);
});

const before = { today: "2027-01-01", season: "2027" };

test("shouldRerender: true on list, Today, day and parade when the day changed", () => {
  const after = { today: "2027-01-02", season: "2027" };
  for (const view of ["list", "today", "day", "parade", "about", "sign", "card"]) {
    assert.equal(shouldRerender({ before, after, view, busy: false }), true, view);
  }
});

test("shouldRerender: true when only the season changed", () => {
  assert.equal(shouldRerender({ before, after: { today: "2027-01-01", season: "2028" }, view: "list", busy: false }), true);
});

test("shouldRerender: false when nothing changed", () => {
  assert.equal(shouldRerender({ before, after: { ...before }, view: "today", busy: false }), false);
});

test("shouldRerender: false on the fix form and the admin screen, even when the day changed", () => {
  const after = { today: "2027-01-02", season: "2027" };
  assert.equal(shouldRerender({ before, after, view: "fix", busy: false }), false);
  assert.equal(shouldRerender({ before, after, view: "admin", busy: false }), false);
});

test("shouldRerender: false while busy", () => {
  assert.equal(shouldRerender({ before, after: { today: "2027-01-02", season: "2027" }, view: "list", busy: true }), false);
});
