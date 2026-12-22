import test from "node:test";
import assert from "node:assert/strict";
import { platformOf, isRefusal, isSlow, isNoFix, locationHelp, LOCATION_WHY } from "../lib/location-help.mjs";
import { parkedView } from "../lib/tools.mjs";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";

test("platformOf: iPhone, Android, an iPad that says Mac, and anything else", () => {
  assert.equal(platformOf(IPHONE), "ios");
  assert.equal(platformOf(ANDROID), "android");
  assert.equal(platformOf(MAC, 5), "ios");
  assert.equal(platformOf(MAC, 0), "other");
  assert.equal(platformOf(), "other");
});

test("isRefusal: denied and position-unavailable are one case; a timeout is not", () => {
  assert.equal(isRefusal({ code: 1 }), true);
  assert.equal(isRefusal({ code: 2 }), true);
  assert.equal(isRefusal({ code: 3 }), false);
  assert.equal(isRefusal(null), false);
  assert.equal(isSlow({ code: 3 }), true);
  assert.deepEqual([1, 2, 3, 0, undefined].map((code) => isNoFix({ code })), [true, true, true, false, false]);
});

test("locationHelp: steps for the phone in hand, both when unsure, a Try again button, no metric words", () => {
  const ios = locationHelp({ platform: "ios" });
  assert.ok(ios.includes("Location is off for this page") && ios.includes("Location Services") && ios.includes("Safari Websites") && ios.includes("aA"));
  assert.ok(!ios.includes("lock icon"));
  const android = locationHelp({ platform: "android" });
  assert.ok(android.includes("lock icon") && android.includes("Permissions") && !android.includes("Location Services"));
  const both = locationHelp({ platform: "other" });
  assert.ok(both.includes("On an iPhone") && both.includes("On an Android phone"));
  for (const html of [ios, android, both]) {
    assert.ok(html.includes('data-action="locate-retry"') && html.includes(">Try again<") && html.includes('role="alert"'));
    assert.ok(html.includes("still work without it") && html.includes("settings"));
  }
  assert.ok(locationHelp({ platform: "ios", canPin: true }).includes("on the map by hand"));
});

test("parkedView: the first ask explains why and waits for a tap; a refusal shows the panel, not the old warning", () => {
  const spot = { lat: 30.4, lon: -88.9, at: null };
  const ask = parkedView({ spot, ask: true });
  assert.ok(ask.includes("point you back to the car") && ask.includes('data-action="locate-start"') && ask.includes("Use my location"));
  assert.ok(ask.includes("stay on this phone"));
  assert.ok(!parkedView({ spot }).includes("locate-start"));
  for (const args of [{ spot, problem: "denied", platform: "ios" }, { spot: null, problem: "denied", platform: "android" }]) {
    const html = parkedView(args);
    assert.ok(html.includes("data-loc-help") && html.includes("Try again"));
    assert.ok(!html.includes("not allowed to use your location"));
  }
  assert.ok(parkedView({ spot: null }).includes(LOCATION_WHY));
});

test("a timeout shows the same panel with a still-looking line, and Try again", () => {
  const slow = locationHelp({ platform: "ios", slow: true });
  assert.ok(slow.includes("Still looking for your position") && slow.includes("not answered yet"));
  assert.ok(slow.includes("Location Services") && slow.includes('data-action="locate-retry"') && slow.includes("data-loc-help"));
  assert.ok(!slow.includes("Location is off for this page"));
  const spot = { lat: 30.4, lon: -88.9, at: null };
  for (const args of [{ spot, problem: "slow" }, { spot: null, problem: "slow" }]) {
    const html = parkedView(args);
    assert.ok(html.includes("Still looking for your position") && html.includes("Try again"), JSON.stringify(args));
    assert.ok(!html.includes("could not be found"));
  }
});
