import test from "node:test";
import assert from "node:assert/strict";
import { nearHere, walkWords, nearCardModel } from "../lib/near.mjs";

const events = [
  {
    id: "near-route", name: "Route Parade", place: "Bay City", region: "coast", calendar: "carnival", slot: { type: "date", month: 2, day: 5 }, usualTime: "14:00",
    route: { group: "route", status: "map-seen" },
    seasons: { "2027": { runs: [
      { date: "2027-02-05", time: "14:30", evidence: "confirmed", sources: ["city"], checked: "2026-12-10" },
      { date: "2027-02-06", time: "14:00", evidence: "confirmed", state: "cancelled", sources: ["city"], checked: "2026-12-11" },
      { date: "2027-02-07", time: "14:00", evidence: "reported", state: "moved", movedFrom: "2027-02-06", sources: ["news"], checked: "2026-12-12" },
    ] } },
  },
  {
    id: "no-line", name: "No Line Parade", place: "Bay City", region: "coast", calendar: "carnival", slot: { type: "date", month: 2, day: 5 }, usualTime: null,
    seasons: { "2027": { runs: [{ date: "2027-02-05", time: null, evidence: "expected", sources: [], checked: null }] } },
  },
  {
    id: "far-route", name: "Far Parade", place: "Bay City", region: "coast", calendar: "carnival", slot: { type: "date", month: 2, day: 5 },
    route: { group: "far", status: "map-seen" },
    seasons: { "2027": { runs: [{ date: "2027-02-05", time: "10:00", evidence: "confirmed", sources: ["city"], checked: "2026-12-10" }] } },
  },
];

const routes = {
  route: { type: "Feature", geometry: { type: "MultiLineString", coordinates: [[[-91, 30], [-90.99, 30]], [[-90, 30], [-89.99, 30]]] }, properties: {
    review: "unreviewed", start: { street: "Main Street" }, legs: [{ along: "Main Street", to: "Oak Street" }],
  } },
  far: { type: "Feature", geometry: { type: "LineString", coordinates: [[-90.1, 30], [-90.09, 30]] }, properties: {
    review: "developer-reviewed", start: { street: "Far Road" }, legs: [{ along: "Far Road", to: "Pine Street" }],
  } },
};
const input = {
  spot: { lat: 30, lon: -90 }, from: "2027-02-05", to: "2027-02-07", walk: 5,
  events, routes, sources: { city: { name: "City parade page", url: "https://example.test/city" }, news: { name: "Local news", url: "https://example.test/news" } },
};

test("nearHere groups straight-line route matches and keeps honest date and route facts", () => {
  const result = nearHere(input);
  assert.deepEqual(result.groups.map((g) => g.date), ["2027-02-05", "2027-02-06", "2027-02-07"]);
  const confirmed = result.groups[0].rows.find((r) => r.id === "near-route");
  assert.equal(confirmed.name, "Route Parade");
  assert.equal(confirmed.timeText, "2:30 pm");
  assert.equal(confirmed.statusLabel, "Confirmed");
  assert.equal(confirmed.metres, 0);
  assert.equal(confirmed.startStreet, "Main Street");
  assert.equal(confirmed.review, "unreviewed");
  assert.equal(confirmed.checkedText, "Thu, Dec 10, 2026");
  assert.deepEqual(confirmed.sourceLinks, [{ name: "City parade page", url: "https://example.test/city" }]);
  assert.equal(result.groups[1].rows.find((r) => r.id === "near-route").stateWord, "Cancelled");
  assert.equal(result.groups[2].rows.find((r) => r.id === "near-route").stateLine, "Moved from Sat, Feb 6");
  assert.equal(result.noLine[0].name, "No Line Parade");
  assert.equal(result.noLine[0].label, "Expected");
  assert.equal(result.groups.flatMap((g) => g.rows).some((r) => r.id === "far-route"), false);
});

test("walking wording marks estimates and straight-line distance", () => {
  assert.equal(walkWords(10), "within about 10 minutes on foot (an estimate: a straight line at an easy pace, real streets take longer)");
});

test("nearCardModel carries the date range, QR address, and source-day reminder", () => {
  const card = nearCardModel({ ...input, address: "https://mardigrasmambo.app/near/#at=30.0000,-90.0000&from=2027-02-05&to=2027-02-07&walk=5", asOf: "2026-12-16" });
  assert.equal(card.title, "Parades near here, Fri, Feb 5, 2027 to Sun, Feb 7, 2027");
  assert.equal(card.address, "https://mardigrasmambo.app/near/#at=30.0000,-90.0000&from=2027-02-05&to=2027-02-07&walk=5");
  assert.equal(card.reminder, "Check the source on the day.");
  assert.equal(card.asOf, "List as of Wed, Dec 16, 2026");
});
