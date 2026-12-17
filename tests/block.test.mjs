import test from "node:test";
import assert from "node:assert/strict";
import { withRuns, writtenRuns } from "../lib/occurrences.mjs";
import { addSpot, blockSeason, readSpots, removeSpot, renameSpot } from "../lib/block.mjs";
import { events, noticesFor, regions, routes } from "./fixtures/block/model.mjs";

test("spots are cleaned, bounded, rounded, and changed immutably", () => {
  assert.deepEqual(readSpots([
    { name: "  A place with a very long name beyond twenty four  ", lat: 30.123456, lon: -88.987654 },
    { name: "", lat: 0, lon: 0 }, { name: "bad", lat: 91, lon: 0 },
    { name: "B", lat: 1, lon: 2 }, { name: "C", lat: 3, lon: 4 }, { name: "D", lat: 5, lon: 6 },
  ]), [
    { name: "A place with a very long", lat: 30.1235, lon: -88.9877 },
    { name: "B", lat: 1, lon: 2 }, { name: "C", lat: 3, lon: 4 },
  ]);
  const original = [{ name: "Home", lat: 1, lon: 2 }];
  const added = addSpot(original, { name: "Work", lat: 3, lon: 4 });
  assert.deepEqual(original, [{ name: "Home", lat: 1, lon: 2 }]);
  assert.equal(added.length, 2);
  assert.deepEqual(renameSpot(added, "Home", "House")[0].name, "House");
  assert.deepEqual(removeSpot(added, "Home"), [{ name: "Work", lat: 3, lon: 4 }]);
});

test("spot names are unique after trimming and ignoring case", () => {
  const saved = [
    { name: "Home", lat: 1, lon: 2 },
    { name: "Work", lat: 3, lon: 4 },
  ];
  assert.deepEqual(addSpot(saved, { name: " home ", lat: 5, lon: 6 }), saved);
  assert.deepEqual(renameSpot(saved, "Work", " HOME "), saved);
});

test("block season uses the nearest route line, the season route, and the parade notice accessor", () => {
  const result = blockSeason({
    spot: { name: "Home", lat: 30.0005, lon: -89.995 }, events, routes, regions, noticesFor,
    season: "2027", radius: 200, today: "2027-02-01",
  });
  assert.equal(result.rows.length, 4);
  assert.equal(result.rows[0].key, "route-one@2027-02-05");
  assert.ok(result.rows[0].metres > 50 && result.rows[0].metres < 60);
  assert.equal(result.rows[0].onRoute, false);
  assert.equal(result.rows[0].boxedIn, true);
  assert.equal(result.rows[0].review, "unreviewed");
  assert.equal(result.rows[0].closures[0].text, "Main Street closes.");
  assert.equal(result.rows[0].tows[0].season, "2026");
  assert.equal(result.rows[1].state, "cancelled");
  assert.equal(result.rows[2].movedFrom, "2027-02-18");
  assert.equal(result.rows[3].date, "2027-02-20");
  assert.equal(result.rows[3].state, "postponed");
  assert.equal(result.noLine[0].id, "route-two");
  assert.deepEqual(blockSeason({ spot: { lat: 30, lon: -89.995 }, events, routes, regions, noticesFor, season: "2027", radius: 200, today: "2027-02-12" }).rows.map((r) => r.date), ["2027-02-12", "2027-02-19", "2027-02-20"]);
});

test("distance boundary, two route lines, past rows, and outside regions are handled", () => {
  const spot = { name: "Home", lat: 30, lon: -89.995 };
  const farSpot = { ...spot, lat: 30.00135 };
  const opts = { events: [events[0], events[2]], routes, regions, noticesFor: () => ({ groups: [] }), season: "2027", today: "2027-02-20" };
  assert.equal(blockSeason({ ...opts, spot: farSpot, radius: 200, showPast: true }).rows.length, 4);
  assert.equal(blockSeason({ ...opts, spot: farSpot, radius: 100, showPast: true }).rows.length, 0);
  assert.equal(blockSeason({ ...opts, spot: farSpot, radius: 400, showPast: true }).rows.length, 5);
  assert.equal(blockSeason({ ...opts, spot: { lat: 31, lon: -88 }, radius: 100 }).outside.none, true);
  assert.equal(blockSeason({ ...opts, regions: [regions[1]], spot: { lat: 30.1, lon: -89.6 }, radius: 100 }).outside.region, "mobile");
  assert.equal(blockSeason({ ...opts, spot, today: "2027-02-21", radius: 200 }).rows.length, 0);
});

test("a usual start time stays labeled as usual when the season date has no time", () => {
  const [first] = writtenRuns(events[0], "2027");
  const series = withRuns(events[0], "2027", [{ ...first, time: null }]);
  const result = blockSeason({ spot: { name: "Home", lat: 30, lon: -89.995 }, events: [series], routes, regions, noticesFor: () => ({ groups: [] }), season: "2027", radius: 200, today: "2027-02-01" });
  assert.equal(result.rows[0].time, "16:30");
  assert.equal(result.rows[0].timeLabel, "4:30 pm (usual time)");
  assert.equal(result.rows[0].timeIsUsual, true);
});

test("spot helpers and arithmetic never use storage, DOM, or the network", () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("network used"); };
  try {
    assert.deepEqual(readSpots(null), []);
    assert.equal(blockSeason({ spot: { lat: 30, lon: -89.995 }, events, routes, regions, noticesFor, season: "2027", radius: 200, today: "2027-02-01" }).rows.length, 4);
  } finally { globalThis.fetch = oldFetch; }
});
