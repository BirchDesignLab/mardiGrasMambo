import { test } from "node:test";
import assert from "node:assert/strict";
import { socialPreviewSvg, wrap, SOCIAL_W, SOCIAL_H } from "../lib/social.mjs";

const feature = (coordinates) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });

test("wrap: breaks at spaces, never past the limit unless one word is longer", () => {
  assert.deepEqual(wrap("one two three four", 9), ["one two", "three", "four"]);
  assert.deepEqual(wrap("unbreakableword ok", 5), ["unbreakableword", "ok"]);
});

test("socialPreviewSvg: 1280 by 640, says the name and the pitch, escapes text", () => {
  const svg = socialPreviewSvg({ name: "Mambo & Co", pitch: "Every parade <here>.", feature: feature([[-89.4, 30.3], [-89.39, 30.31], [-89.38, 30.3]]) });
  assert.match(svg, new RegExp(`viewBox="0 0 ${SOCIAL_W} ${SOCIAL_H}"`));
  assert.match(svg, /Mambo &amp; Co/);
  assert.match(svg, /Every parade &lt;here&gt;\./);
  assert.doesNotMatch(svg, /Not official/i);
  assert.match(svg, /<rect x="[\d.]+" y="[\d.]+" width="24"/); // an end marker: the line does not loop
});

test("socialPreviewSvg: a loop gets no end marker; a long name is set smaller", () => {
  const loop = socialPreviewSvg({ name: "A much longer name than the usual one", pitch: "p", feature: feature([[-89.4, 30.3], [-89.39, 30.31], [-89.4, 30.3]]) });
  assert.doesNotMatch(loop, /width="24"/);
  assert.ok(Number(/font-size="(\d+)" font-weight="800"/.exec(loop)[1]) < 76);
});
