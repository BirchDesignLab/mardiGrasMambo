import { test } from "node:test";
import assert from "node:assert/strict";
import { fatTuesday, weekdayOf, addDays, resolveSlot } from "../lib/carnival.mjs";

test("fatTuesday known years", () => {
  assert.equal(fatTuesday(2025), "2025-03-04");
  assert.equal(fatTuesday(2026), "2026-02-17");
  assert.equal(fatTuesday(2027), "2027-02-09");
  assert.equal(fatTuesday(2028), "2028-02-29");
  assert.equal(fatTuesday(2030), "2030-03-05");
});

test("weekdayOf", () => {
  assert.equal(weekdayOf("2027-02-09"), "tue");
  assert.equal(weekdayOf("2026-01-03"), "sat");
});

test("addDays across month end, year end, leap day", () => {
  assert.equal(addDays("2026-01-31", 1), "2026-02-01");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2028-02-29", 1), "2028-03-01");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(addDays("2026-05-05", 0), "2026-05-05");
});

test("resolveSlot offset", () => {
  assert.equal(resolveSlot({ type: "offset", days: -3 }, 2027), "2027-02-06");
  assert.equal(resolveSlot({ type: "offset", days: 5 }, 2026), "2026-02-22");
  assert.equal(resolveSlot({ type: "offset", days: -10 }, 2025), "2025-02-22");
  assert.equal(resolveSlot({ type: "offset", days: 0 }, 2027), "2027-02-09");
});

test("resolveSlot nth-weekday", () => {
  const sat = (n) => ({ type: "nth-weekday", month: 1, n, weekday: "sat" });
  assert.equal(resolveSlot(sat(1), 2026), "2026-01-03");
  assert.equal(resolveSlot(sat(1), 2027), "2027-01-02");
  assert.equal(resolveSlot(sat(2), 2027), "2027-01-09");
});

test("resolveSlot throws on nonexistent nth weekday", () => {
  // Feb 2027 has exactly four Saturdays
  assert.throws(
    () => resolveSlot({ type: "nth-weekday", month: 2, n: 5, weekday: "sat" }, 2027),
    /nth|exist|weekday/i,
  );
});

test("resolveSlot throws on bad shapes", () => {
  assert.throws(() => resolveSlot({ type: "bogus" }, 2027), /type/i);
  assert.throws(() => resolveSlot(null, 2027), /slot/i);
  assert.throws(() => resolveSlot({ type: "offset", days: 1.5 }, 2027), /days/i);
  assert.throws(() => resolveSlot({ type: "offset", days: "3" }, 2027), /days/i);
  assert.throws(
    () => resolveSlot({ type: "nth-weekday", month: 1, n: 1, weekday: "xyz" }, 2027),
    /weekday/i,
  );
  assert.throws(
    () => resolveSlot({ type: "nth-weekday", month: 13, n: 1, weekday: "sat" }, 2027),
    /month/i,
  );
  assert.throws(
    () => resolveSlot({ type: "nth-weekday", month: 1, n: 0, weekday: "sat" }, 2027),
    /\bn\b/i,
  );
  assert.throws(
    () => resolveSlot({ type: "nth-weekday", month: 1, n: 6, weekday: "sat" }, 2027),
    /\bn\b/i,
  );
});
