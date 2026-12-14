import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flat } from "../lib/data-files.mjs";
import { previewJobs } from "../lib/previews.mjs";
import { edition, model, region, run, series } from "./fixtures/build.mjs";

const cssUrl = new URL("../dist/app.css?test=1&fonts=1", import.meta.url).href;
const line = (coordinates) => ({ geometry: { type: "LineString", coordinates } });

function inputs(events = false) {
  const data = flat(model({
    edition: edition({ name: "Parades & More", tagline: "All <together>" }),
    regions: [
      region({ name: "Bay & Coast", title: "Around <Bay>", slug: "bay" }),
      region({ id: "b", name: "Hills" }),
      region({ id: "c", name: "Valley" }),
    ],
    events: [
      series({ name: "Roll <fast>", place: "A & B", was: ["old"], route: { group: "north" },
        seasons: { 2027: { runs: [run(), run({ date: "2027-02-07" })], route: { group: "east" } } } }),
      series({ id: "shared", route: { group: "east" } }),
      series({ id: "other", route: { group: "north" } }),
      series({ id: "words", region: "b", retired: { since: "2028" } }),
      series({ id: "civil", region: "c", calendar: "civil" }),
      series({ id: "festival", kind: "festival", route: { group: "west" } }),
    ],
  }));
  const routes = {
    east: line([[0, 0], [1, 0]]),
    north: line([[0, 0], [0, 1]]),
    west: line([[1, 0], [0, 0]]),
  };
  return { data, config: data.edition, routes, flags: { events }, cssUrl };
}

const pictures = () => Object.fromEntries(previewJobs(inputs()).map(({ path, html }) => [path, html]));

test("one preview per site, populated region and visible series, including retired series", () => {
  const paths = ["og/site.png", "og/r/r.png", "og/r/b.png", "og/p/p1.png", "og/p/shared.png", "og/p/other.png", "og/p/words.png"];
  assert.deepEqual(previewJobs(inputs()).map((job) => job.path).sort(), paths.sort());
  assert.deepEqual(previewJobs(inputs(true)).map((job) => job.path).sort(),
    [...paths, "og/r/c.png", "og/p/civil.png", "og/p/festival.png"].sort());
});

test("every picture fits the frame and uses only the local stylesheet and its classes", () => {
  const css = readFileSync(new URL("../site/app.css", import.meta.url), "utf8");
  const classes = new Set([...css.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]));
  const jobs = previewJobs(inputs(true));
  assert.ok(jobs.length);
  for (const { path, html } of jobs) {
    assert.match(html, /width:\s*1200px/);
    assert.match(html, /height:\s*630px/);
    assert.ok(html.includes(`href="${cssUrl.replace("&", "&amp;")}"`), path);
    assert.doesNotMatch(html, /https?:\/\/|<script|@import|url\(/i);
    assert.match(html, /class="band\b/);
    for (const [, list] of html.matchAll(/class="([^"]+)"/g)) {
      for (const name of list.split(/\s+/)) assert.ok(classes.has(name), `${path} uses .${name}`);
    }
    assert.doesNotMatch(html.replace(/<[^>]+>/g, ""), /202[678]|Feb|Nov|12:00|Confirmed|Expected/);
  }
});

test("the stylesheet cannot require a network connection", () => {
  assert.throws(() => previewJobs({ ...inputs(), cssUrl: "https://example.org/app.css" }), /file:/);
});

test("the site band carries the name and tagline, with all three region names", () => {
  const html = pictures()["og/site.png"];
  assert.match(html, /<h1>Parades &amp; More<\/h1>/);
  assert.match(html, /All &lt;together&gt;/);
  assert.match(html, /Bay &amp; Coast.*Hills.*Valley/s);
  assert.doesNotMatch(html, /<svg/);
});

test("the parade band escapes name and place and gives the site its own subline even without a line", () => {
  const jobs = pictures();
  const html = jobs["og/p/p1.png"];
  assert.match(html, /class="band p-hero"/);
  assert.match(html, /<h1>Roll &lt;fast&gt;<\/h1>/);
  assert.match(html, /class="where"><span>A &amp; B<\/span>/);
  for (const path of ["og/p/p1.png", "og/p/words.png", "og/r/b.png"]) {
    assert.match(jobs[path], /class="sub">Parades &amp; More<\/p>/);
  }
  assert.doesNotMatch(jobs["og/p/words.png"], /<svg/);
  assert.doesNotMatch(jobs["og/r/b.png"], /<svg/);
});

test("the season's route is projected with the map line and both endpoint marks", () => {
  const html = pictures()["og/p/p1.png"];
  assert.match(html, /stroke="var\(--m-route\)"/);
  const [, x, y, end] = html.match(/points="([\d.]+),([\d.]+) ([\d.]+),\2"/);
  assert.ok(Number(end) > Number(x) + 1);
  const [, cx, cy] = html.match(/<circle cx="([\d.]+)" cy="([\d.]+)"[^>]*fill="var\(--m-start\)"/);
  assert.deepEqual([cx, cy], [x, y]);
  const [, left, top, size] = html.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"[^>]*fill="var\(--m-end\)"/);
  assert.equal(Number(left) + size / 2, Number(end));
  assert.equal(Number(top) + size / 2, Number(y));
});

test("the region shows its title, the site and each visible route group once", () => {
  const html = pictures()["og/r/r.png"];
  assert.match(html, /<h1>Around &lt;Bay&gt;<\/h1>/);
  assert.match(html, /class="sub">Parades &amp; More<\/p>/);
  assert.equal(html.match(/<polyline/g).length, 2);
  assert.equal(html.match(/var\(--m-start\)/g).length, 2);
  assert.equal(html.match(/var\(--m-end\)/g).length, 2);
});

for (const group of [null, undefined]) {
  test(`a missing group cannot borrow another region's "${group}" route`, () => {
    const data = flat(model({
      regions: [region(), region({ id: "b" })],
      events: [
        series({ route: { group } }),
        series({ id: "traced", region: "b", route: { group: String(group) } }),
      ],
    }));
    const routes = { [String(group)]: line([[0, 0], [1, 0]]) };
    const jobs = previewJobs({ data, config: data.edition, routes, flags: { events: false }, cssUrl });
    const counts = Object.fromEntries(jobs.map(({ path, html }) => [path, [...html.matchAll(/<polyline/g)].length]));
    assert.deepEqual(counts, {
      "og/site.png": 0,
      "og/p/p1.png": 0,
      "og/r/r.png": 0,
      "og/p/traced.png": 1,
      "og/r/b.png": 1,
    });
  });
}
