import test from "node:test";
import assert from "node:assert/strict";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { weekendOf, weekendRows, embedPage, embedFiles } from "../lib/embed.mjs";
import { formatTime } from "../lib/view-model.mjs";
import { savedNote, weekendList } from "../site/embed.mjs";

const zone = "America/Chicago";
const region = { id: "ms-coast", slug: "coast", name: "Bay & Coast" };
const config = { origin: "https://example.org", timeZone: zone, name: "Calendar" };
const weekend = { from: "2027-01-01", to: "2027-01-03" };

test("Monday through Sunday use the same Friday across the year boundary in local time", () => {
  for (const day of ["2026-12-28", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"])
    assert.deepEqual(weekendOf(day, zone), weekend);
  assert.deepEqual(weekendOf(Date.parse("2027-01-04T05:59:00Z"), zone), weekend);
  assert.equal(weekendOf(Date.parse("2027-01-04T06:00:00Z"), zone).from, "2027-01-08");
});

test("dated feed rows sort by day and time and keep evidence and changed states", () => {
  const fact = { date: weekend.from, evidence: "reported", time: "13:05", state: "scheduled",
    sources: [{ name: "City", url: config.origin }], checked: "2026-12-15" };
  const event = { id: "bay", name: "Bay", place: "Port", kind: "parade", occurrences: [
    { ...fact, date: weekend.to, state: "cancelled" }, { ...fact, time: null },
    { ...fact, timeIsUsual: true, state: "moved", movedFrom: "2026-12-31" },
    { ...fact, state: "postponed", date: null, movedFrom: weekend.to, time: null },
    { ...fact, date: "2027-01-04" }, { ...fact, date: null, state: "not-held" }] };
  const rows = weekendRows([event, { ...event, kind: "concert" }], weekend.from, weekend.to);
  assert.deepEqual(rows.map(r => r.state), ["moved", "scheduled", "cancelled", "postponed"]);
  assert.equal(rows[0].timeLabel, formatTime(fact.time) + " (usual time)");
  assert.equal(rows[0].statusLabel, "Expected");
  for (const key of ["sources", "checked", "evidence"]) assert.deepEqual(rows[0][key], fact[key]);
  assert.equal(rows[1].timeLabel, formatTime(null));
});

test("an empty weekend points only to a later rolling date", () => {
  const event = { kind: "parade", occurrences: [
    { state: "cancelled", date: "2027-01-04" },
    { state: "postponed", movedFrom: "2027-01-05" },
    { state: "moved", date: "2027-01-06", movedFrom: "2027-01-02" }] };
  const { rows, next } = weekendList([event], weekend);
  assert.deepEqual(rows, []);
  assert.equal(next.date, "2027-01-06");
  assert.deepEqual(weekendList([], weekend), { rows: [], next: null });
});

test("an independent frame and a copyable snippet with escaped names", () => {
  const html = embedPage({ region, config });
  assert.match(html, /Parades this weekend in Bay &amp; Coast/);
  assert.match(html, /<noscript>.*href="\/coast\/"/);
  assert.match(html, /Full list, routes and parking: Calendar/);
  assert.match(html, /Made by Birch Design Lab/);
  assert.match(html, /Check the source on the day\./);
  assert.match(html, /feed\/v1\/ms-coast\/events.json/);
  const help = embedFiles({ regions: { coast: region }, edition: config })["embed/index.html"];
  assert.match(help, /&lt;iframe.*https:\/\/example.org\/embed\/coast\/weekend\/.*100%.*420.*lazy.*&lt;\/iframe&gt;/);
  assert.match(help, /Bay &amp;amp; Coast/);
});

test("embed flag alone writes a frame per region with the feed credit and no phone state", () => {
  const inputs = readBuildInputs(".");
  const build = embed => planBuild({ ...inputs, flags: { events: false, embed }, builtIso: "2026-12-16T12:00:00Z" }).files;
  assert.ok(![...build(false).keys()].some(k => k.startsWith("embed/")));
  const files = build(true);
  const [root, frame] = files.get("_headers").split("/embed/*");
  assert.match(root, /frame-ancestors 'none'/);
  assert.match(frame, /! Content-Security-Policy\s+Content-Security-Policy: .*frame-ancestors https:/);
  assert.equal(frame.match(/frame-ancestors/g).length, 1);
  for (const { path: slug, id } of Object.values(inputs.model.regions)) {
    const html = files.get(`embed/${slug}/weekend/index.html`);
    assert.ok(html.includes(JSON.parse(files.get(`feed/v1/${id}/events.json`)).attribution));
    assert.match(html, /target="_blank" rel="noopener"/);
  }
  const js = files.get("embed/weekend.mjs");
  assert.doesNotMatch(js, /localStorage|sessionStorage|cookie|serviceWorker|innerHTML/);
  assert.match(js, /credentials: "omit"/);
});

test("a saved list says when it was saved, in local time, and a fresh one says nothing", () => {
  assert.match(savedNote("2027-02-06T18:05:00.000Z", zone), /^No signal\. This list was saved Feb 6, 2027, 12:05\sPM\. Changes since then are not shown\.$/);
  for (const none of [null, "", "soon"]) assert.equal(savedNote(none, zone), null);
});
