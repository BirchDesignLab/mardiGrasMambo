import { test } from "node:test";
import assert from "node:assert/strict";
import { THROWS, readCard, bingoLines, bingoView, distanceMetres, bearingDegrees, compassWord, distanceText, readSpot, parkedView } from "../lib/tools.mjs";
import { parseHash } from "../lib/links.mjs";
import { pageTitle } from "../lib/views.mjs";

const card = (...on) => THROWS.map((_, i) => on.includes(i));

test("readCard: nine marks; anything odd reads as empty", () => {
  assert.equal(readCard(null).length, 9);
  assert.deepEqual(readCard(null), card());
  assert.deepEqual(readCard([true, "yes", 1, true]), card(0, 3));
  assert.deepEqual(readCard({}), card());
});

test("bingoLines: rows, columns and diagonals", () => {
  assert.equal(bingoLines(card()), 0);
  assert.equal(bingoLines(card(0, 1)), 0);
  assert.equal(bingoLines(card(0, 1, 2)), 1);
  assert.equal(bingoLines(card(2, 5, 8)), 1);
  assert.equal(bingoLines(card(2, 4, 6)), 1);
  assert.equal(bingoLines(card(0, 1, 2, 3, 4, 6, 8)), 4); // top row, left column, both diagonals
  assert.equal(bingoLines(card(0, 1, 2, 3, 4, 5, 6, 7, 8)), 8);
});

test("bingoView: every throw, checked state, count or bingo", () => {
  const empty = bingoView({ card: card() });
  for (const t of THROWS) assert.ok(empty.includes(t), t);
  assert.ok(empty.includes("0 of 9 caught."));
  assert.equal((empty.match(/ checked/g) ?? []).length, 0);
  const won = bingoView({ card: card(0, 4, 8) });
  assert.ok(won.includes("Bingo! 1 line."));
  assert.equal((won.match(/ checked/g) ?? []).length, 3);
  assert.ok(bingoView({ card: card(0, 1, 2, 3, 4, 5) }).includes("Bingo! 2 lines."));
  assert.ok(empty.includes("<h1>Throw bingo</h1>"));
});

const a = { lat: 30.3960, lon: -88.8853 }; // downtown Biloxi
test("distance and bearing", () => {
  const north = { lat: a.lat + 0.01, lon: a.lon };
  assert.ok(Math.abs(distanceMetres(a, north) - 1112) < 5);
  assert.ok(Math.abs(bearingDegrees(a, north)) < 0.5);
  assert.ok(Math.abs(bearingDegrees(a, { lat: a.lat, lon: a.lon + 0.01 }) - 90) < 0.5);
  assert.ok(Math.abs(bearingDegrees(a, { lat: a.lat - 0.01, lon: a.lon }) - 180) < 0.5);
  assert.equal(distanceMetres(a, a), 0);
});

test("compassWord: eight points, wrapping", () => {
  assert.equal(compassWord(0), "north");
  assert.equal(compassWord(44), "north-east");
  assert.equal(compassWord(90), "east");
  assert.equal(compassWord(200), "south");
  assert.equal(compassWord(337.6), "north");
  assert.equal(compassWord(-90), "west");
});

test("distanceText: feet under a tenth of a mile, then miles", () => {
  assert.equal(distanceText(1), "about 10 feet");
  assert.equal(distanceText(100), "about 330 feet");
  assert.equal(distanceText(160), "about 520 feet");
  assert.equal(distanceText(500), "about 0.3 miles");
  assert.equal(distanceText(1609.344), "about 1 mile");
});

test("readSpot: only a real position", () => {
  assert.deepEqual(readSpot({ lat: 30.4, lon: -88.9, at: "2027-02-06T18:00:00Z" }), { lat: 30.4, lon: -88.9, at: "2027-02-06T18:00:00Z" });
  assert.deepEqual(readSpot({ lat: 30.4, lon: -88.9 }), { lat: 30.4, lon: -88.9, at: null });
  for (const bad of [null, "x", {}, { lat: 91, lon: 0 }, { lat: "30", lon: -88 }, { lat: NaN, lon: 0 }]) assert.equal(readSpot(bad), null);
});

test("parkedView: no spot offers to save; problems explained", () => {
  const html = parkedView({ spot: null });
  assert.ok(html.includes("<h1>Where I parked</h1>"));
  assert.ok(html.includes('data-action="park-here"'));
  assert.ok(!html.includes("park-clear"));
  assert.ok(parkedView({ spot: null, problem: "denied" }).includes("not allowed to use your location"));
  assert.ok(html.includes("stay on this phone"));
});

test("parkedView: with a spot and a position, distance and direction in words", () => {
  const spot = { lat: a.lat + 0.005, lon: a.lon, at: null };
  const html = parkedView({ spot, savedText: "at Sat 6:00 PM", here: { ...a, accuracy: 8 } });
  assert.ok(html.includes("Spot saved at Sat 6:00 PM."));
  assert.ok(html.includes("About 0.3 miles north, in a straight line."));
  assert.ok(html.includes("good to within about 30 feet"));
  assert.ok(html.includes("park-clear"));
  assert.ok(!html.includes("parked-arrow"));
  assert.ok(!html.includes('data-action="compass"'));
  assert.ok(parkedView({ spot, here: { ...a, accuracy: 8 }, canCompass: true }).includes('data-action="compass"'));
});

test("parkedView: the arrow turns by bearing less heading", () => {
  const spot = { lat: a.lat, lon: a.lon + 0.005, at: null }; // due east
  const html = parkedView({ spot, here: { ...a, accuracy: 5 }, heading: 90 });
  assert.ok(html.includes("rotate(0deg)"));
  assert.ok(parkedView({ spot, here: { ...a, accuracy: 5 }, heading: 180 }).includes("rotate(270deg)"));
});

test("parkedView: close by says so; no position yet says so", () => {
  const spot = { lat: a.lat + 0.00005, lon: a.lon, at: null };
  assert.ok(parkedView({ spot, here: { ...a, accuracy: 10 } }).includes("You are about there."));
  assert.ok(parkedView({ spot }).includes("Finding where you are."));
  assert.ok(parkedView({ spot, problem: "denied" }).includes("cannot point you back"));
});

test("addresses and titles for the two tools", () => {
  assert.deepEqual(parseHash("#/bingo"), { view: "bingo" });
  assert.deepEqual(parseHash("#/parked"), { view: "parked" });
  const config = { name: "Parade Day" };
  assert.equal(pageTitle({ view: "bingo" }, null, config), "Throw bingo | Parade Day");
  assert.equal(pageTitle({ view: "parked" }, null, config), "Where I parked | Parade Day");
});

test("no em dash in tool copy", () => {
  const all = bingoView({ card: card() }) + parkedView({ spot: null, problem: "unavailable" }) + parkedView({ spot: a, here: { ...a, accuracy: 3 }, canCompass: true });
  assert.ok(!all.includes(String.fromCharCode(0x2014)));
});

import { readFileSync } from "node:fs";
import { rulesInfo, postedByCity, paradeRows } from "../lib/view-model.mjs";
import { firstTimerView, listView } from "../lib/views.mjs";

const realData = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));

test("rulesInfo: Biloxi's posted rules and help lines on its parades, none elsewhere", () => {
  const row = { id: "gcca" };
  const r = rulesInfo(realData, row, 2027);
  assert.deepEqual(r.groups.map((g) => g.kind), ["rule", "help"]);
  assert.ok(r.groups[0].items.some((it) => /No glass/.test(it.text)));
  assert.ok(r.groups[0].items.every((it) => it.lastSeasonYear === 2026));
  assert.ok(r.groups[1].items.some((it) => /lost/.test(it.text)));
  assert.equal(rulesInfo(realData, { id: "gemini" }, 2027).empty, true);
});

test("postedByCity: cities with posted lines, and the ones with none", () => {
  const p = postedByCity(realData, 2027);
  assert.deepEqual(p.cities.map((c) => c.city), ["Biloxi", "Covington", "Mobile", "New Orleans", "Ocean Springs"]);
  // a notice for a whole city (`cities`) shows under that city
  assert.ok(p.cities[2].items.some((i) => i.kind === "help" && /Central Precinct/.test(i.text)));
  const biloxi = p.cities[0];
  assert.deepEqual([...new Set(biloxi.items.map((i) => i.kind))], ["rule", "help"]); // rules first
  assert.ok(p.without.includes("Gulfport"));
  assert.ok(!p.without.includes("Biloxi"));
  // A season before any posting shows nothing.
  assert.equal(postedByCity(realData, 2020).cities.length, 0);
});

test("firstTimerView: bring list, words, each city's lines with sources, the rest named", () => {
  const html = firstTimerView({ posted: postedByCity(realData, 2027), year: 2027 });
  assert.ok(html.includes("<h1>First time at a parade?</h1>"));
  assert.ok(!/not official/i.test(html));
  assert.ok(html.includes("<dt>Krewe</dt>"));
  assert.ok(html.includes("<h3>Biloxi</h3>"));
  assert.ok(html.includes("From the 2026 season, not yet published for 2027:"));
  assert.equal((html.match(/biloxi\.ms\.us/g) ?? []).length, 1); // Biloxi's lines share one source line
  assert.ok(html.includes("biloxi.ms.us"));
  assert.ok(/Nothing posted for parade-goers that this page has found: [^<]*Gulfport/.test(html));
  assert.ok(html.includes('href="#/bingo"'));
  assert.ok(!html.includes(String.fromCharCode(0x2014)));
});

test("the list links the first-timer card; the address and title work", () => {
  const rows = paradeRows(realData, 2027, "2026-11-24");
  assert.ok(listView({ rows, cities: [], tags: [], filters: { city: null, tags: [], showPast: false }, year: 2027, config: { name: "P" } }).includes('href="#/first-time"'));
  assert.deepEqual(parseHash("#/first-time"), { view: "first-time" });
  assert.equal(pageTitle({ view: "first-time" }, null, { name: "P" }), "First time at a parade | P");
});
