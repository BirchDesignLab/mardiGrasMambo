// The drawn map: a route, its streets and the points on it as one SVG, from a camera. It needs no map library and
// no download, so it works wherever the route's line does. Pure: site/chart.mjs owns the page, the fingers and
// the street background. A camera is { x, y, z }: a point on the plane of lib/passes.mjs and the map library's zoom.
import { traced, toWorld } from "./passes.mjs";
import { waitStretches } from "./view-model.mjs";
import { isLoop } from "./map-legend.mjs";
import { legSpans } from "./along.mjs";

const Z = [9, 18];
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const scaleOf = (cam) => 2 ** cam.z;

export const boundsOf = (points) => points.reduce(([w, n, e, s], [x, y]) => [Math.min(w, x), Math.min(n, y), Math.max(e, x), Math.max(s, y)], [Infinity, Infinity, -Infinity, -Infinity]);

// The camera that shows every point, with room round the edge; one point alone is shown close in.
export function fit(points, { w, h }, pad = 34) {
  const [a, b, c, d] = boundsOf(points);
  const z = Math.log2(Math.min((w - pad * 2) / Math.max(c - a, 1e-9), (h - pad * 2) / Math.max(d - b, 1e-9)));
  return { x: (a + c) / 2, y: (b + d) / 2, z: clamp(z, [Z[0], 16.5]) };
}

export const place = (cam, { w, h }, [x, y]) => [(x - cam.x) * scaleOf(cam) + w / 2, (y - cam.y) * scaleOf(cam) + h / 2];
export const unplace = (cam, { w, h }, [px, py]) => [cam.x + (px - w / 2) / scaleOf(cam), cam.y + (py - h / 2) / scaleOf(cam)];
export const inView = (cam, size, at, edge = 14) => {
  const [x, y] = place(cam, size, at);
  return x >= edge && y >= edge && x <= size.w - edge && y <= size.h - edge;
};
export const nudge = (cam, dx, dy) => ({ ...cam, x: cam.x - dx / scaleOf(cam), y: cam.y - dy / scaleOf(cam) });
// Zoom that keeps the point under the fingers where it is.
export function zoomAt(cam, size, by, at = [size.w / 2, size.h / 2]) {
  const held = unplace(cam, size, at);
  const next = { ...cam, z: clamp(cam.z + by, Z) };
  const [px, py] = place(next, size, held);
  return nudge(next, at[0] - px, at[1] - py);
}
// The middle of the view never leaves `box` (world bounds), so nobody pans into nowhere.
export const keepNear = (cam, [w, n, e, s]) => ({ ...cam, x: clamp(cam.x, [w, e]), y: clamp(cam.y, [n, s]) });

const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const n1 = (v) => v.toFixed(1);
const path = (cls, pts) => (pts.length > 1 ? `<path class="${cls}" d="M${pts.map((p) => `${n1(p[0])} ${n1(p[1])}`).join("L")}"/>` : "");
const lengthOf = (pts) => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

// A point and heading a part of the way along a line on the screen.
function along(pts, t) {
  let left = lengthOf(pts) * t;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const dx = pts[i][0] - ax, dy = pts[i][1] - ay;
    const len = Math.hypot(dx, dy);
    if (left <= len || i === pts.length - 1) return { x: ax + (dx * left) / (len || 1), y: ay + (dy * left) / (len || 1), turn: (Math.atan2(dy, dx) * 180) / Math.PI };
    left -= len;
  }
  return null;
}

// The line moved a few pixels to its own right: the two passes of a street driven both ways get a side each.
function beside(pts, by) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - ((b[1] - a[1]) / len) * by, p[1] + ((b[0] - a[0]) / len) * by];
  });
}

const text = (x, y, words, cls = "c-name") => `<text class="${cls}" x="${n1(x)}" y="${n1(y)}" text-anchor="middle">${esc(words)}</text>`;
const mark = (cls, [x, y], shape, words) => `<g class="${cls}" transform="translate(${n1(x)} ${n1(y)})">${shape}${words ? text(0, 27, words, "c-tag") : ""}</g>`;
// Each kind of point has a shape of its own as well as a color, and says what it is.
const SHAPES = {
  tag: "",
  car: `<path d="M-14-13h28v26h-28z"/><path class="c-ink" d="M-9 5v-6l3-6H6l3 6v6zM-9-1H9M-5 5v3M5 5v3"/>`,
  meet: `<path class="c-pole" d="M0 0v-30"/><path d="M0-30h22l-6 7 6 7H0z"/><circle r="3.5"/>`,
  spot: `<path d="M0-15l4.4 9.6L15-4.200 7 3l2.200 11L0 8.500-9.200 14-7 3l-8-7.200 10.600-1.200z"/>`,
  sight: `<path d="M0-13 13 0 0 13-13 0z"/>`,
  lot: `<path d="M-8-8H8V8H-8z"/><text class="c-p" y="5" text-anchor="middle">P</text>`,
  seat: `<circle r="5"/>`,
  shut: `<circle r="6"/><path class="c-ink" d="M-3-3 3 3M3-3-3 3"/>`,
  full: `<circle r="9"/><path class="c-ink" d="M-4-4 4 4M4-4-4 4"/>`,
  spaces: `<circle r="9"/><path class="c-ink" d="M-4 0l3 3 5-6"/>`,
};

function routeSvg(cam, size, { feature, steps, selected, bare }) {
  const { points, stretches } = traced(feature);
  const on = (pts) => pts.map((p) => place(cam, size, p));
  const lit = steps && selected ? on(stretches[selected - 1] ?? []) : [];
  const out = [path("c-edge", on(points)), path("c-line", on(points)), path("c-line c-lit", lit)];
  const twice = steps?.twice && on(steps.twice.line);
  const lanes = twice && lengthOf(twice) >= 85;
  if (lanes) {
    for (const [n, pts] of [[steps.twice.first, twice], [steps.twice.last, [...twice].reverse()]]) {
      const lane = beside(pts, 8);
      out.push(path("c-edge c-lane", lane), path(`c-line c-lane${n === selected ? " c-lit" : ""}`, lane), arrow(along(lane, 0.72), n === selected));
    }
  }
  if (steps?.directionKnown) {
    stretches.forEach((line, i) => {
      const pts = on(line);
      const len = lengthOf(pts);
      if (len < 60) return;
      const many = Math.min(6, Math.max(1, Math.floor(len / 150)));
      for (let k = 0; k < many; k++) {
        // Give the reverse arrow a different point on a repeated street.
        const a = along(pts, (k + (i + 1 !== selected && steps.steps[i].passes > 1 ? 0.35 : 0.5)) / many);
        if (i + 1 !== selected && lit.length && nearLine(lit, a) < 12) continue;
        if (a.x < 0 || a.y < 0 || a.x > size.w || a.y > size.h) continue;
        if (lanes && twice.some((p) => Math.hypot(p[0] - a.x, p[1] - a.y) < 26)) continue;
        if (lanes && nearLine(twice, a) < 12) continue;
        out.push(arrow(a, i + 1 === selected));
      }
    });
  }
  // Without the street background the route's own streets carry their names, where there is room.
  if (steps) {
    const said = [];
    stretches.forEach((line, i) => {
      const name = steps.steps[i].street;
      const pts = on(line);
      if (!(i + 1 === selected || (bare && lengthOf(pts) > 70)) || said.some((s) => s.name === name)) return;
      const a = along(pts, 0.5);
      if (!a || said.some((s) => Math.abs(s.y - a.y) < 18 && Math.abs(s.x - a.x) < 100)) return;
      said.push({ name, x: a.x, y: a.y });
      out.push(text(Math.min(size.w - 60, Math.max(60, a.x)), a.y < 28 ? a.y + 23 : a.y - 15, name));
    });
  }
  const ends = isLoop(feature.geometry.coordinates) || steps?.directionKnown === false ? [["S", points[0]]] : [["S", points[0]], ["F", points.at(-1)]];
  if (steps?.directionKnown !== false) for (const [letter, at] of ends) out.push(mark("c-end", place(cam, size, at), `<circle r="11"/><text y="5" text-anchor="middle">${letter}</text>`));
  return out.join("");
}

function nearLine(pts, { x, y }) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const dx = pts[i][0] - ax, dy = pts[i][1] - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), [0, 1]);
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

const arrow = (a, lit) => (a ? `<path class="c-arrow${lit ? " c-lit" : ""}" transform="translate(${n1(a.x)} ${n1(a.y)}) rotate(${a.turn.toFixed(0)})" d="M-5-7 4 0-5 7"/>` : "");

// Everything inside the <svg>. marks: [{ kind, at: [lon, lat], words, fade }]; layer: layerOf(); me: { at, metres, old }.
export function chartSvg({ cam, size, feature = null, steps = null, selected = null, bare = true, layer = null, marks = [], me = null, mpu = 1 }) {
  const on = ([lon, lat]) => place(cam, size, toWorld([lon, lat]));
  const out = [];
  for (const l of layer?.lines ?? []) out.push(path(`c-${l.kind}`, l.line.map(on)));
  if (feature) out.push(routeSvg(cam, size, { feature, steps, selected, bare }));
  for (const m of [...(layer?.marks ?? []), ...marks]) {
    const at = on(m.at);
    if (m.kind === "tag") at[0] = clamp(at[0], [64, size.w - 64]); // a stretch's own words stay whole at the edge
    if (at[0] < -40 || at[1] < -40 || at[0] > size.w + 40 || at[1] > size.h + 40) continue;
    out.push(mark(`c-${m.kind}`, at, SHAPES[m.kind], m.words && (m.kind !== "lot" && m.kind !== "seat" || cam.z >= 15) ? m.words : ""));
  }
  if (me) {
    const at = on(me.at);
    out.push(`<circle class="c-halo${me.old ? " c-old" : ""}" cx="${n1(at[0])}" cy="${n1(at[1])}" r="${n1(Math.max(18, ((me.metres || 0) / mpu) * scaleOf(cam)))}"/>`, mark(`c-me${me.old ? " c-old" : ""}`, at, `<circle r="9"/>`, me.old ? "Last position" : "You"));
  }
  return out.join("");
}

// The layers a route can show besides itself, and what each draws: { lines: [{ kind, line }], marks }.
// `rings` comes from the map code (lib/walk-rings.mjs), which works them out.
export const LAYERS = { parking: "Parking", walk: "Walking", shut: "Closures", wait: "Wait", seats: "Seats" };
export function layerOf(name, feature, { shapes = [], rings = [] } = {}) {
  const p = feature.properties;
  if (name === "parking") {
    const list = p.lots?.list ?? [];
    const boxed = p.boxedIn?.streets ?? [];
    return list.length || boxed.length ? { lines: boxed.map((line) => ({ kind: "boxed", line })), marks: list.map((l) => ({ kind: "lot", at: l.at, words: l.name })) } : null;
  }
  if (name === "walk") return { lines: rings.map((line) => ({ kind: "ring", line })), marks: [] };
  if (name === "shut") {
    const list = shapes ?? [];
    return list.length ? { lines: list.flatMap((s) => (s.lines ?? []).map((line) => ({ kind: "closed", line }))), marks: list.flatMap((s) => (s.points ?? []).map((at) => ({ kind: "shut", at }))) } : null;
  }
  if (name === "wait") {
    const w = waitStretches(feature);
    if (!w) return null;
    const lines = [["first", w.first], ["last", w.last]].map(([kind, [a, b]]) => ({ kind: `wait-${kind}`, line: slice(feature, a, b) }));
    return { lines, marks: lines.map((l, i) => ({ kind: "tag", at: l.line[l.line.length >> 1], words: ["Shortest wait", "Most time if late"][i] })) };
  }
  const s = p.sitDown;
  const seats = [...(s?.places ?? []), ...(s?.benches ?? [])];
  return seats.length ? { lines: [], marks: seats.map((q) => ({ kind: "seat", at: q.at, words: q.name })) } : null;
}

// The part of the line between two distances in miles, scaled as the legs are.
function slice(feature, from, to) {
  const { points } = traced(feature);
  const coords = feature.geometry.coordinates;
  const total = legSpans(feature.properties.legs).at(-1).to;
  const whole = lengthOf(points);
  let run = 0;
  const kept = [];
  coords.forEach((c, i) => {
    if (i) {
      const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      const a = (from / total) * whole, b = (to / total) * whole;
      const at = (d) => coords[i - 1].map((v, k) => v + ((d - run) / (len || 1)) * (c[k] - v));
      if (a > run && a <= run + len) kept.push(at(a));
      if (b >= run && b < run + len) kept.push(at(b));
      run += len;
      if (run >= a && run <= b) kept.push(c);
    } else if (from <= 0) kept.push(c);
  });
  return kept;
}
