import { test } from "node:test";
import assert from "node:assert/strict";
import { paradeRows, dayInfo, dayCounts } from "../lib/view-model.mjs";
import { run, series } from "./fixtures/build.mjs";

function parade(id, place, date, time, over = {}) {
  return series({
    id, name: `P ${id}`, region: "r", place, counties: ["Harrison"], organiser: "krewe-x",
    tags: ["day"], slot: { type: "offset", days: -10 }, usualTime: null, follows: null,
    route: { status: "text", group: null, note: "" },
    seasons: { "2027": { runs: [run({ date, time, evidence: "confirmed", sources: ["s1"], checked: "2026-11-02" })] } }, ...over,
  });
}
const data = {
  sources: { s1: { name: "Src", url: "https://example.org/1" } },
  organisers: { "krewe-x": { name: "Krewe X" } },
  events: [
    parade("late", "Gulfport", "2027-01-30", "18:30"),
    parade("early", "Biloxi", "2027-01-30", "11:00"),
    parade("mid", "Biloxi", "2027-01-30", "14:00"),
    parade("zed", "Pascagoula", "2027-01-30", null),
    parade("abe", "Bay St. Louis", "2027-01-30", null),
    parade("solo", "Pass Christian", "2027-01-31", "12:00"),
  ],
};
const rows = paradeRows(data, "2027", "2026-11-23");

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

// ---- Double-header check ----
import { doubleHeader, defaultPair } from "../lib/view-model.mjs";
import { pairBlock } from "../lib/views.mjs";

const EM = String.fromCharCode(0x2014);
const drive = { pairs: { "Biloxi|Gulfport": { miles: 23.1, minutes: 35 }, "Bay St. Louis|Biloxi": { miles: 28.8, minutes: 40 } } };
const row = (id) => rows.find((r) => r.id === id);

test("doubleHeader: earlier first in either order, gap, drive line", () => {
  const a = doubleHeader(row("late"), row("early"), drive);
  const b = doubleHeader(row("early"), row("late"), drive);
  assert.deepEqual(a, b);
  assert.equal(a.first.name, "P early");
  assert.equal(a.first.town, "Biloxi");
  assert.equal(a.first.timeText, "11:00 am");
  assert.equal(a.first.statusLabel, "Confirmed");
  assert.equal(a.second.town, "Gulfport");
  assert.equal(a.gapText, "7 hours 30 minutes between roll times");
  assert.equal(a.sameTown, false);
  assert.equal(a.driveText, "About 23.1 miles, about 35 minutes by car with no traffic. An estimate: parade-day traffic, closed streets and parking take longer.");
  assert.deepEqual(Object.keys(a).sort(), ["driveText", "first", "gapText", "sameTown", "second"]);
});

test("doubleHeader: gap wording", () => {
  const at = (t) => ({ ...row("early"), id: "t", time: t, city: "Biloxi" });
  const gap = (t1, t2) => doubleHeader(at(t1), at(t2), drive).gapText;
  assert.equal(gap("11:00", "13:00"), "2 hours between roll times");
  assert.equal(gap("11:00", "12:00"), "1 hour between roll times");
  assert.equal(gap("11:00", "11:45"), "45 minutes between roll times");
  assert.equal(gap("11:00", "12:05"), "1 hour 5 minutes between roll times");
  assert.equal(gap("11:00", "11:01"), "1 minute between roll times");
});

test("doubleHeader: no time, same town, no table entry", () => {
  const n = doubleHeader(row("zed"), row("early"), drive);
  assert.equal(n.first.name, "P early");
  assert.equal(n.gapText, null);
  assert.equal(n.driveText, null); // Biloxi to Pascagoula is not in the table
  const same = doubleHeader(row("early"), row("mid"), drive);
  assert.equal(same.sameTown, true);
  assert.equal(same.driveText, null);
  assert.equal(same.gapText, "3 hours between roll times");
  assert.equal(doubleHeader(row("early"), row("late"), null).driveText, null);
  assert.equal(doubleHeader(row("early"), row("late"), undefined).gapText, "7 hours 30 minutes between roll times");
});

test("doubleHeader: a city written 'A and B' uses A; no judging words", () => {
  const both = { ...row("late"), city: "Biloxi and Ocean Springs" };
  const r = doubleHeader(row("early"), both, drive);
  assert.equal(r.sameTown, true);
  const text = JSON.stringify(doubleHeader(row("early"), row("late"), drive));
  assert.doesNotMatch(text, /\b(can|cannot|enough|possible|impossible|tight|easy|make it|both)\b/i);
});

test("defaultPair", () => {
  const d = dayInfo(rows, "2027-01-30");
  assert.deepEqual(defaultPair(d).map((r) => r.id), ["early", "late"]); // mid is in early's town
  const sameTowns = dayInfo(rows.filter((r) => r.city === "Biloxi"), "2027-01-30");
  assert.deepEqual(defaultPair(sameTowns).map((r) => r.id), ["early", "mid"]);
  assert.equal(defaultPair(dayInfo(rows, "2027-01-31")), null);
  assert.equal(defaultPair(dayInfo(rows, "2027-03-01")), null);
  const oneTimed = dayInfo(rows.filter((r) => ["early", "zed", "abe"].includes(r.id)), "2027-01-30");
  assert.equal(defaultPair(oneTimed), null);
});

test("pairBlock: heading, selects, result, notes, escaping", () => {
  const d = dayInfo(rows, "2027-01-30");
  const result = doubleHeader(row("early"), row("late"), drive);
  const h = pairBlock({ day: d, pair: ["early", "late"], result });
  assert.match(h, /<h2>Two parades in one day<\/h2>/);
  assert.equal((h.match(/<select/g) ?? []).length, 2);
  assert.match(h, /<option value="early" selected>/);
  assert.match(h, /<option value="late" selected>/);
  assert.match(h, /data-form="pair"/);
  assert.match(h, /11:00 am/);
  assert.match(h, /Gulfport/);
  assert.match(h, /7 hours 30 minutes between roll times/);
  assert.match(h, /An estimate: parade-day traffic/);
  assert.match(h, /Only the roll times are known\. How long each parade takes to pass is not\./);
  assert.match(h, /Confirmed/);
  assert.ok(!h.includes(EM));
  const same = pairBlock({ day: d, pair: ["early", "mid"], result: doubleHeader(row("early"), row("mid"), drive) });
  assert.match(same, /Both are in Biloxi\./);
  assert.doesNotMatch(same, /by car/);
});

test("pairBlock: not busy or no result gives nothing; values are escaped", () => {
  assert.equal(pairBlock({ day: dayInfo(rows, "2027-01-31"), pair: null, result: null }), "");
  const evil = { ...parade("ev", 'X <b>"q"</b>', "2027-01-30", "12:00"), name: 'N <i>"q"</i>' };
  const r2 = paradeRows({ ...data, events: [...data.events, evil] }, "2027", "2026-11-23");
  const d = dayInfo(r2, "2027-01-30");
  const ev = r2.find((r) => r.id === "ev");
  const h = pairBlock({ day: d, pair: ["early", "ev"], result: doubleHeader(r2.find((r) => r.id === "early"), ev, drive) });
  assert.ok(!h.includes("<i>") && !h.includes("<b>"));
  assert.match(h, /&lt;i&gt;&quot;q&quot;&lt;\/i&gt;/);
});

test("pairBlock: usual times are marked, and a gap between two of them says so", () => {
  const d = dayInfo(rows, "2027-01-30");
  const usual = (id) => ({ ...row(id), timeIsUsual: true });
  const both = pairBlock({ day: d, pair: ["early", "late"], result: doubleHeader(usual("early"), usual("late"), drive) });
  assert.equal((both.match(/<small>usual time<\/small>/g) ?? []).length, 2);
  assert.match(both, /<p class="note">Both are usual times, not published for 2027\.<\/p>/);
  const one = pairBlock({ day: d, pair: ["early", "late"], result: doubleHeader(usual("early"), row("late"), drive) });
  assert.equal((one.match(/<small>usual time<\/small>/g) ?? []).length, 1);
  assert.doesNotMatch(one, /Both are usual times/);
  const none = pairBlock({ day: d, pair: ["early", "late"], result: doubleHeader(row("early"), row("late"), drive) });
  assert.doesNotMatch(none, /usual time/);
});

import { dayView } from "../lib/views.mjs";

test("dayView: a late parade's timeline shows its own times, and one roll time gives no NaN", () => {
  const late = paradeRows({ ...data, events: [parade("l1", "Biloxi", "2027-02-06", "21:00"), parade("l2", "Gulfport", "2027-02-06", "23:30")] }, "2027", "2026-11-23");
  const html = dayView({ day: dayInfo(late, "2027-02-06"), config: { name: "N" } });
  assert.ok(html.includes("9:00 pm") && html.includes("11:30 pm"));
  const one = dayView({ day: dayInfo(late.slice(0, 1), "2027-02-06"), config: { name: "N" } });
  assert.ok(!html.includes("NaN") && !one.includes("NaN"));
});

test("a cancelled row is off the day: not counted, not paired, listed apart", () => {
  const off = paradeRows({ ...data, events: data.events.map((p) => (p.id === "early" ? { ...p, seasons: { "2027": { runs: [run({ date: "2027-01-30", time: "11:00", state: "cancelled", sources: ["s1"] })] } } } : p)) }, "2027", "2026-11-23");
  assert.deepEqual(dayCounts(off), { "2027-01-30": 4, "2027-01-31": 1 });
  const d = dayInfo(off, "2027-01-30");
  assert.equal(d.count, 4);
  assert.deepEqual(d.off.map((r) => r.id), ["early"]);
  assert.deepEqual(d.timed.map((r) => r.id), ["mid", "late"]);
  assert.deepEqual(defaultPair(d).map((r) => r.id), ["mid", "late"]);
  assert.equal(Object.hasOwn(dayInfo(rows, "2027-01-30"), "off"), false);
});
