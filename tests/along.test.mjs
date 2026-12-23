import { test } from "node:test";
import assert from "node:assert/strict";
import { legSpans, spanText, alongRoute, alongText, ALONG_FIRST } from "../lib/along.mjs";
import { routeInfo } from "../lib/view-model.mjs";

const EM = String.fromCharCode(0x2014);
const legs = [{ along: "Main Street", to: "Oak Street", lengthMiles: 0.6 }, { along: "Beach Boulevard", to: "Elm Street", lengthMiles: 0.6 }];
// About 1.2 miles of straight east-west line at 30.4 N, split evenly between the legs.
const coords = [[-88.9, 30.4], [-88.88996, 30.4], [-88.87993, 30.4]];
const M = 1 / 111320;

test("legSpans and spanText: miles from the start", () => {
  assert.deepEqual(legSpans(legs), [{ from: 0, to: 0.6 }, { from: 0.6, to: 1.2 }]);
  assert.deepEqual(legSpans(undefined), []);
  assert.equal(spanText({ from: 0, to: 0.6 }), "from the start to 0.6 miles");
  assert.equal(spanText({ from: 0.6, to: 1.2 }), "0.6 to 1.2 miles from the start");
});

test("spanText: a leg too short for tenths never reads as a span of nothing", () => {
  assert.equal(spanText({ from: 0.57, to: 0.64 }), "about 0.6 miles from the start");
  assert.equal(spanText({ from: 0, to: 0.03 }), "the first 150 feet");
  assert.equal(spanText({ from: 0, to: 0.001 }), "the first 50 feet");
  assert.equal(spanText({ from: 0.02, to: 0.04 }), "close to the start");
  assert.equal(spanText({ from: 0.03, to: 0.24 }), "to about 0.2 miles from the start");
  assert.equal(spanText({ from: 0.3, to: 0.3 }), "", "a leg with no measured length");
});

test("alongRoute: distance along, distance off, and the leg", () => {
  const mid = alongRoute(coords, legs, { lon: -88.89, lat: 30.4 + 30 * M });
  assert.ok(Math.abs(mid.miles - 0.6) < 0.02, `miles ${mid.miles}`);
  assert.ok(Math.abs(mid.offMetres - 30) < 1, `off ${mid.offMetres}`);
  assert.equal(mid.totalMiles, 1.2);
  const second = alongRoute(coords, legs, { lon: -88.885, lat: 30.4 });
  assert.equal(second.leg, 1);
  assert.equal(alongRoute(coords, legs, { lon: -88.91, lat: 30.4 }).miles, 0);
});

test("alongText: along, at the ends, too far, unknown direction; never a clock time", () => {
  const t = alongText({ miles: 0.63, offMetres: 20, leg: 1, totalMiles: 1.2 }, legs);
  assert.equal(t, "You are about 0.6 miles along the route from the start (along Beach Boulevard), 0.6 miles before the end.");
  assert.match(alongText({ miles: 0.01, offMetres: 5, leg: 0, totalMiles: 1.2 }, legs), /at the start of the route \(along Main Street\): the front reaches you first/);
  assert.match(alongText({ miles: 1.19, offMetres: 5, leg: 1, totalMiles: 1.2 }, legs), /at the end of the route .*the front reaches you last/);
  assert.equal(alongText({ miles: 0.5, offMetres: 650, leg: 0, totalMiles: 1.2 }, legs), "You are about 0.4 miles from the route, too far to say where along it.");
  assert.match(alongText({ miles: 0.5, offMetres: 2000, leg: 0, totalMiles: 1.2 }, legs), /about 1\.2 miles from the route/);
  const loop = alongText({ miles: 0.3, offMetres: 10, leg: 0, totalMiles: 1.2 }, legs, false);
  assert.match(loop, /0\.3 miles along the route from the start one way round, or 0\.9 miles the other/);
  assert.match(loop, /Which way it runs is not published\./);
  assert.doesNotMatch(loop, /map/, "the source may be words, not a map");
  for (const s of [t, loop, ALONG_FIRST]) {
    assert.doesNotMatch(s, /\d:\d\d|\b(am|pm)\b/);
    assert.ok(!s.includes(EM));
  }
});

test("routeInfo: unknown direction says the order may be reversed", () => {
  const feature = { properties: { year: 2026, review: "developer-reviewed", directionKnown: false, lengthMiles: 1.2, legs }, geometry: { coordinates: coords } };
  assert.match(routeInfo({}, feature, 2027).along.first, /may reach these stretches in the other order/);
  assert.equal(routeInfo({}, undefined, 2027).along, undefined);
});

test("a retraced block keeps the outbound pass when both are equally near", () => {
  const a = [-88.9, 30.4], b = [-88.89, 30.401];
  for (let i = 1; i < 20; i++) {
    const point = { lon: a[0] + (b[0] - a[0]) * i / 20, lat: a[1] + (b[1] - a[1]) * i / 20 };
    assert.equal(alongRoute([a, b, a], legs, point).leg, 0);
  }
});
