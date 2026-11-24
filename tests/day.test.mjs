import { test } from "node:test";
import assert from "node:assert/strict";
import { paradeRows, dayInfo, dayCounts } from "../lib/view-model.mjs";

function parade(id, city, date, time, over = {}) {
  return {
    id, name: `P ${id}`, region: "r", city, counties: ["Harrison"], organiser: "Krewe X",
    tags: ["day"], slot: { type: "offset", days: -10 }, usualTime: null, follows: null,
    route: { status: "text", group: null, note: "" },
    years: { "2027": { date, time, status: "confirmed", sources: ["s1"], checked: "2026-11-02" } }, ...over,
  };
}
const data = {
  sources: { s1: { name: "Src", url: "https://example.org/1" } },
  parades: [
    parade("late", "Gulfport", "2027-01-30", "18:30"),
    parade("early", "Biloxi", "2027-01-30", "11:00"),
    parade("mid", "Biloxi", "2027-01-30", "14:00"),
    parade("zed", "Pascagoula", "2027-01-30", null),
    parade("abe", "Bay St. Louis", "2027-01-30", null),
    parade("solo", "Pass Christian", "2027-01-31", "12:00"),
  ],
};
const rows = paradeRows(data, 2027, "2026-11-23");

test("dayInfo: summary, towns, order", () => {
  const d = dayInfo(rows, "2027-01-30");
  assert.equal(d.date, "2027-01-30");
  assert.equal(d.dateText, "Sat, Jan 30, 2027");
  assert.equal(d.count, 5);
  assert.deepEqual(d.towns, ["Bay St. Louis", "Biloxi", "Gulfport", "Pascagoula"]);
  assert.equal(d.summaryText, "5 parades in 4 towns");
  assert.deepEqual(d.timed.map((r) => r.id), ["early", "mid", "late"]);
  assert.deepEqual(d.untimed.map((r) => r.id), ["abe", "zed"]);
  assert.equal(d.busy, true);
  assert.equal(d.timed[0].statusLabel, "Confirmed");
  assert.equal(d.timed[0].timeText, "11:00 am");
  assert.deepEqual(d.timed[0].sourceLinks, [{ name: "Src", url: "https://example.org/1" }]);
});

test("dayInfo: axis and positions", () => {
  const d = dayInfo(rows, "2027-01-30");
  assert.deepEqual(d.axis, { startHour: 11, endHour: 19 });
  assert.equal(d.timed[0].position, 0);
  assert.equal(d.timed[1].position, 3 / 8);
  assert.equal(d.timed[2].position, 7.5 / 8);
});

test("dayInfo: axis is at least 4 hours wide", () => {
  const one = dayInfo(rows, "2027-01-31");
  assert.deepEqual(one.axis, { startHour: 12, endHour: 16 });
  assert.equal(one.timed[0].position, 0);
  assert.equal(one.summaryText, "1 parade in 1 town");
  assert.equal(one.busy, false);
});

test("dayInfo: no parades, no times", () => {
  const none = dayInfo(rows, "2027-03-01");
  assert.equal(none.count, 0);
  assert.equal(none.axis, null);
  assert.deepEqual(none.timed, []);
  const untimed = dayInfo(rows.filter((r) => r.time === null), "2027-01-30");
  assert.equal(untimed.axis, null);
  assert.equal(untimed.count, 2);
});

test("dayCounts", () => {
  assert.deepEqual(dayCounts(rows), { "2027-01-30": 5, "2027-01-31": 1 });
});
