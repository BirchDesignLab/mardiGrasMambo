import test from "node:test";
import assert from "node:assert/strict";
import { blockView, blockIcs } from "../lib/block.mjs";

const spot = { name: "Home", lat: 30, lon: -89.9 };
const model = {
  spots: [spot], radius: 200, season: "2027", config: { origin: "https://example.test", timeZone: "America/Chicago" },
  sources: { city: { name: "City source", url: "https://example.test/city" } },
  result: {
    outside: null, noLine: [],
    rows: [{
      key: "route-one@2027-02-05", seriesId: "route-one", id: "route-one", region: "coast", name: "Route One", place: "Bay Town",
      date: "2027-02-05", time: "16:30", timeLabel: "4:30 pm", evidence: "confirmed", state: "scheduled", movedFrom: null,
      metres: 200, onRoute: false, boxedIn: true, review: "unreviewed", closures: [], tows: [], sources: ["city"], checked: "2026-12-01",
    }],
  },
};

test("blockView labels straight-line distances in feet and preserves honesty text", () => {
  const html = blockView(model);
  assert.match(html, /about 650 feet from your spot \(straight line\)/);
  assert.match(html, /Straight-line distance from the route's line/);
  assert.match(html, /About 300 feet/);
  assert.match(html, /About 650 feet/);
  assert.match(html, /About 1,300 feet/);
  assert.match(html, /Not yet checked by someone who knows the route/);
  assert.match(html, /Check the source on the day/);
  assert.match(html, /Worked out on this phone\. Your spots never leave it/);
});

test("blockView names every town with no drawn route and renders the inline name form", () => {
  const html = blockView({
    ...model,
    editor: { mode: "add", name: "Home" },
    result: { ...model.result, noLine: [{ id: "one", name: "Parade One", place: "Bay Town" }, { id: "two", name: "Parade Two", place: "River Town" }] },
  });
  assert.match(html, /These parades in Bay Town, River Town have no drawn route yet/);
  assert.match(html, /<form data-form="spot-name"><label>Name this spot <input name="spotName" maxlength="24" value="Home" required><\/label><button type="submit">Save<\/button><\/form>/);
});

test("blockIcs has stable spot UIDs, status, sources, and no invented end time", () => {
  const first = blockIcs(model, "Home", model.config, { stamp: "2027-01-05T12:30:45Z" });
  const again = blockIcs(model, "Home", model.config, { stamp: "2027-01-05T12:30:45Z" });
  assert.equal(first, again);
  assert.match(first, /UID:route-one@2027-02-05\.[0-9a-f]{8}\.block@mambo/);
  assert.match(first.replace(/\r\n /g, ""), /DESCRIPTION:.*straight line/);
  assert.match(first, /Check the source on the day/);
  assert.match(first, /URL:https:\/\/example\.test\/p\/route-one\//);
  assert.doesNotMatch(first, /DTEND/);
});
