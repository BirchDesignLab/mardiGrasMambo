import { test } from "node:test";
import assert from "node:assert/strict";
import { calendar, gantt, pie, readiness, dataDiff, mermaidSafe, FAT_TUESDAY_MARK } from "../scripts/ci/season-lib.mjs";

const rows = [
  { id: "a", name: "Alpha parade", city: "Biloxi", date: "2027-01-30", status: "confirmed" },
  { id: "b", name: "Beta: the walk", city: "Gulfport", date: "2027-01-30", status: "expected" },
  { id: "c", name: "Gamma", city: "Pascagoula", date: "2027-02-06", status: "reported" },
];
const parades = [
  { id: "a", name: "Alpha parade", city: "Biloxi", counties: ["Harrison"], route: { status: "map-seen" }, years: {} },
  { id: "b", name: "Beta: the walk", city: "Gulfport", counties: ["Harrison"], route: { status: "none" }, years: {} },
  { id: "c", name: "Gamma", city: "Pascagoula", counties: ["Jackson"], route: { status: "text" }, years: {} },
];

test("calendar: a table per month, dots per parade, Fat Tuesday marked, weeks start Sunday", () => {
  const md = calendar(rows, "2027-02-09");
  assert.match(md, /\*\*January 2027\*\*/);
  assert.match(md, /\*\*February 2027\*\*/);
  assert.match(md, /\*\*30\*\*<br>●●/);
  assert.match(md, new RegExp(`\\*\\*9\\*\\* ${FAT_TUESDAY_MARK}<br>`));
  // 2027-01-01 is a Friday: five blank cells, then 1.
  assert.match(md, /^\| {3}\| {3}\| {3}\| {3}\| {3}\| 1 \| 2 \|$/m);
  for (const line of md.split("\n").filter((l) => l.startsWith("| ") && !l.includes("Sun"))) {
    assert.equal(line.split(" | ").length, 7, line);
  }
});

test("calendar: Fat Tuesday alone still gets its month", () => {
  const md = calendar([{ date: "2027-01-02" }], "2027-02-09");
  assert.match(md, /February 2027/);
});

test("gantt: sections by county, labels as tags, names made safe", () => {
  const md = gantt(rows, parades, "2027-02-09", 2027);
  assert.match(md, /^```mermaid\ngantt/);
  assert.match(md, /section Harrison[\s\S]*section Jackson[\s\S]*section Fat Tuesday/);
  assert.match(md, /Alpha parade \(Biloxi\) :done, 2027-01-30, 1d/);
  assert.match(md, /Beta the walk \(Gulfport\) :2027-01-30, 1d/);
  assert.match(md, /Gamma \(Pascagoula\) :active, 2027-02-06, 1d/);
  assert.equal(mermaidSafe("a:b;c#d"), "a b c d");
});

test("pie leaves out empty slices", () => {
  const md = pie({ Confirmed: 1, Reported: 0, Expected: 2 }, "t");
  assert.ok(md.includes('"Confirmed" : 1'));
  assert.ok(!md.includes("Reported"));
});

test("readiness counts the yearly hand work", () => {
  const routes = [{ group: "x", town: "Biloxi", review: "developer-reviewed" }, { group: "y", town: "Gulfport", review: "unreviewed" }];
  const r = readiness({ rows, routes, parades, noticeGaps: [parades[2]] });
  assert.deepEqual(r.map(([, done, total]) => [done, total]), [[2, 3], [1, 2], [2, 3], [2, 3]]);
  assert.deepEqual(r[1][3], ["y (Gulfport)"]);
  assert.deepEqual(r[0][3], ["Beta: the walk"]);
});

test("dataDiff names what changed", () => {
  const before = {
    parades: [
      { id: "a", name: "Alpha", city: "Biloxi", route: { status: "text" }, years: { 2027: { date: "2027-01-30", time: null, status: "reported", checked: "2026-11-01" } } },
      { id: "gone", name: "Gone", city: "Waveland", years: {} },
    ],
    notices: [{ id: "n1", year: 2026, kind: "bus" }],
    sources: { s1: {} },
  };
  const after = {
    parades: [
      { id: "a", name: "Alpha", city: "Biloxi", route: { status: "map-seen" }, years: { 2027: { date: "2027-01-30", time: "18:00", status: "confirmed", checked: "2026-11-20" } } },
      { id: "new", name: "New", city: "Gautier", years: {} },
    ],
    notices: [{ id: "n2", year: 2027, kind: "tow" }],
    sources: { s1: {}, s2: {} },
  };
  const changes = dataDiff(before, after,
    [{ group: "r", review: "unreviewed", defHash: "1", lengthMiles: 1, boxedIn: 0 }],
    [{ group: "r", review: "developer-reviewed", defHash: "2", lengthMiles: 1.2, boxedIn: 3 }]);
  const all = changes.join("\n");
  assert.match(all, /Added parade \*\*New\*\*/);
  assert.match(all, /Removed parade \*\*Gone\*\*/);
  assert.match(all, /\*\*Alpha\*\* 2027: `2027-01-30 --:-- reported` → `2027-01-30 18:00 confirmed`/);
  assert.match(all, /\*\*Alpha\*\* route: text → map-seen/);
  assert.match(all, /Added 2027 tow notice `n2`/);
  assert.match(all, /Removed 2026 bus notice `n1`/);
  assert.match(all, /Added source `s2`/);
  assert.match(all, /Route `r`: unreviewed → \*\*developer-reviewed\*\*/);
  assert.match(all, /Route `r` retraced: 1 mi → 1.2 mi/);
  assert.match(all, /boxed-in streets: 0 → 3/);
});

test("dataDiff: a recheck alone is noted; no change is empty", () => {
  const p = (checked) => ({ parades: [{ id: "a", name: "A", city: "X", years: { 2027: { date: "2027-01-01", time: null, status: "reported", checked } } }], notices: [], sources: {} });
  assert.deepEqual(dataDiff(p("2026-11-01"), p("2026-11-01")), []);
  assert.deepEqual(dataDiff(p("2026-11-01"), p("2026-11-20")), ["**A** 2027: rechecked 2026-11-20"]);
});
