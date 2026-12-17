import test from "node:test";
import assert from "node:assert/strict";
import { nearMakeView, nearHere, nearView } from "../lib/near.mjs";

test("near maker describes private link placement, date inputs, walk choices and action labels", () => {
  const html = nearMakeView({ today: "2026-12-16", config: { origin: "https://mardigrasmambo.app" } });
  for (const word of ["A link for your guests", "Use where I am now", 'type="date"', 'value="5"', 'value="10"', 'value="15"', "Made on this phone", "stays in the link after the #", "which no server sees"]) {
    assert.ok(html.includes(word), `missing ${word}`);
  }
});

test("near view labels date sources, checked dates, straight-line distance and unreviewed routes", () => {
  const events = [{ id: "route", name: "Route Parade", place: "Bay City", region: "coast", calendar: "carnival", slot: { type: "date", month: 2, day: 5 }, route: { group: "g", status: "map-seen" },
    seasons: { "2027": { runs: [{ date: "2027-02-05", time: "14:00", evidence: "confirmed", sources: ["city"], checked: "2026-12-10" }] } } }];
  const result = nearHere({ spot: { lat: 30, lon: -90 }, from: "2027-02-05", to: "2027-02-05", walk: 5, events,
    sources: { city: { name: "City parade page", url: "https://example.test/city" } },
    routes: { g: { geometry: { coordinates: [[-90, 30], [-89.99, 30]] }, properties: { review: "unreviewed", start: { street: "Main Street" }, legs: [{ along: "Main Street" }] } } },
  });
  const html = nearView({ ...result, config: { origin: "https://mardigrasmambo.app" } });
  for (const word of ["Parades near here", "within about 5 minutes on foot", "straight line", "Confirmed", "City parade page", "Checked Thu, Dec 10, 2026", "Not yet checked by someone who knows the route.", "/p/route/", "Check the source on the day"]) {
    assert.ok(html.includes(word), `missing ${word}`);
  }
  assert.match(html, /Fri, Feb 5, 2027 to Fri, Feb 5, 2027/);
});

test("near view names an empty range and an uncovered area clearly", () => {
  const html = nearView({ groups: [], noLine: [], from: "2027-02-05", to: "2027-02-07", walk: 10, config: {} });
  assert.match(html, /No parade passes within about 10 minutes of this spot between Fri, Feb 5, 2027 and Sun, Feb 7, 2027/);
});
