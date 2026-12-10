import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { season, summary } from "../lib/season.mjs";
import { weekdayOf } from "../lib/carnival.mjs";

// The Coast's parades: these tests pin its dates and counts. The other regions come from parsed
// schedules and change with them.
const all = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));
const data = { ...all, parades: all.parades.filter((p) => p.region === "ms-coast") };
const byId = (rows, id) => rows.find((r) => r.id === id);

test("2027 counts, first and last", () => {
  const rows = season(data, 2027);
  assert.equal(rows.length, 27);
  const s = summary(rows);
  assert.deepEqual(
    { total: s.total, confirmed: s.confirmed, reported: s.reported, expected: s.expected },
    { total: 27, confirmed: 7, reported: 9, expected: 11 },
  );
  assert.equal(rows[0].date, "2027-01-02");
  assert.equal(rows[0].id, "moss-point-kings");
  assert.equal(rows.at(-1).date, "2027-02-14");
  assert.equal(rows.at(-1).id, "pawseidon");
  assert.equal(s.first, "2027-01-02");
  assert.equal(s.last, "2027-02-14");
});

test("2027 shared dates", () => {
  const rows = season(data, 2027);
  assert.equal(byId(rows, "os-elks").date, "2027-01-23");
  assert.equal(byId(rows, "krewe-unique").date, "2027-01-23");
  assert.equal(byId(rows, "gcca").date, "2027-02-09");
  assert.equal(byId(rows, "real-people").date, "2027-02-09");
});

test("2026 keeps entry dates; krewe-of-kids expected", () => {
  const rows = season(data, 2026);
  for (const p of data.parades) {
    const e = p.years["2026"];
    if (e) assert.equal(byId(rows, p.id).date, e.date, p.id);
  }
  const k = byId(rows, "krewe-of-kids");
  assert.equal(k.status, "expected");
  assert.equal(k.date, "2026-02-07");
  assert.deepEqual(k.sources, []);
  assert.equal(k.checked, null);
  assert.equal(k.note, "Expected from this parade's usual slot. Not yet published.");
});

test("2028 all expected, weekdays match 2026", () => {
  const r28 = season(data, 2028);
  const r26 = season(data, 2026);
  assert.equal(r28.length, 27);
  for (const r of r28) {
    assert.equal(r.status, "expected", r.id);
    assert.equal(weekdayOf(r.date), weekdayOf(byId(r26, r.id).date), r.id);
  }
});

test("sorted by date then time, null times last, then id", () => {
  for (const year of [2026, 2027, 2028]) {
    const rows = season(data, year);
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1];
      const b = rows[i];
      if (a.date !== b.date) {
        assert.ok(a.date < b.date);
        continue;
      }
      if (a.time === null && b.time !== null) assert.fail(`${a.id} null time before ${b.id}`);
      if (a.time !== null && b.time !== null && a.time !== b.time) assert.ok(a.time < b.time);
      if (a.time === b.time) assert.ok(a.id < b.id);
    }
  }
});

test("fatTuesdayOffset", () => {
  const rows = season(data, 2027);
  assert.equal(byId(rows, "pawseidon").fatTuesdayOffset, 5);
  assert.ok(byId(rows, "moss-point-kings").fatTuesdayOffset < 0);
});

test("reported neptune 2027 row keeps null time", () => {
  const n = byId(season(data, 2027), "neptune");
  assert.ok(n);
  assert.equal(n.time, null);
});

test("confirmed null time falls back to usualTime; reported does not", () => {
  const d = {
    parades: [
      { id: "a", name: "A", city: "X", usualTime: "12:00", slot: { type: "offset", days: -1 }, years: { 2027: { date: "2027-02-08", time: null, status: "confirmed", sources: ["s"], checked: "2026-01-01", note: "n" } } },
      { id: "b", name: "B", city: "X", usualTime: "12:00", slot: { type: "offset", days: -1 }, years: { 2027: { date: "2027-02-08", time: null, status: "reported", sources: ["s"], checked: "2026-01-01", note: "n" } } },
    ],
  };
  const rows = season(d, 2027);
  assert.equal(rows[0].id, "a");
  assert.equal(rows[0].time, "12:00");
  assert.equal(rows[1].time, null);
});

test("paradesWithoutNotice: the parades with no notice for that year", async () => {
  const { paradesWithoutNotice } = await import("../lib/season.mjs");
  const data = {
    parades: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }],
    notices: [
      { id: "n1", year: 2027, kind: "closure", parades: ["a"] },
      { id: "n2", year: 2026, kind: "tow", parades: ["b", "c"] },
      { id: "n3", year: 2027, kind: "rule", parades: ["b"] }, // a posted rule is not a closure
    ],
  };
  assert.deepEqual(paradesWithoutNotice(data, 2027).map((p) => p.id), ["b", "c"]);
  assert.deepEqual(paradesWithoutNotice(data, 2026).map((p) => p.id), ["a"]);
  assert.deepEqual(paradesWithoutNotice({ parades: data.parades }, 2027).map((p) => p.id), ["a", "b", "c"]);
});

test("noticeParades: the named parades and every parade in a named city", async () => {
  const { noticeParades, paradesWithoutNotice } = await import("../lib/season.mjs");
  const parades = [{ id: "a", city: "Mobile" }, { id: "b", city: "Mobile" }, { id: "c", city: "Fairhope" }];
  assert.deepEqual(noticeParades({ parades: ["c"] }, parades), ["c"]);
  assert.deepEqual(noticeParades({ cities: ["Mobile"] }, parades), ["a", "b"]);
  assert.deepEqual(noticeParades({ parades: ["a"], cities: ["Mobile"] }, parades).sort(), ["a", "b"]);
  assert.deepEqual(noticeParades({}, parades), []);
  const data = { parades, notices: [{ id: "t", year: 2027, kind: "tow", cities: ["Mobile"] }] };
  assert.deepEqual(paradesWithoutNotice(data, 2027).map((p) => p.id), ["c"]);
});
