import test from "node:test";
import assert from "node:assert/strict";
import { routeChanges, dateChanges, changeWords, changePicture } from "../lib/changes.mjs";
import * as sample from "./fixtures/changes/sample.mjs";

test("compare only last season, using along once and both lines on one scale", () => {
  const { routes, notKept } = routeChanges(sample);
  assert.equal(notKept, 0);
  const [change] = routes;
  assert.deepEqual(change.streetsAdded, ["Howard Avenue"]);
  assert.deepEqual(change.streetsDropped, ["Lameuse Street"]);
  assert.equal(change.lengthChange, 0.3);
  assert.equal(change.before.year, 2026);
  assert.equal(change.after.year, 2027);
  assert.match(changeWords(change), /Howard Avenue.*Lameuse Street.*0.3 miles longer.*Not yet checked/);
  assert.doesNotMatch(changeWords(change), /Hidden/);
  const svg = changePicture(change);
  assert.match(svg, /stroke-dasharray/);
  assert.match(svg, /OpenStreetMap contributors/);
  const [old, current] = [...svg.matchAll(/points="([^"]+)"/g)].map(m => m[1].split(" "));
  assert.equal(old[0], current[0]);
  assert.notEqual(old[1], current[1]);
  assert.deepEqual(routeChanges({ ...sample, season: "2028" }), { routes: [], notKept: 1 });
});

test("only written dates count, retaining evidence and undated states", () => {
  const { series, season, events, fact } = sample;
  const date = "2027-01-02";
  const result = dateChanges({ season, events: [...events,
    series("move", { date, state: "moved", movedFrom: "2027-01-01" }),
    series("off", { date, state: "cancelled" }),
    series("later", { date: null, state: "postponed", movedFrom: date }),
    { ...events[0], seasons: {}, retired: { since: season, ...fact } },
    { ...events[0], seasons: {} }] });
  assert.deepEqual(result.newSeries.map(r => r.seriesId), ["first"]);
  assert.deepEqual(result.notRolling.map(r => r.state), ["not-held", "retired"]);
  assert.deepEqual(result.dates.map(r => r.state), ["scheduled", "moved", "cancelled", "postponed"]);
  const [early] = result.dates;
  assert.equal(early.date, "2027-01-01");
  assert.equal(early.usual, date);
  for (const key of Object.keys(fact)) assert.deepEqual(early[key], fact[key]);
});
