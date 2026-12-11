import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, weekdayOf, daysBetween, isIso } from "../lib/calendars/dates.mjs";
import * as carnival from "../lib/calendars/carnival.mjs";
import * as civil from "../lib/calendars/civil.mjs";
import { resolveSlot } from "../lib/calendars/slots.mjs";
import { slotDate } from "../lib/occurrences.mjs";
import { resolveSlot as legacyResolveSlot } from "../lib/carnival.mjs";
import { frozenData } from "./fixtures/data.mjs";

const { fatTuesday, easter, yearFor, upcomingSeason } = carnival;

test("fatTuesday known years, season ids or numbers", () => {
  assert.equal(fatTuesday("2025"), "2025-03-04");
  assert.equal(fatTuesday("2026"), "2026-02-17");
  assert.equal(fatTuesday("2027"), "2027-02-09");
  assert.equal(fatTuesday("2028"), "2028-02-29");
  assert.equal(fatTuesday("2030"), "2030-03-05");
  assert.equal(fatTuesday(2027), "2027-02-09");
});

test("easter known years", () => {
  assert.equal(easter("2026"), "2026-04-05");
  assert.equal(easter("2027"), "2027-03-28");
});

test("a bad season is refused", () => {
  for (const bad of ["27", "2027.0", " 2027", 2027.5, 1582, null]) {
    assert.throws(() => fatTuesday(bad), /bad year/);
  }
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

test("impossible dates are refused, not rolled over", () => {
  assert.throws(() => addDays("2026-02-30", 1), /invalid ISO date: 2026-02-30/);
  assert.throws(() => weekdayOf("2027-13-01"), /invalid ISO date/);
  assert.throws(() => daysBetween("2027-01-01", "2027-1-2"), /invalid ISO date/);
});

test("daysBetween and isIso", () => {
  assert.equal(daysBetween("2027-02-09", "2027-02-06"), -3);
  assert.equal(daysBetween("2026-11-01", "2026-11-02"), 1);
  assert.equal(daysBetween("2026-12-31", "2028-01-01"), 366);
  assert.equal(isIso("2028-02-29"), true);
  assert.equal(isIso("2027-02-29"), false);
  assert.equal(isIso("2027-2-01"), false);
  assert.equal(isIso(20270201), false);
  assert.equal(isIso(null), false);
});

test("resolveSlot offset", () => {
  assert.equal(resolveSlot({ type: "offset", days: -3 }, "2027", "carnival"), "2027-02-06");
  assert.equal(resolveSlot({ type: "offset", days: 5 }, "2026", "carnival"), "2026-02-22");
  assert.equal(resolveSlot({ type: "offset", days: -10 }, "2025", "carnival"), "2025-02-22");
  assert.equal(resolveSlot({ type: "offset", days: 0 }, "2027", "carnival"), "2027-02-09");
});

test("resolveSlot offset from easter", () => {
  // Good Friday: two days before Easter Sunday.
  assert.equal(resolveSlot({ type: "offset", from: "easter", days: -2 }, "2027", "carnival"), "2027-03-26");
  assert.equal(resolveSlot({ type: "offset", from: "easter", days: 0 }, "2026", "civil"), "2026-04-05");
});

test("resolveSlot offset from a fixed day", () => {
  assert.equal(resolveSlot({ type: "offset", from: "01-06", days: 0 }, "2027", "carnival"), "2027-01-06");
  // A December anchor opens the carnival season, so it falls in the year before.
  assert.equal(resolveSlot({ type: "offset", from: "12-25", days: 7 }, "2027", "carnival"), "2027-01-01");
  assert.equal(resolveSlot({ type: "offset", from: "12-25", days: 7 }, "2027", "civil"), "2028-01-01");
  assert.throws(() => resolveSlot({ type: "offset", from: "02-29", days: 0 }, "2027", "carnival"), /does not exist: 2027-02-29/);
  assert.equal(resolveSlot({ type: "offset", from: "02-29", days: 1 }, "2028", "carnival"), "2028-03-01");
});

test("resolveSlot offset with no anchor on the civil calendar", () => {
  assert.throws(() => resolveSlot({ type: "offset", days: 0 }, "2027", "civil"), /no anchor fat-tuesday on the civil calendar/);
  assert.throws(() => resolveSlot({ type: "offset", from: "lent", days: 0 }, "2027", "carnival"), /no anchor lent/);
  assert.throws(() => resolveSlot({ type: "offset", from: "13-01", days: 0 }, "2027", "carnival"), /does not exist/);
});

test("resolveSlot date", () => {
  const twelfthNight = { type: "date", month: 1, day: 6 };
  assert.equal(resolveSlot(twelfthNight, "2027", "carnival"), "2027-01-06");
  assert.equal(resolveSlot(twelfthNight, "2027", "civil"), "2027-01-06");
  assert.throws(() => resolveSlot({ type: "date", month: 2, day: 30 }, "2027", "carnival"), /date slot does not exist: 2027-02-30/);
  assert.throws(() => resolveSlot({ type: "date", month: 0, day: 1 }, "2027", "carnival"), /month 1-12 and day/);
  assert.throws(() => resolveSlot({ type: "date", month: 1, day: 0 }, "2027", "carnival"), /month 1-12 and day/);
});

test("December opens the next season on carnival, not on civil", () => {
  const newYearsEve = { type: "date", month: 12, day: 31 };
  assert.equal(resolveSlot(newYearsEve, "2027", "carnival"), "2026-12-31");
  assert.equal(resolveSlot(newYearsEve, "2027", "civil"), "2027-12-31");
  const firstSatDec = { type: "nth-weekday", month: 12, n: 1, weekday: "sat" };
  assert.equal(resolveSlot(firstSatDec, "2027", "carnival"), "2026-12-05");
  assert.equal(resolveSlot(firstSatDec, "2027", "civil"), "2027-12-04");
  assert.equal(carnival.seasonOf("2026-12-01"), "2027");
  assert.equal(carnival.seasonOf("2026-11-30"), "2026");
  assert.equal(carnival.seasonOf("2027-03-20"), "2027");
  assert.equal(civil.seasonOf("2026-12-01"), "2026");
  assert.equal(civil.seasonOf("2027-01-01"), "2027");
  assert.throws(() => carnival.seasonOf("2026-12-32"), /invalid ISO date/);
});

test("yearFor", () => {
  assert.equal(yearFor(12, "2027"), 2026);
  assert.equal(yearFor(1, "2027"), 2027);
  assert.equal(yearFor(11, "2027"), 2027);
  assert.equal(civil.yearFor(12, "2027"), 2027);
  assert.equal(civil.yearFor(1, "2027"), 2027);
});

test("upcomingSeason around Fat Tuesday", () => {
  assert.equal(upcomingSeason("2027-02-08"), "2027");
  assert.equal(upcomingSeason("2027-02-09"), "2027");
  assert.equal(upcomingSeason("2027-02-10"), "2028");
  assert.equal(upcomingSeason("2026-12-10"), "2027");
  assert.equal(upcomingSeason("2027-01-01"), "2027");
  assert.equal(civil.upcomingSeason("2027-02-10"), "2027");
  assert.equal(civil.upcomingSeason("2026-12-10"), "2026");
});

test("resolveSlot nth-weekday", () => {
  const sat = (n) => ({ type: "nth-weekday", month: 1, n, weekday: "sat" });
  assert.equal(resolveSlot(sat(1), "2026", "carnival"), "2026-01-03");
  assert.equal(resolveSlot(sat(1), "2027", "carnival"), "2027-01-02");
  assert.equal(resolveSlot(sat(2), "2027", "carnival"), "2027-01-09");
});

test("resolveSlot throws on nonexistent nth weekday", () => {
  // Feb 2027 has exactly four Saturdays
  assert.throws(
    () => resolveSlot({ type: "nth-weekday", month: 2, n: 5, weekday: "sat" }, "2027", "carnival"),
    /does not exist/,
  );
});

test("resolveSlot nearest-weekday", () => {
  // The Saturday nearest St. Patrick's Day.
  const stPatrick = { type: "nearest-weekday", month: 3, day: 17, weekday: "sat" };
  assert.equal(resolveSlot(stPatrick, "2027", "civil"), "2027-03-20"); // Wed the 17th: Sat is 3 on
  assert.equal(resolveSlot(stPatrick, "2026", "civil"), "2026-03-14"); // Tue the 17th: Sat is 3 back
  assert.equal(resolveSlot(stPatrick, "2018", "civil"), "2018-03-17"); // the 17th is a Saturday
  const dec = { type: "nearest-weekday", month: 12, day: 31, weekday: "sat" };
  assert.equal(resolveSlot(dec, "2027", "carnival"), "2027-01-02"); // Thu 2026-12-31
});

test("resolveSlot weekday-on-or-after", () => {
  const afterTwelfthNight = { type: "weekday-on-or-after", month: 1, day: 6, weekday: "sat" };
  assert.equal(resolveSlot(afterTwelfthNight, "2027", "carnival"), "2027-01-09"); // Wed the 6th
  assert.equal(resolveSlot(afterTwelfthNight, "2026", "carnival"), "2026-01-10"); // Tue the 6th
  const fromSecond = { type: "weekday-on-or-after", month: 1, day: 2, weekday: "sat" };
  assert.equal(resolveSlot(fromSecond, "2027", "carnival"), "2027-01-02"); // the 2nd is a Saturday
  const dec = { type: "weekday-on-or-after", month: 12, day: 28, weekday: "sun" };
  assert.equal(resolveSlot(dec, "2027", "carnival"), "2027-01-03"); // Mon 2026-12-28
});

test("resolveSlot throws on bad shapes", () => {
  const r = (slot) => resolveSlot(slot, "2027", "carnival");
  assert.throws(() => r({ type: "bogus" }), /type/i);
  assert.throws(() => r(null), /slot/i);
  assert.throws(() => r({ type: "offset", days: 1.5 }), /days/i);
  assert.throws(() => r({ type: "offset", days: "3" }), /days/i);
  assert.throws(() => r({ type: "nth-weekday", month: 1, n: 1, weekday: "xyz" }), /weekday/i);
  assert.throws(() => r({ type: "nth-weekday", month: 13, n: 1, weekday: "sat" }), /month/i);
  assert.throws(() => r({ type: "nth-weekday", month: 1, n: 0, weekday: "sat" }), /\bn\b/i);
  assert.throws(() => r({ type: "nth-weekday", month: 1, n: 6, weekday: "sat" }), /\bn\b/i);
  for (const type of ["nearest-weekday", "weekday-on-or-after"]) {
    assert.throws(() => r({ type, month: 1, day: 6, weekday: "xyz" }), new RegExp(`${type} slot has bad weekday: xyz`));
    assert.throws(() => r({ type, month: 13, day: 6, weekday: "sat" }), new RegExp(`${type} slot needs month 1-12 and day`));
    assert.throws(() => r({ type, month: 2, day: 30, weekday: "sat" }), new RegExp(`${type} slot does not exist: 2027-02-30`));
  }
});

test("resolveSlot refuses an unknown calendar and a bad season", () => {
  assert.throws(() => resolveSlot({ type: "offset", days: 0 }, "2027", "lunar"), /unknown calendar: lunar/);
  assert.throws(() => resolveSlot({ type: "offset", days: 0 }, "27", "carnival"), /bad year/);
});

test("cross-check: every slot in the frozen data, seasons 1990 to 2100, equals lib/carnival.mjs", (t) => {
  const slots = frozenData().parades.map((p) => p.slot);
  const distinct = new Set(slots.map((s) => JSON.stringify(s))).size;
  let seasons = 0;
  let comparisons = 0;
  const mismatches = [];
  for (let y = 1990; y <= 2100; y++) {
    seasons++;
    for (const slot of slots) {
      comparisons++;
      const got = slotDate({ calendar: "carnival", slot }, String(y));
      const want = legacyResolveSlot(slot, y);
      if (got !== want) mismatches.push({ slot, season: y, got, want });
    }
  }
  t.diagnostic(`slots checked ${slots.length} (${distinct} distinct), seasons ${seasons} (1990-2100), comparisons ${comparisons}, mismatches ${mismatches.length}`);
  assert.ok(slots.length > 0);
  assert.equal(seasons, 111);
  assert.equal(comparisons, slots.length * 111);
  assert.deepEqual(mismatches.slice(0, 5), []);
});
