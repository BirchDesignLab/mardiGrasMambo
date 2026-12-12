import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceWords, feetRounded, FEET_PER_METRE } from "../lib/distance-words.mjs";
import { distanceText } from "../lib/tools.mjs";

// Issue 251: every distance a person reads goes through distanceWords, so it is feet or miles.
test("distanceWords: feet to the nearest 10 under a tenth of a mile, then miles to a tenth", () => {
  assert.equal(distanceWords(0), "about 10 feet");
  assert.equal(distanceWords(3), "about 10 feet");
  assert.equal(distanceWords(100), "about 330 feet");
  assert.equal(distanceWords(50), "about 160 feet");
  assert.equal(distanceWords(500), "about 0.3 miles");
  assert.equal(distanceWords(1609.344), "about 1 mile");
  assert.equal(distanceWords(4000), "about 2.5 miles");
});

test("distanceWords: the boundary is a tenth of a mile, about 161 meters", () => {
  assert.equal(distanceWords(160.9), "about 530 feet");
  assert.equal(distanceWords(161), "about 0.1 miles");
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
