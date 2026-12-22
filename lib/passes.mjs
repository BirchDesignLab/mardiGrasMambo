// A route as the streets it takes, in order: which stretch is which, where a street is used twice, and which
// stretches a position is beside. Order only: nothing here says where a parade is or when it comes.
// Pure and browser-safe.
import { legSpans } from "./along.mjs";
import { slug } from "./links.mjs";
import { lineOf } from "./status.mjs";

const TILE = 512; // world size at zoom 0, the map library's own
const EARTH = 40075016.686; // metres round the equator
const FEET = 3.28084;

// Web Mercator, in units of a world TILE wide: the same plane the map library draws on.
export const toWorld = ([lon, lat]) => [((lon + 180) / 360) * TILE, (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * TILE];
export const fromWorld = ([x, y]) => [(x / TILE) * 360 - 180, (360 / Math.PI) * Math.atan(Math.exp((0.5 - y / TILE) * 2 * Math.PI)) - 90];
export const metresPerUnit = (lat) => (EARTH * Math.cos((lat * Math.PI) / 180)) / TILE;

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const known = new WeakMap();

// The line on that plane, whole and by stretch: { points, stretches: [[x, y], ...][], mpu }.
export function traced(feature) {
  if (known.has(feature)) return known.get(feature);
  const coords = feature.geometry.coordinates;
  const points = coords.map(toWorld);
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + gap(points[i], points[i - 1]));
  const whole = at.at(-1);
  const spans = legSpans(feature.properties?.legs);
  const total = spans.at(-1)?.to || 1;
  const point = (d) => {
    const i = Math.max(1, at.findIndex((v) => v >= d - 1e-12));
    const t = (d - at[i - 1]) / (at[i] - at[i - 1] || 1);
    return points[i - 1].map((v, k) => v + t * (points[i][k] - v));
  };
  // A leg's length is rounded to a hundredth of a mile, so its end is moved to the corner beside it.
  const near = 0.012 * (whole / total);
  const snap = (d) => at.reduce((best, v) => (Math.abs(v - d) < Math.abs(best - d) ? v : best), Infinity);
  const edge = (miles) => {
    const d = Math.min(whole, (miles / total) * whole);
    const s = snap(d);
    return Math.abs(s - d) <= near ? s : d;
  };
  const stretches = spans.map(({ from, to }) => {
    let [a, b] = [edge(from), edge(to)];
    if (b <= a) [a, b] = [(from / total) * whole, (to / total) * whole]; // a stretch shorter than the snap
    return b > a ? [point(a), ...points.filter((_, i) => at[i] > a && at[i] < b), point(b)] : [];
  });
  const out = { points, stretches, mpu: metresPerUnit(coords[0][1]) };
  known.set(feature, out);
  return out;
}

const TWICE_FEET = 200;
const SAME = 2e-6; // under a foot on the plane: the tracer writes a street driven back over with the same corners

// The longest part of one street the route drives out and back over, corner for corner, or null.
// Nearby parallel streets do not count: only the very same line in reverse does.
export function retraced(feature) {
  const { stretches, mpu } = traced(feature);
  const legs = feature.properties?.legs ?? [];
  let best = null;
  legs.forEach((leg, i) => {
    for (let j = i + 1; j < legs.length; j++) {
      if (legs[j].along !== leg.along) continue;
      const a = stretches[i];
      const b = [...stretches[j]].reverse();
      for (let k = 0; k < a.length - 1; k++) {
        const h = b.findIndex((p) => gap(p, a[k]) < SAME);
        if (h < 0) continue;
        let n = 1;
        while (k + n < a.length && h + n < b.length && gap(a[k + n], b[h + n]) < SAME) n++;
        const line = a.slice(k, k + n);
        const feet = line.slice(1).reduce((sum, p, m) => sum + gap(p, line[m]), 0) * mpu * FEET;
        if (feet >= TWICE_FEET && feet > (best?.feet ?? 0)) best = { first: i, last: j, feet, line };
      }
    }
  });
  return best;
}

// Still rolling: neither the season's own state nor today's says otherwise.
const isOn = (row) => row.rolling !== false && !["cancelled", "postponed", "moved"].includes(lineOf(row)?.state);

// The stretches as a screen shows them. `trusted` is the bar for saying anything definite: this season's own
// route, reviewed, its direction published, and a parade still set to roll.
export function routeSteps(row, feature, season) {
  const p = feature?.properties;
  if (!p || !Array.isArray(p.legs)) return null;
  const current = p.year === Number(season);
  const reviewed = p.review === "developer-reviewed";
  const directionKnown = p.directionKnown !== false;
  const trusted = current && reviewed && directionKnown && isOn(row);
  const uses = (street) => p.legs.filter((l) => l.along === street).length;
  const steps = p.legs.map((l, i) => ({
    n: i + 1, street: l.along, to: l.to, from: p.legs[i - 1]?.along ?? null, miles: l.lengthMiles,
    pass: p.legs.slice(0, i + 1).filter((q) => q.along === l.along).length, passes: uses(l.along),
    corner: Boolean(trusted && l.along && l.to && l.along !== l.to && !/^the end\b/i.test(l.to)),
  }));
  const back = trusted ? retraced(feature) : null;
  return {
    year: p.year, current, reviewed, directionKnown, trusted, steps,
    twice: back && { street: p.legs[back.first].along, first: back.first + 1, last: back.last + 1, feet: Math.round(back.feet / 50) * 50, line: back.line },
  };
}

const NEAR_METRES = 6;
export const ROUGH_METRES = 60; // a wider ring than this covers more than one street

// The stretches a reading is beside, in route order: [{ n, miles, off }]. Empty for a rough reading.
export function stretchesAt(feature, { lat, lon, accuracy = 0 }) {
  if (!(accuracy <= ROUGH_METRES)) return [];
  const { stretches, mpu } = traced(feature);
  const [x, y] = toWorld([lon, lat]);
  const spans = legSpans(feature.properties.legs);
  const out = [];
  stretches.forEach((line, i) => {
    let run = 0;
    let best = { off: Infinity, at: 0 };
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1];
      const dx = line[k][0] - ax, dy = line[k][1] - ay;
      const len = Math.hypot(dx, dy);
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (len * len || 1)));
      const off = Math.hypot(x - ax - t * dx, y - ay - t * dy) * mpu;
      if (off < best.off) best = { off, at: run + t * len };
      run += len;
    }
    if (best.off <= accuracy + NEAR_METRES) out.push({ n: i + 1, off: best.off, miles: spans[i].from + (best.at / run) * (spans[i].to - spans[i].from) });
  });
  return out;
}

// What a reading can honestly say about the passes near it: "twice" only on the part really driven both ways,
// "one", "several" (a crossing, or two streets inside the ring), or "none".
export function passesNear(feature, steps, reading) {
  const near = stretchesAt(feature, reading);
  if (near.length === 0) return { kind: "none", near };
  if (near.length === 1) return { kind: "one", near };
  const t = steps.twice;
  const both = t && near.length === 2 && near[0].n === t.first && near[1].n === t.last;
  return { kind: both ? "twice" : "several", near };
}

// Every street the rows' routes take: name, how many parades use it, how many of those lines are from an
// earlier year or not yet reviewed. `match` narrows it to one street, with the stretches on it.
export function streetIndex(rows, routes, season) {
  const streets = new Map();
  for (const row of rows) {
    const steps = routeSteps(row, routes[row.routeGroup], season);
    for (const name of new Set(steps?.steps.map((s) => s.street))) {
      const key = slug(name);
      if (!key) continue;
      if (!streets.has(key)) streets.set(key, { slug: key, name, parades: 0, prior: 0, unreviewed: 0, matches: [] });
      const s = streets.get(key);
      s.parades++;
      if (!steps.current) s.prior++;
      if (!steps.reviewed) s.unreviewed++;
      s.matches.push({ row, steps, hits: steps.steps.filter((q) => slug(q.street) === key).map((q) => q.n) });
    }
  }
  return [...streets.values()].sort((a, b) => a.name.localeCompare(b.name));
}
