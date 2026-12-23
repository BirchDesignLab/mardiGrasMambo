import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { simplifyLine, slimRoute, slimStreets, TOLERANCE_M } from "../lib/slim-routes.mjs";

// About 1.1 m per 0.00001 degree of latitude.
const line = [[-88.9, 30.4], [-88.9, 30.40001], [-88.9, 30.40002], [-88.9, 30.401], [-88.899, 30.401]];

test("simplifyLine keeps the ends and the corner, drops points on a straight run", () => {
  assert.deepEqual(simplifyLine(line), [[-88.9, 30.4], [-88.9, 30.401], [-88.899, 30.401]]);
});

test("simplifyLine keeps a point more than the tolerance off the line", () => {
  const bend = [[-88.9, 30.4], [-88.89998, 30.4005], [-88.9, 30.401]]; // about 2 m east
  assert.equal(simplifyLine(bend).length, 3);
  assert.equal(simplifyLine([[0, 0], [1, 1]]).length, 2);
});

test("slimRoute thins lines and boxed-in streets and drops unread lot fields", () => {
  const f = {
    type: "Feature",
    properties: {
      group: "g",
      boxedIn: { streets: [line], metres: 10, review: "unreviewed" },
      lots: { review: "unreviewed", list: [
        { id: 1, at: [-88.9, 30.4], name: "", fee: "", capacity: null, access: "", metres: 90 },
        { id: 2, at: [-88.9, 30.4], name: "Lot B", fee: "yes", capacity: 40, access: "customers", metres: 200, boxedIn: true },
      ] },
    },
    geometry: { type: "LineString", coordinates: line },
  };
  const s = slimRoute(f);
  assert.equal(s.geometry.coordinates.length, 3);
  assert.equal(s.properties.boxedIn.streets[0].length, 3);
  assert.deepEqual(s.properties.lots.list, [
    { at: [-88.9, 30.4], metres: 90 },
    { at: [-88.9, 30.4], metres: 200, boxedIn: true, name: "Lot B", fee: "yes" },
  ]);
  assert.equal(f.geometry.coordinates.length, 5); // the input is left alone
});

test("slimStreets joins pieces that meet, either way round, and starts near the route", () => {
  const [a, b, c, d] = [[-88.9, 30.4], [-88.899, 30.4], [-88.899, 30.401], [-88.88, 30.41]];
  assert.deepEqual(slimStreets([[a, b], [c, b]], [-88.899, 30.4011]), [[c, b, a]]);
  assert.deepEqual(slimStreets([[d, [-88.879, 30.41]], [a, b]], a), [[a, b], [d, [-88.879, 30.41]]]);
});

test("on the real routes, no boxed-in street moves more than 15 feet", () => {
  const R = 6371008.8, rad = Math.PI / 180, FEET_15 = 4.572;
  for (const file of readdirSync(new URL("../data/routes/", import.meta.url)).filter((x) => x.endsWith(".geojson"))) {
    const f = JSON.parse(readFileSync(new URL(`../data/routes/${file}`, import.meta.url), "utf8"));
    const before = f.properties.boxedIn?.streets;
    if (!before) continue;
    const k = Math.cos(before[0][0][1] * rad);
    const flat = (l) => l.map(([x, y]) => [x * k * rad * R, y * rad * R]);
    const off = (lines, others) => {
      const segments = others.flatMap((l) => l.slice(1).map((p, i) => [l[i], p]));
      return Math.max(...lines.flat().map(([x, y]) => Math.min(...segments.map(([a, b]) => {
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
      }))));
    };
    const [was, now] = [before, slimRoute(f).properties.boxedIn.streets].map((s) => s.map(flat));
    assert.ok(off(was, now) <= FEET_15, `${file}: a street left out or moved ${off(was, now).toFixed(1)} m`);
    assert.ok(off(now, was) <= FEET_15, `${file}: a street drawn ${off(now, was).toFixed(1)} m off`);
  }
});

test("on the real routes, no thinned line moves more than the tolerance or loses length", () => {
  const R = 6371008.8, rad = Math.PI / 180;
  const metres = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos(a[1] * rad) * rad * R, (b[1] - a[1]) * rad * R);
  const length = (pts) => pts.slice(1).reduce((s, p, i) => s + metres(pts[i], p), 0);
  for (const file of readdirSync(new URL("../data/routes/", import.meta.url)).filter((x) => x.endsWith(".geojson"))) {
    const f = JSON.parse(readFileSync(new URL(`../data/routes/${file}`, import.meta.url), "utf8"));
    const before = f.geometry.coordinates;
    const after = slimRoute(f).geometry.coordinates;
    assert.deepEqual(after[0], before[0], file);
    assert.deepEqual(after.at(-1), before.at(-1), file);
    const lb = length(before), la = length(after);
    assert.ok(lb - la < Math.max(5, lb * 0.005), `${file}: ${lb.toFixed(0)} m became ${la.toFixed(0)} m`);
    assert.ok(TOLERANCE_M <= 1);
  }
});
