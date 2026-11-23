import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { walkRings, WALK_METRES_PER_MINUTE, RING_MINUTES } from "../lib/walk-rings.mjs";

const EM = String.fromCharCode(0x2014);
const M_PER_DEG = 111320;
const LAT0 = 30.4;
const K = Math.cos((LAT0 * Math.PI) / 180);
// [lon, lat] to flat metres, worked out here on its own so the test does not lean on the module.
const flat = ([lon, lat]) => [lon * M_PER_DEG * K, lat * M_PER_DEG];
const geo = ([x, y]) => [x / (M_PER_DEG * K), y / M_PER_DEG];
const lineOf = (pts) => pts.map(geo);
const CELL = 30;

function distToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function distToLine(p, coords) {
  const f = coords.map(flat);
  let best = Infinity;
  for (let i = 1; i < f.length; i++) best = Math.min(best, distToSegment(p, f[i - 1], f[i]));
  return best;
}
const loopsOf = (feature) => feature.geometry.coordinates;
const loopLength = (loop) => {
  let s = 0;
  for (let i = 1; i < loop.length; i++) s += Math.hypot(...flat(loop[i]).map((v, k) => v - flat(loop[i - 1])[k]));
  return s;
};
const segmentsOf = (feature) => loopsOf(feature).flatMap((l) => l.slice(1).map((p, i) => [flat(l[i]), flat(p)]));
function crosses([a, b], [c, d]) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

const route = (pts) => pts.map(([x, y]) => geo([x + flat([-88.9, LAT0])[0], y + flat([-88.9, LAT0])[1]]));
const LINE = route([[0, 0], [2000, 0]]);

test("constants", () => {
  assert.equal(WALK_METRES_PER_MINUTE, 80);
  assert.deepEqual(RING_MINUTES, [5, 10, 15]);
});

test("a ring is a feature with its minutes, metres and an estimate label", () => {
  const f = walkRings(LINE, { minutes: 5 });
  assert.equal(f.type, "Feature");
  assert.equal(f.geometry.type, "MultiLineString");
  assert.deepEqual(f.properties, { minutes: 5, metres: 400, label: "5 min walk (estimate)" });
  assert.ok(/estimate/.test(walkRings(LINE, { minutes: 15 }).properties.label));
  assert.ok(!JSON.stringify(f.properties).includes(EM));
});

test("every loop is closed", () => {
  for (const m of RING_MINUTES) {
    for (const loop of loopsOf(walkRings(LINE, { minutes: m }))) {
      assert.ok(loop.length >= 4);
      assert.deepEqual(loop[0], loop.at(-1));
    }
  }
});

test("straight line: every ring point lies within one cell of its distance", () => {
  for (const m of RING_MINUTES) {
    const f = walkRings(LINE, { minutes: m });
    const want = m * WALK_METRES_PER_MINUTE;
    for (const loop of loopsOf(f)) {
      for (const p of loop) {
        const d = distToLine(flat(p), LINE);
        assert.ok(Math.abs(d - want) <= CELL, `${m} min: ${d} vs ${want}`);
      }
    }
  }
});

test("straight line: the 400 metre ring is close to twice the line plus a circle", () => {
  const f = walkRings(LINE, { minutes: 5 });
  assert.equal(loopsOf(f).length, 1);
  const want = 2 * 2000 + 2 * Math.PI * 400;
  const got = loopLength(loopsOf(f)[0]);
  assert.ok(Math.abs(got - want) / want < 0.03, `${got} vs ${want}`);
});

test("a two-point route in any direction works", () => {
  const diag = route([[0, 0], [700, 700]]);
  const f = walkRings(diag, { minutes: 10 });
  assert.equal(loopsOf(f).length, 1);
  for (const p of loopsOf(f)[0]) assert.ok(Math.abs(distToLine(flat(p), diag) - 800) <= CELL);
});

test("a wide loop route gives an outer and an inner loop; a small one only an outer", () => {
  const wide = route([[0, 0], [3000, 0], [3000, 3000], [0, 3000], [0, 0]]);
  assert.equal(loopsOf(walkRings(wide, { minutes: 5 })).length, 2);
  const small = route([[0, 0], [500, 0], [500, 500], [0, 500], [0, 0]]);
  assert.equal(loopsOf(walkRings(small, { minutes: 5 })).length, 1);
  // the inner loop of the wide one lies inside the route's square
  const inner = loopsOf(walkRings(wide, { minutes: 5 })).map((l) => loopLength(l)).sort((a, b) => a - b)[0];
  assert.ok(inner < 4 * 3000);
});

test("rings never cross each other", () => {
  for (const r of [LINE, route([[0, 0], [3000, 0], [3000, 3000], [0, 3000], [0, 0]]), route([[0, 0], [800, 300], [1500, 1200], [1700, 2500]])]) {
    const segs = RING_MINUTES.map((m) => segmentsOf(walkRings(r, { minutes: m })));
    for (let a = 0; a < segs.length; a++) {
      for (let b = a + 1; b < segs.length; b++) {
        for (const s of segs[a]) for (const t of segs[b]) assert.ok(!crosses(s, t));
      }
    }
  }
});

test("a finer cell gives the same ring within a cell", () => {
  const fine = walkRings(LINE, { minutes: 5, cellMetres: 15 });
  for (const p of loopsOf(fine)[0]) assert.ok(Math.abs(distToLine(flat(p), LINE) - 400) <= 15);
});

test("a real traced route gives rings for every minute value, quickly", () => {
  const f = JSON.parse(readFileSync(new URL("../data/routes/biloxi-main.geojson", import.meta.url), "utf8"));
  const t0 = Date.now();
  for (const m of RING_MINUTES) {
    const r = walkRings(f.geometry.coordinates, { minutes: m });
    assert.ok(loopsOf(r).length >= 1);
  }
  assert.ok(Date.now() - t0 < 3000);
});

test("bad input is refused", () => {
  assert.throws(() => walkRings([[0, 0]], { minutes: 5 }));
  assert.throws(() => walkRings(LINE, { minutes: 0 }));
  assert.throws(() => walkRings(LINE, { minutes: 5, cellMetres: 0 }));
});
