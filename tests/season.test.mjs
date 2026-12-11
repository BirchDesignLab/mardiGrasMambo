import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonRows, summary } from "../lib/season.mjs";
import { weekdayOf } from "../lib/calendars/dates.mjs";
import { writtenRuns } from "../lib/occurrences.mjs";
import { frozenModel } from "./fixtures/model.mjs";
import { run, series } from "./fixtures/build.mjs";

// The Coast's parades: these tests pin its dates and counts. The other regions come from parsed
// schedules and change with them.
const all = frozenModel();
const data = { ...all, events: all.events.filter((e) => e.region === "ms-coast") };
const byId = (rows, id) => rows.find((r) => r.id === id);

test("2027 counts, first and last", () => {
  const rows = seasonRows(data, "2027");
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
  const rows = seasonRows(data, "2027");
  assert.equal(byId(rows, "os-elks").date, "2027-01-23");
  assert.equal(byId(rows, "krewe-unique").date, "2027-01-23");
  assert.equal(byId(rows, "gcca").date, "2027-02-09");
  assert.equal(byId(rows, "real-people").date, "2027-02-09");
});

test("2026 keeps written dates; krewe-of-kids expected", () => {
  const rows = seasonRows(data, "2026");
  for (const e of data.events) {
    const [r] = writtenRuns(e, "2026");
    if (r) assert.equal(byId(rows, e.id).date, r.date, e.id);
  }
  const k = byId(rows, "krewe-of-kids");
  assert.equal(k.status, "expected");
  assert.equal(k.date, "2026-02-07");
  assert.deepEqual(k.sources, []);
  assert.equal(k.checked, null);
  assert.equal(k.note, "Expected from this parade's usual slot. Not yet published.");
});

test("2028 all expected, weekdays match 2026", () => {
  const r28 = seasonRows(data, "2028");
  const r26 = seasonRows(data, "2026");
  assert.equal(r28.length, 27);
  for (const r of r28) {
    assert.equal(r.status, "expected", r.id);
    assert.equal(weekdayOf(r.date), weekdayOf(byId(r26, r.id).date), r.id);
  }
});

test("sorted by date then time, null times last, then id", () => {
  for (const s of ["2026", "2027", "2028"]) {
    const rows = seasonRows(data, s);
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
  const rows = seasonRows(data, "2027");
  assert.equal(byId(rows, "pawseidon").fatTuesdayOffset, 5);
  assert.ok(byId(rows, "moss-point-kings").fatTuesdayOffset < 0);
});

test("reported neptune 2027 row keeps null time", () => {
  const n = byId(seasonRows(data, "2027"), "neptune");
  assert.ok(n);
  assert.equal(n.time, null);
});

test("confirmed null time falls back to usualTime; reported does not", () => {
  const d = {
    events: [
      series({ id: "a", name: "A", place: "X", slot: { type: "offset", days: -1 }, seasons: { 2027: { runs: [run({ date: "2027-02-08", time: null, note: "n" })] } } }),
      series({ id: "b", name: "B", place: "X", slot: { type: "offset", days: -1 }, seasons: { 2027: { runs: [run({ date: "2027-02-08", time: null, evidence: "reported", note: "n" })] } } }),
    ],
  };
  const rows = seasonRows(d, "2027");
  assert.equal(rows[0].id, "a");
  assert.equal(rows[0].time, "12:00");
  assert.equal(rows[0].timeIsUsual, true);
  assert.equal(rows[1].time, null);
  assert.equal(rows[1].note, "n");
});

test("each row carries its occurrence: key, season, state, movedFrom, computed, index", () => {
  const k = byId(seasonRows(data, "2027"), "jeep-a-gras");
  assert.deepEqual([k.key, k.season, k.state, k.movedFrom, k.computed, k.index], ["jeep-a-gras@2027-01-09", "2027", "scheduled", null, false, 0]);
  assert.equal(byId(seasonRows(data, "2027"), "moss-point-kings").computed, true);
});

test("a series with two runs in a season gives two rows with distinct keys, by date", () => {
  const two = series({ seasons: { 2027: { runs: [
    run({ date: "2027-02-13", slotException: "a second date" }),
    run({ date: "2027-02-06" }),
  ] } } });
  const rows = seasonRows({ events: [two] }, "2027");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.date), ["2027-02-06", "2027-02-13"]);
  assert.deepEqual(rows.map((r) => r.key), ["p1@2027-02-06", "p1@2027-02-13"]);
  assert.deepEqual(rows.map((r) => r.index), [0, 1]);
});

test("season ids are strings; a number reads the same", () => {
  assert.deepEqual(seasonRows(data, 2027), seasonRows(data, "2027"));
});

// The legacy shape stays for the scripts that still read data/parades.json, until they move.
test("legacy paradesWithoutNotice: the parades with no notice for that year", async () => {
  const { paradesWithoutNotice } = await import("../lib/season.mjs");
  const legacy = {
    parades: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }],
    notices: [
      { id: "n1", year: 2027, kind: "closure", parades: ["a"] },
      { id: "n2", year: 2026, kind: "tow", parades: ["b", "c"] },
      { id: "n3", year: 2027, kind: "rule", parades: ["b"] }, // a posted rule is not a closure
    ],
  };
  assert.deepEqual(paradesWithoutNotice(legacy, 2027).map((p) => p.id), ["b", "c"]);
  assert.deepEqual(paradesWithoutNotice(legacy, 2026).map((p) => p.id), ["a"]);
  assert.deepEqual(paradesWithoutNotice({ parades: legacy.parades }, 2027).map((p) => p.id), ["a", "b", "c"]);
});

test("legacy noticeParades: the named parades and every parade in a named city", async () => {
  const { noticeParades, paradesWithoutNotice } = await import("../lib/season.mjs");
  const parades = [{ id: "a", city: "Mobile" }, { id: "b", city: "Mobile" }, { id: "c", city: "Fairhope" }];
  assert.deepEqual(noticeParades({ parades: ["c"] }, parades), ["c"]);
  assert.deepEqual(noticeParades({ cities: ["Mobile"] }, parades), ["a", "b"]);
  assert.deepEqual(noticeParades({ parades: ["a"], cities: ["Mobile"] }, parades).sort(), ["a", "b"]);
  assert.deepEqual(noticeParades({}, parades), []);
  const legacy = { parades, notices: [{ id: "t", year: 2027, kind: "tow", cities: ["Mobile"] }] };
  assert.deepEqual(paradesWithoutNotice(legacy, 2027).map((p) => p.id), ["c"]);
});

test("legacy season equals seasonRows on the frozen data, row for row in each region", async () => {
  const { season } = await import("../lib/season.mjs");
  const { frozenData } = await import("./fixtures/data.mjs");
  const legacy = frozenData();
  const drop = ({ key, season: _s, state, movedFrom, computed, index, ...r }) => r;
  const keep = (r) => ({ ...r, note: r.note ?? null });
  for (const s of ["2025", "2026", "2027", "2028"]) {
    for (const region of ["al-mobile", "la-nola", "ms-coast"]) {
      const ids = new Set(all.events.filter((e) => e.region === region).map((e) => e.id));
      const mine = (rows) => rows.filter((r) => ids.has(r.id));
      assert.deepEqual(mine(seasonRows(all, s)).map(drop), mine(season(legacy, Number(s))).map(keep), `${region} ${s}`);
    }
  }
});
