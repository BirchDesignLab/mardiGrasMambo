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
