// Tests for the smaller findings from the review of the Step 1 screens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonRows, daysBetween } from "../lib/season.mjs";
import { paradeRows } from "../lib/view-model.mjs";
import { currentSeason } from "../lib/occurrences.mjs";
import { installHint } from "../lib/offline.mjs";
import { listView, paradeView } from "../lib/views.mjs";
import { BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { frozenModel } from "./fixtures/model.mjs";
import { run, series } from "./fixtures/build.mjs";

const frozen = frozenModel();
const BT = String.fromCharCode(96);

const parade = (over = {}) => series({ id: "a", name: "A", place: "C", counties: [], usualTime: "13:00", seasons: {}, ...over });
// One written run in 2027.
const in2027 = (over) => ({ 2027: { runs: [run({ date: "2027-02-06", sources: ["s"], checked: "2026-11-23", ...over })] } });

test("daysBetween is one function, shared", () => {
  assert.equal(daysBetween("2027-02-06", "2027-02-09"), 3);
  assert.equal(daysBetween("2027-02-09", "2027-02-06"), -3);
  assert.ok(!readFileSync(new URL("../lib/view-model.mjs", import.meta.url), "utf8").includes("function daysBetween"));
});

test("currentSeason: with no series it is today's year", () => {
  assert.equal(currentSeason([], "2030-06-01"), "2030");
});

test("a confirmed date with no published time shows the usual time, marked as usual", () => {
  const data = {
    sources: { s: { name: "S", url: "https://example.test/s" } },
    organisers: {},
    events: [parade({ seasons: in2027({ time: null }) })],
  };
  const [raw] = seasonRows(data, "2027");
  assert.equal(raw.time, "13:00");
  assert.equal(raw.timeIsUsual, true);
  const [row] = paradeRows(data, "2027", "2027-01-01");
  assert.equal(row.timeText, "1:00 pm");
  assert.equal(row.timeIsUsual, true);
});

test("a published time is never marked usual; a reported date with no time stays without one", () => {
  const data = {
    sources: { s: { name: "S", url: "https://example.test/s" } },
    organisers: {},
    events: [
      parade({ id: "p", seasons: in2027({ time: "14:00" }) }),
      parade({ id: "q", seasons: in2027({ time: null, evidence: "reported" }) }),
    ],
  };
  const rows = paradeRows(data, "2027", "2027-01-01");
  assert.equal(rows.find((r) => r.id === "p").timeIsUsual, false);
  const q = rows.find((r) => r.id === "q");
  assert.equal(q.timeText, "Time not published (historically 1:00 pm)");
  assert.equal(q.historicTimeText, "1:00 pm");
  assert.equal(q.timeIsUsual, false);
});

test("a source id the data does not define is left out of the links", () => {
  const data = {
    sources: { s: { name: "S", url: "https://example.test/s" } },
    organisers: {},
    events: [parade({ seasons: in2027({ time: "14:00", sources: ["nope", "s"] }) })],
  };
  const [row] = paradeRows(data, "2027", "2027-01-01");
  assert.deepEqual(row.sourceLinks, [{ name: "S", url: "https://example.test/s" }]);
});

test("a real expected 2027 row carries last season's date, label and sources", () => {
  const row = paradeRows(frozen, "2027", "2026-11-23").find((r) => r.id === "moss-point-kings");
  assert.equal(row.status, "expected");
  assert.equal(row.lastSeason.year, 2026);
  assert.equal(row.lastSeason.dateText, "Sat, Jan 3, 2026");
  assert.equal(row.lastSeason.statusLabel, "Expected");
  assert.ok(row.lastSeason.sourceLinks.length > 0);
  assert.equal(row.lastSeason.checkedText, "Wed, Dec 9, 2026");
});

test("listView shows each row's date and how far off it is", () => {
  const rows = paradeRows(frozen, "2027", "2026-11-23").slice(0, 3);
  const h = listView({ rows, cities: [], tags: [], filters: {}, year: 2027, config: { name: "N" } });
  for (const r of rows) {
    // each day's heading gives the date; the year is in the list's h1
    assert.ok(h.includes(`<h2>${r.shortDateText}</h2>`), r.dateText);
    assert.ok(r.dateText.startsWith(r.shortDateText) && h.includes("2027</h1>"), r.dateText);
    assert.ok(h.includes(r.whenText), r.whenText);
  }
});

test("paradeView: the calendar control is a button, and a bad spot is not shown", () => {
  const row = paradeRows(frozen, "2027", "2026-11-23")[0];
  const info = { kind: "none", heading: "Route", lines: [], legs: [], lengthText: null };
  const h = paradeView({ row, routeInfo: info, config: { name: "N", corrections: null }, spot: { lat: NaN, lon: "x" } });
  assert.match(h, /<button type="button" data-action="calendar">Add to calendar<\/button>/);
  assert.ok(!h.includes('href="#"'));
  assert.ok(!h.includes("NaN"));
  assert.ok(!h.includes("Someone shared a spot"));
});

test("paradeView: a map block only when a legend is given for a route line", () => {
  const row = paradeRows(frozen, "2027", "2026-11-23")[0];
  const line = { kind: "line", heading: "Route", lines: ["x"], legs: [], lengthText: "1.00 miles" };
  const none = { kind: "none", heading: "Route", lines: [], legs: [], lengthText: null };
  const config = { name: "N", corrections: null };
  const withMap = paradeView({ row, routeInfo: line, config, spot: null, mapLegend: "LEGEND <b>" });
  assert.match(withMap, /data-map-block/);
  assert.match(withMap, /LEGEND &lt;b&gt;/);
  assert.match(withMap, /data-action="locate"/);
  assert.ok(!paradeView({ row, routeInfo: line, config, spot: null }).includes("data-map-block"));
  assert.ok(!paradeView({ row, routeInfo: none, config, spot: null, mapLegend: "L" }).includes("data-map-block"));
});

const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const CHROME_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.0.0 Mobile/15E148 Safari/604.1";
const FIREFOX_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/125.0 Mobile/15E148 Safari/605.1.15";
const IN_APP_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

test("installHint: Safari only, and a recent iPad that calls itself a Macintosh", () => {
  assert.equal(installHint({ userAgent: SAFARI_IPHONE, standalone: false }), "ios");
  assert.equal(installHint({ userAgent: CHROME_IPHONE, standalone: false }), null);
  assert.equal(installHint({ userAgent: FIREFOX_IPHONE, standalone: false }), null);
  assert.equal(installHint({ userAgent: IN_APP_IPHONE, standalone: false }), null);
  assert.equal(installHint({ userAgent: MAC_SAFARI, standalone: false, touchPoints: 5 }), "ios");
  assert.equal(installHint({ userAgent: MAC_SAFARI, standalone: false, touchPoints: 0 }), null);
  assert.equal(installHint({ userAgent: MAC_SAFARI, standalone: true, touchPoints: 5 }), null);
});

function buildInput() {
  return {
    siteFiles: {
      "index.html": "<!doctype html><title>{{name}}</title><p>{{tagline}}</p>",
      "app.css": "", "app.mjs": "", "icon.svg": "<svg/>",
      "sw.js": "const V = /*VERSION*/; const P = /*PREFIX*/;",
      "manifest.webmanifest": JSON.stringify({ name: "Left in the base file", short_name: "Old", start_url: "./" }),
    },
    libFiles: Object.fromEntries(BROWSER_LIBS.map((n) => [n, "export {};\n"])),
    model: { regions: {}, events: [], notices: [], sources: {}, organisers: {} }, routeFeatures: {},
    edition: { name: "Parade Day", tagline: "t", origin: null, corrections: null, timeZone: "America/Chicago", storagePrefix: "mambo-" },
    builtIso: "2026-11-23T00:00:00.000Z",
  };
}

test("build: the site config names the page even if the manifest base file has a name", () => {
  const m = JSON.parse(planBuild(buildInput()).files.get("manifest.webmanifest"));
  assert.equal(m.name, "Parade Day");
  assert.equal(m.short_name, "Parade Day");
  assert.equal(m.start_url, "./");
});

test("build: an import written with a backtick is caught", () => {
  const i = buildInput();
  i.libFiles["links.mjs"] = `const fs = await import(${BT}node:fs${BT});\n`;
  assert.throws(() => planBuild(i), /imports node:fs/);
});

test("build: a missing lib file is named", () => {
  const i = buildInput();
  delete i.libFiles["ics.mjs"];
  assert.throws(() => planBuild(i), /lib\/ics\.mjs is missing/);
});

test("worker: every saved file is asked for fresh from the network", () => {
  const sw = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
  assert.match(sw, /fetch\(new URL\(path, BASE\), \{ cache: "reload" \}\)/);
  assert.match(sw, /fetch\(new URL\("build\.json", BASE\), \{ cache: "reload" \}\)/);
  assert.ok(!/\.addAll\(|cache\.add\(/.test(sw), "every file goes through the hash-checked download");
});

test("page glue: the first screen failing to draw is caught, and Reload waits for the new copy", () => {
  const app = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8");
  assert.match(app, /load\(\)\.then\([^]*?\)\.catch\(/);
  assert.match(app, /"reload"\) \{ reloadWhenReady\(\); return; \}/);
  assert.ok(!app.includes("#/p/${"), "share links come from paradeHash");
  assert.match(app, /onFilter\(form, e\.target\)/);
});
