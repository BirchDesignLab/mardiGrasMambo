import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { displayModel, displayView, frontReading, quietForReload, nextLine, mergeStatuses } from "../lib/display.mjs";
import { paradeRows, parkingInfo } from "../lib/view-model.mjs";
import { run, series, notice, source } from "./fixtures/build.mjs";

const DASH = String.fromCharCode(0x2014);
const TODAY = "2027-02-06";
const TZ = "America/Chicago";
// Sat Feb 6 2027, 1:42 pm in Chicago.
const NOW = Date.parse("2027-02-06T19:42:00Z");
const config = { name: "Mardi Gras Mambo", origin: "https://example.test", timeZone: TZ, about: { maker: { text: "Made by Birch Design Lab", url: "https://example.test/" } } };

const parade = (id, name, place, runs, over = {}) => series({ id, name, place, usualTime: null, route: { status: "none", group: null, note: "" }, seasons: { 2027: { runs } }, ...over });
const data = () => ({
  sources: { city: source({ name: "City of Biloxi", kind: "city", url: "https://example.org/city" }), org: source({ name: "Krewe", kind: "organiser" }) },
  organisers: {},
  events: [
    parade("kings", "The King's Parade", "Biloxi", [run({ date: TODAY, time: "14:00", sources: ["org"] })]),
    parade("late", "Late Parade", "Gulfport", [run({ date: TODAY, time: "18:30", sources: ["org"] })]),
    parade("untimed", "Untimed Parade", "Pascagoula", [run({ date: TODAY, time: null, evidence: "reported", sources: ["org"] })]),
    parade("rained", "Rained Parade", "Ocean Springs", [run({ date: TODAY, time: "12:00", state: "cancelled", sources: ["org"] })]),
    parade("shifted", "Shifted Parade", "Pass Christian", [run({ date: TODAY, time: "16:00", state: "moved", movedFrom: "2027-02-01", sources: ["org"] })]),
    parade("other", "Other Day Parade", "Biloxi", [run({ date: "2027-02-07", time: "13:00", sources: ["org"] })]),
  ],
  notices: [
    notice({ id: "n-close", kind: "closure", events: ["kings"], time: "16:30", text: "Beach Boulevard closes.", sources: ["city"], checked: "2026-12-09" }),
  ],
});
const input = (over = {}) => {
  const d = data();
  return { region: { name: "the Coast", slug: "coast" }, data: d, season: "2027", today: TODAY, nowMs: NOW, timeZone: TZ, noticesFor: (row, season) => parkingInfo(d, row, season), routes: {}, live: {}, statuses: {}, updatedMs: NOW, noSignalSince: null, ...over };
};

test("today's runs in time order, then no time, then cancelled, with moved shown in words", () => {
  const m = displayModel(input());
  assert.deepEqual(m.runs.map((r) => r.id), ["kings", "shifted", "late", "untimed", "rained"]);
  assert.equal(m.regionName, "the Coast");
  assert.equal(m.dateText, "Sat, Feb 6, 2027");
  const kings = m.runs[0];
  assert.equal(kings.name, "The King's Parade");
  assert.equal(kings.place, "Biloxi");
  assert.equal(kings.timeText, "2:00 pm");
  assert.equal(kings.label, "Confirmed");
  assert.equal(m.runs.find((r) => r.id === "rained").stateText, "Cancelled");
  assert.match(m.runs.find((r) => r.id === "shifted").stateText, /^Moved from /);
  assert.equal(m.runs.find((r) => r.id === "untimed").timeText, "Time not published");
  assert.equal(m.empty, null);
});

test("a posted closure time comes with its source, an older season says so", () => {
  const m = displayModel(input());
  assert.deepEqual(m.runs[0].closure, { text: "Streets close at 4:30 pm.", source: "City of Biloxi.", checked: "Checked Wed, Dec 9, 2026.", lead: "" });
  assert.equal(m.runs[1].closure, null);
  const d = data();
  d.notices = [notice({ id: "n-old", kind: "closure", season: "2026", events: ["kings"], time: "16:30", text: "Old.", sources: ["city"] })];
  const old = displayModel(input({ data: d, noticesFor: (row, season) => parkingInfo(d, row, season) }));
  assert.equal(old.runs[0].closure.lead, "From the 2026 season, not yet published for 2027:");
});

test("the newest closure with a time is the one shown", () => {
  const d = data();
  d.notices = [
    notice({ id: "a", kind: "closure", events: ["kings"], time: null, text: "No time.", sources: ["city"] }),
    notice({ id: "b", kind: "closure", events: ["kings"], time: "15:00", text: "Timed.", sources: ["city"] }),
  ];
  const m = displayModel(input({ data: d, noticesFor: (row, season) => parkingInfo(d, row, season) }));
  assert.equal(m.runs[0].closure.text, "Streets close at 3:00 pm.");
});

test("a status from a keyed hand shows with its source and age", () => {
  const statuses = { "kings@2027-02-06": { state: "delayed", note: "Floats are late", source: "City of Biloxi", at: new Date(NOW - 5 * 60000).toISOString() } };
  const m = displayModel(input({ statuses }));
  assert.equal(m.runs[0].banner.state, "delayed");
  assert.equal(m.runs[0].banner.text, 'Delayed. "Floats are late" From City of Biloxi, 5 minutes ago.');
  assert.equal(m.runs[1].banner, null);
});

test("a status too old to show is left out", () => {
  const statuses = { "kings@2027-02-06": { state: "delayed", note: "x", source: "City of Biloxi", at: new Date(NOW - 20 * 3600000).toISOString() } };
  assert.equal(displayModel(input({ statuses })).runs[0].banner, null);
});

test("the front reading: miles, count, age; one report is muted and unchecked", () => {
  const got = (front, extra = {}) => ({ answer: { front }, receivedAt: NOW, ...extra });
  const three = frontReading({ miles: 1.2, count: 3, age: 360, basis: "crowd" }, { receivedAt: NOW, nowMs: NOW });
  assert.deepEqual(three, { text: "Front about 1.2 miles along, 3 reports, 6 minutes ago.", muted: false, last: false });
  const one = frontReading({ miles: 1.2, count: 1, age: 360, basis: "single" }, { receivedAt: NOW, nowMs: NOW });
  assert.deepEqual(one, { text: "Front about 1.2 miles along, 1 report, not checked, 6 minutes ago.", muted: true, last: false });
  // Time since the answer arrived adds to its age.
  const later = frontReading({ miles: 1.2, count: 3, age: 360, basis: "crowd" }, { receivedAt: NOW - 4 * 60000, nowMs: NOW });
  assert.match(later.text, /10 minutes ago\.$/);
  // Under a mile is feet.
  assert.match(frontReading({ miles: 0.1, count: 2, age: 60, basis: "crowd" }, { receivedAt: NOW, nowMs: NOW }).text, /^Front about 550 feet along, 2 reports, 1 minute ago\.$/);
  const m = displayModel(input({ routes: { }, live: { "kings@2027-02-06": got({ miles: 1.2, count: 3, age: 360, basis: "crowd" }) } }));
  assert.equal(m.runs[0].reading.text, "Front about 1.2 miles along, 3 reports, 6 minutes ago.");
  assert.equal(m.runs[1].reading, null);
});

test("readings: trusted, older than 15 minutes, older than 45 minutes, a loop, none", () => {
  const at = { receivedAt: NOW, nowMs: NOW };
  assert.equal(frontReading({ miles: 1, count: 1, age: 120, basis: "trusted", label: "city" }, at).text, "From a city source. Front about 1 mile along, 2 minutes ago.");
  assert.equal(frontReading({ miles: 1, count: 1, age: 120, basis: "trusted", label: "city" }, at).muted, false);
  const aging = frontReading({ miles: 1.2, count: 3, age: 20 * 60, basis: "crowd" }, at);
  assert.equal(aging.text, "Front about 1.2 miles along, 3 reports, 20 minutes ago. It may have moved since.");
  const last = frontReading({ miles: 1.2, count: 3, age: 50 * 60, basis: "crowd" }, at);
  assert.deepEqual(last, { text: "Last report: front about 1.2 miles along, 3 reports, 50 minutes ago. It may have moved since.", muted: true, last: true });
  assert.equal(frontReading({ miles: 1.2, count: 3, age: 360, basis: "crowd" }, { ...at, loop: true }).text, "Front on this stretch, 3 reports, 6 minutes ago.");
  assert.equal(frontReading(null, at), null);
});

test("no parade today: the next one, counted in days", () => {
  const d = data();
  d.events = [parade("kings", "The King's Parade", "Biloxi", [run({ date: "2027-02-27", time: "14:00", sources: ["org"] })])];
  const m = displayModel(input({ data: d, today: "2027-02-04" }));
  assert.deepEqual(m.runs, []);
  assert.equal(m.empty, "No parades today. Next: Sat Feb 27, The King's Parade, in 23 days.");
  d.events = [parade("kings", "The King's Parade", "Biloxi", [run({ date: "2027-02-05", time: "14:00", sources: ["org"] })])];
  assert.equal(displayModel(input({ data: d, today: "2027-02-04" })).empty, "No parades today. Next: Fri Feb 5, The King's Parade, tomorrow.");
  assert.equal(displayModel(input({ data: d, today: "2027-03-01" })).empty, "No parades today. No more parades this season.");
  assert.equal(nextLine(null), "No more parades this season.");
});

test("signal: updated time, and no signal since the first failed read", () => {
  const ok = displayModel(input());
  assert.equal(ok.updatedText, "Updated 1:42 pm.");
  assert.equal(ok.noSignal, null);
  const bad = displayModel(input({ noSignalSince: NOW - 90 * 60000 }));
  assert.equal(bad.noSignal, "No signal since 12:12 pm. Showing what was last read.");
});

test("no clock time is computed: the model is a function of what it is given", () => {
  const text = readFileSync(new URL("../lib/display.mjs", import.meta.url), "utf8");
  assert.ok(!/Date\.now\(|new Date\(\)/.test(text));
  assert.deepEqual(displayModel(input()), displayModel(input()));
});

test("reload only when no run is near", () => {
  const rows = paradeRows(data(), "2027", TODAY);
  // 1:42 pm: the 2:00 pm parade is near.
  assert.equal(quietForReload({ rows, today: TODAY, nowMs: NOW, timeZone: TZ }), false);
  // 7:30 am: the first run is 6 hours off, but a run with no published time keeps the whole day busy.
  assert.equal(quietForReload({ rows, today: TODAY, nowMs: Date.parse("2027-02-06T13:30:00Z"), timeZone: TZ }), false);
  const timed = rows.filter((r) => typeof r.time === "string" && r.id !== "kings" && r.id !== "shifted");
  // Only the 6:30 pm run: quiet at 7:30 am (11 hours off), busy at 4:45 pm.
  assert.equal(quietForReload({ rows: timed.filter((r) => r.id === "late"), today: TODAY, nowMs: Date.parse("2027-02-06T13:30:00Z"), timeZone: TZ }), true);
  assert.equal(quietForReload({ rows: timed.filter((r) => r.id === "late"), today: TODAY, nowMs: Date.parse("2027-02-06T22:45:00Z"), timeZone: TZ }), false);
  assert.equal(quietForReload({ rows: [], today: TODAY, nowMs: NOW, timeZone: TZ }), true);
});

test("the view: a ticket per run, a code for each of up to three, the foot", () => {
  const html = displayView(displayModel(input()), config);
  assert.match(html, /<h1>the Coast<\/h1>/);
  assert.match(html, /Sat, Feb 6, 2027/);
  assert.equal((html.match(/data-run="/g) ?? []).length, 5);
  assert.match(html, /Streets close at 4:30 pm\./);
  assert.match(html, /City of Biloxi\./);
  assert.match(html, /Cancelled/);
  assert.match(html, /Check the source on the day\./);
  assert.match(html, /Updated 1:42 pm\./);
  assert.match(html, /Made by Birch Design Lab/);
  assert.match(html, /Mardi Gras Mambo/);
  // Five runs: one code for the region, none per run.
  assert.equal((html.match(/<svg/g) ?? []).length, 1);
  assert.match(html, /example\.test\/coast/);
});

test("up to three runs get a code each, to their own page", () => {
  const d = data();
  d.events = d.events.slice(0, 3);
  const html = displayView(displayModel(input({ data: d })), config);
  assert.equal((html.match(/<svg/g) ?? []).length, 3);
  assert.match(html, /example\.test\/p\/kings/);
});

test("no origin: no codes, and the view still reads", () => {
  const html = displayView(displayModel(input()), { ...config, origin: undefined });
  assert.equal((html.match(/<svg/g) ?? []).length, 0);
  assert.match(html, /Check the source on the day\./);
});

test("the view shows no signal, a muted reading and the empty day", () => {
  const live = { "kings@2027-02-06": { answer: { front: { miles: 1.2, count: 1, age: 60, basis: "single" } }, receivedAt: NOW } };
  const html = displayView(displayModel(input({ live, noSignalSince: NOW - 3600000 })), config);
  assert.match(html, /No signal since 12:42 pm\. Showing what was last read\./);
  assert.match(html, /<p class="note" data-reading>Front about 1\.2 miles along, 1 report, not checked/);
  const d = data();
  d.events = [parade("kings", "The King's Parade", "Biloxi", [run({ date: "2027-02-27", time: "14:00", sources: ["org"] })])];
  const empty = displayView(displayModel(input({ data: d, today: "2027-02-04" })), config);
  assert.match(empty, /No parades today\. Next: Sat Feb 27, The King&#39;s Parade, in 23 days\./);
});

test("names are escaped and no public copy carries an em dash", () => {
  const d = data();
  d.events[0].name = "<b>X</b> & Y";
  const html = displayView(displayModel(input({ data: d })), config);
  assert.ok(!html.includes("<b>X</b>"));
  assert.match(html, /&lt;b&gt;X&lt;\/b&gt; &amp; Y/);
  assert.ok(!html.includes(DASH));
  assert.ok(!readFileSync(new URL("../lib/display.mjs", import.meta.url), "utf8").includes(DASH));
});

test("a live read's status wins for its run, and one with none takes the list's away", () => {
  const listed = { "a@2027-02-06": { state: "delayed", source: "S", at: "2027-02-06T19:00:00Z" }, "b@2027-02-06": { state: "delayed", source: "S", at: "2027-02-06T19:00:00Z" } };
  const rolled = { state: "rolled", source: "T", at: "2027-02-06T19:30:00Z" };
  const merged = mergeStatuses(listed, { "a@2027-02-06": { answer: { status: rolled } }, "b@2027-02-06": { answer: { status: null } }, "c@2027-02-06": { answer: null } });
  assert.deepEqual(merged, { "a@2027-02-06": rolled });
  assert.equal(Object.keys(listed).length, 2);
});
