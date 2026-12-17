import test from "node:test";
import assert from "node:assert/strict";
import { frozenModel } from "./fixtures/model.mjs";
import { townSheets, broadsidePage, placeKey } from "../lib/broadside.mjs";

const model = frozenModel();
const config = model.edition;
const SEASON = "2026";
const TODAY = "2026-12-10";
const regionOf = (id) => model.regions[id];
const sheetsFor = (id, extra = {}) => townSheets({ region: regionOf(id), events: model.events, sources: model.sources, season: SEASON, today: TODAY, ...extra });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");

// One series with its runs written out, for the cases the frozen data lacks.
const series = (id, name, place, runs, extra = {}) => ({
  id, was: [], kind: "parade", shape: "route", calendar: "carnival", name, region: "ms-coast", place, counties: [], organiser: null,
  tags: [], slot: { type: "nth-weekday", month: 1, n: 1, weekday: "sat" }, usualTime: "14:00", route: { status: "none", group: null, note: "" },
  follows: null, retired: null, seasons: { 2026: { runs } }, ...extra,
});
const run = (date, time, evidence, checked, sources = ["wlox-2026"], extra = {}) => ({ date, time, evidence, sources, checked, ...extra });
const mini = (events) => townSheets({ region: { ...regionOf("ms-coast"), places: ["Biloxi", "Gulfport"] }, events, sources: model.sources, season: SEASON, today: TODAY });

test("keys come from the place name, are stable, and never collide inside or across regions", () => {
  assert.equal(placeKey("D'Iberville and St. Martin"), "diberville-and-st-martin");
  assert.equal(placeKey("Bay St. Louis"), "bay-st-louis");
  assert.equal(placeKey("Bay St. Louis"), placeKey("Bay St. Louis"));
  assert.match(placeKey("Baton Rouge"), /^[a-z][a-z0-9-]*$/);
  const seen = new Map();
  for (const region of Object.values(model.regions)) {
    const keys = new Set();
    for (const place of region.places) {
      const k = placeKey(place);
      assert.match(k, /^[a-z][a-z0-9-]*$/, place);
      assert.ok(!keys.has(k), `${region.id}: ${place} repeats a key`);
      keys.add(k);
    }
    seen.set(region.id, keys);
  }
});

test("every region's places on disk have distinct keys", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  for (const dir of readdirSync("data/regions")) {
    const places = JSON.parse(readFileSync(`data/regions/${dir}/region.json`, "utf8")).places;
    assert.equal(new Set(places.map(placeKey)).size, places.length, dir);
    assert.ok(places.map(placeKey).every((k) => /^[a-z][a-z0-9-]*$/.test(k)), dir);
  }
});

test("a town's runs are sorted by date then time, with the parade page's wording", () => {
  const sheets = mini([
    series("b", "Late", "Biloxi", [run("2026-01-10", "18:00", "confirmed", "2026-12-09")]),
    series("a", "Early", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09")]),
    series("c", "First", "Biloxi", [run("2026-01-02", "10:00", "reported", "2026-12-08")]),
    series("d", "Gulf", "Gulfport", [run("2026-01-17", null, "confirmed", "2026-12-09")]),
  ]);
  assert.deepEqual(sheets.map((s) => s.place), ["Biloxi", "Gulfport"]);
  const [biloxi, gulf] = sheets;
  assert.deepEqual(biloxi.rows.map((r) => r.name), ["First", "Early", "Late"]);
  assert.equal(biloxi.rows[0].dateText, "Fri Jan 2");
  assert.equal(biloxi.rows[1].timeText, "2:00 pm");
  assert.equal(biloxi.rows[1].timeLabel, null);
  assert.equal(gulf.rows[0].timeText, "2:00 pm");
  assert.equal(gulf.rows[0].timeLabel, "usual time");
  assert.equal(biloxi.key, "biloxi");
});

test("a reported date with no time says when it has rolled before", () => {
  const [s] = mini([series("a", "Plain", "Biloxi", [run("2026-01-10", null, "reported", "2026-12-09")])]);
  assert.equal(s.rows[0].timeText, "Time not published (historically 2:00 pm)");
  assert.equal(s.rows[0].evidence, "expected");
});

test("cancelled and moved runs say so in words", () => {
  const [s] = mini([
    series("a", "Gone", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09", ["wlox-2026"], { state: "cancelled" })]),
    series("b", "Shifted", "Biloxi", [run("2026-02-13", "14:00", "confirmed", "2026-12-09", ["wlox-2026"], { state: "moved", movedFrom: "2026-02-06" })]),
  ]);
  const gone = s.rows.find((r) => r.name === "Gone");
  assert.equal(gone.stateText, "Canceled");
  const moved = s.rows.find((r) => r.name === "Shifted");
  assert.equal(moved.dateText, "Fri Feb 13");
  assert.equal(moved.stateText, "Moved from Fri Feb 6");
});

test("a town with no run this season gets no sheet", () => {
  const sheets = mini([series("a", "Only", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09")])]);
  assert.deepEqual(sheets.map((s) => s.place), ["Biloxi"]);
});

test("one checked date: 'Checked <date>.'", () => {
  const [s] = mini([
    series("a", "One", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09")]),
    series("b", "Two", "Biloxi", [run("2026-01-17", "14:00", "reported", "2026-12-09")]),
  ]);
  assert.equal(s.checkedLine, "Checked Dec 9, 2026.");
});

test("several checked dates: the range, oldest to newest", () => {
  const [s] = mini([
    series("a", "One", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09")]),
    series("b", "Two", "Biloxi", [run("2026-01-17", "14:00", "confirmed", "2026-11-20")]),
    series("c", "Three", "Biloxi", [run("2026-01-24", "14:00", "reported", "2026-12-02")]),
  ]);
  assert.equal(s.checkedLine, "Every date on this sheet was checked between Nov 20, 2026 and Dec 9, 2026.");
});

test("expected runs count in neither checked line, and the sheet says what Expected means", () => {
  const [s] = mini([
    series("a", "Written", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09")]),
    series("b", "Worked out", "Biloxi", []),
  ]);
  assert.equal(s.rows.length, 2);
  assert.equal(s.checkedLine, "Checked Dec 9, 2026.");
  assert.match(s.expectedNote, /^Expected: worked out from the parade's usual day, not yet published\./);
});

test("a sheet of reported dates explains Expected without claiming they were worked out", () => {
  const [s] = mini([series("a", "Reported", "Biloxi", [run("2026-01-10", "14:00", "reported", "2026-12-09")])]);
  assert.match(s.expectedNote, /reported by news or tourism/i);
  assert.doesNotMatch(s.expectedNote, /worked out/);
});

test("a sheet with only worked-out dates says none has been checked", () => {
  const [s] = mini([series("b", "Worked out", "Biloxi", [])]);
  assert.equal(s.checkedLine, "No date on this sheet has been checked yet.");
});

test("rows carry their source names and checked date", () => {
  const [s] = mini([series("a", "One", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09", ["wlox-2026", "wxxv-2026"])])]);
  assert.deepEqual(s.rows[0].sources, [model.sources["wlox-2026"].name, model.sources["wxxv-2026"].name]);
  assert.equal(s.rows[0].checked, "2026-12-09");
  assert.deepEqual(s.sources, s.rows[0].sources);
});

const sheet = () => sheetsFor("ms-coast");
const page = (sheets = sheet(), region = regionOf("ms-coast")) => broadsidePage({ region, sheets, config, built: "2026-12-16T12:00:00Z" });

test("the page: a header with town links, then one section per town", () => {
  const sheets = sheet();
  const html = page(sheets);
  assert.match(html, /^<!doctype html>/i);
  assert.equal((html.match(/<section class="sheet sign-sheet"/g) ?? []).length, sheets.length);
  for (const s of sheets) {
    assert.ok(html.includes(`id="${s.key}"`), s.key);
    assert.ok(html.includes(`href="#${s.key}"`), s.key);
    assert.ok(text(html).includes(`${s.place}: parades, 2026 season`));
  }
  assert.match(text(html), /Print with your browser\. Open a town first to print only that town\./);
});

test("the page: paper-proof wording on every sheet", () => {
  const sheets = sheet();
  const html = page(sheets);
  const n = sheets.length;
  assert.equal((html.match(/Parades get moved and rained out\. Check on the day\./g) ?? []).length, n);
  assert.equal((html.match(/Scan for routes, closures, parking and changes/g) ?? []).length, n);
  assert.equal((html.match(/Made by Birch Design Lab/g) ?? []).length, n);
  assert.equal((html.match(/List as of Dec 16, 2026/g) ?? []).length, n);
  assert.ok(sheets.every((s) => html.includes(s.checkedLine)));
  assert.ok(html.includes("<svg"));
});

test("the page links the shared stylesheet, has no script and no new markup beyond the page's own parts", () => {
  const html = page();
  assert.match(html, /<link rel="stylesheet" href="\.\.\/\.\.\/\.\.\/app\.css">/);
  assert.doesNotMatch(html, /<script|\son[a-z]+=/i);
  assert.doesNotMatch(html, new RegExp(String.fromCharCode(0x2014)));
});

test("the page's QR carries the region's short address", async () => {
  const { qrSvg } = await import("../lib/qr.mjs");
  const html = page();
  const svg = qrSvg("https://mardigrasmambo.app/mississippi/coast/", { size: 180, label: "x" });
  assert.ok(html.includes(svg.slice(0, 200)) || html.includes(svg.match(/<path[^>]*d="([^"]{40})/)?.[1] ?? "never"));
  assert.ok(text(html).includes("mardigrasmambo.app/mississippi/coast/"));
});

test("a name with markup characters prints escaped", () => {
  const sheets = mini([series("a", "Fish <b>& Chips</b>", "Biloxi", [run("2026-01-10", "14:00", "confirmed", "2026-12-09")])]);
  const html = broadsidePage({ region: regionOf("ms-coast"), sheets, config, built: "2026-12-16T00:00:00Z" });
  assert.ok(html.includes("Fish &lt;b&gt;&amp; Chips&lt;/b&gt;"));
  assert.ok(!html.includes("<b>"));
});

test("a big town prints every row", () => {
  const events = Array.from({ length: 45 }, (_, i) => series(`p${i}`, `Parade ${i}`, "Biloxi", [run(`2026-01-${String(2 + (i % 25)).padStart(2, "0")}`, "14:00", "confirmed", "2026-12-09")]));
  const sheets = mini(events);
  assert.equal(sheets[0].rows.length, 45);
  const html = broadsidePage({ region: regionOf("ms-coast"), sheets, config, built: "2026-12-16T00:00:00Z" });
  for (let i = 0; i < 45; i++) assert.ok(html.includes(`Parade ${i} `), i);
});

test("the real Mobile fixture region renders every town row", () => {
  const sheets = sheetsFor("al-mobile");
  const rows = sheets.reduce((n, s) => n + s.rows.length, 0);
  assert.ok(rows > 0);
  const html = page(sheets, regionOf("al-mobile"));
  assert.equal((html.match(/<li class="sheet-row/g) ?? []).length, rows);
});
