import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceWords, feetRounded, fromRouteWords, FEET_PER_METRE } from "../lib/distance-words.mjs";
import { distanceText } from "../lib/tools.mjs";

// Issue 251: every distance a person reads goes through distanceWords, so it is feet or miles.
test("distanceWords: feet to the nearest 10 under 200 feet, nearest 50 up to 1,000 feet", () => {
  assert.equal(distanceWords(0), "about 10 feet");
  assert.equal(distanceWords(3), "about 10 feet");
  assert.equal(distanceWords(30), "about 100 feet");
  assert.equal(distanceWords(50), "about 160 feet");
  assert.equal(distanceWords(100), "about 350 feet");
  assert.equal(distanceWords(160.9), "about 550 feet");
  assert.equal(distanceWords(250), "about 800 feet");
});

test("distanceWords: past 1,000 feet, miles to a twentieth under a mile, a tenth from a mile", () => {
  assert.equal(distanceWords(305), "about 0.2 miles");
  assert.equal(distanceWords(400), "about 0.25 miles");
  assert.equal(distanceWords(500), "about 0.3 miles");
  assert.equal(distanceWords(800), "about 0.5 miles");
  assert.equal(distanceWords(1609.344), "about 1 mile");
  assert.equal(distanceWords(1700), "about 1.1 miles");
  assert.equal(distanceWords(4000), "about 2.5 miles");
});

test("distanceWords: a walking distance never jumps by more than a step", () => {
  let last = null;
  for (let m = 0; m <= 3000; m += 5) {
    const words = distanceWords(m);
    const value = words.includes("feet") ? Number(words.replace(/[^0-9]/g, "")) / 5280 : Number(words.split(" ")[1]);
    if (last !== null) assert.ok(value >= last - 1e-9 && value - last <= 0.12, `${m}: ${words}`);
    last = value;
  }
});

test("distanceWords: never says a metric unit", () => {
  for (const m of [0, 1, 49, 50, 160, 161, 300, 999, 1000, 1609, 5000, 50000]) assert.doesNotMatch(distanceWords(m), /metre|meter|\bkm\b|\d ?m\b/i, String(m));
});

test("tools.distanceText is the same helper", () => {
  assert.equal(distanceText(250), distanceWords(250));
  assert.ok(FEET_PER_METRE > 3.28 && FEET_PER_METRE < 3.29);
});

test("distanceWords: no distance in words for a value that is not one; feetRounded rounds to a step", () => {
  for (const bad of [NaN, undefined, Infinity, -5]) assert.equal(distanceWords(bad), "an unknown distance");
  assert.equal(feetRounded(300, 100), 1000);
  assert.equal(feetRounded(100, 10), 330);
});

test("fromRouteWords: a point on the line is on it, not about 10 feet from it", () => {
  assert.equal(fromRouteWords(0), "on the route");
  assert.equal(fromRouteWords(2.9), "on the route");
  assert.equal(fromRouteWords(3), "about 10 feet from the route");
  assert.equal(fromRouteWords(100), "about 350 feet from the route");
});
