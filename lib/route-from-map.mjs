// Reads a published route map (a vector PDF) against the open street data, with no one
// placing it by hand. Pure functions; the script that runs them is scripts/routes-from-maps.mjs.
//
// 1. Street labels: the map's turned text, glyph by glyph, joined into names ("S ROYAL ST").
// 2. Placing the map: where two labelled streets cross on the page (the lines through their
//    labels meet) is matched to where the same two streets meet in the open data. The best
//    fit of scale, turn and shift over those pairs (a random-sample search, then least squares)
//    puts every page point on the ground.
// 3. Checks: most street labels must land on their own street, and the traced route must run
//    along the map's route line, both ways round.
import { streetKey } from "./route-from-blocks.mjs";

const M_PER_DEG_LAT = 110574;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- page coordinates to metres

// A flat frame in metres around `origin` [lon, lat]: good to well under a metre across a city.
export function frame(origin) {
  const kx = 111320 * Math.cos(origin[1] * DEG);
  return {
    toM: ([lon, lat]) => [(lon - origin[0]) * kx, (lat - origin[1]) * M_PER_DEG_LAT],
    toLonLat: ([x, y]) => [origin[0] + x / kx, origin[1] + y / M_PER_DEG_LAT],
  };
}

// The similarity (scale, turn, shift) that best maps page points p onto ground points q, by
// least squares: qx = a px - b py + tx, qy = b px + a py + ty. Pairs: [{ p, q }], at least 2.
export function fitSimilarity(pairs) {
  const n = pairs.length;
  let mpx = 0, mpy = 0, mqx = 0, mqy = 0;
  for (const { p, q } of pairs) {
    mpx += p[0] / n; mpy += p[1] / n; mqx += q[0] / n; mqy += q[1] / n;
  }
  let sxx = 0, sab = 0, sba = 0;
  for (const { p, q } of pairs) {
    const px = p[0] - mpx, py = p[1] - mpy, qx = q[0] - mqx, qy = q[1] - mqy;
    sxx += px * px + py * py;
    sab += px * qx + py * qy;
    sba += px * qy - py * qx;
  }
  if (!sxx) return null;
  const a = sab / sxx;
  const b = sba / sxx;
  return { a, b, tx: mqx - a * mpx + b * mpy, ty: mqy - b * mpx - a * mpy };
}

export const apply = (t, [x, y]) => [t.a * x - t.b * y + t.tx, t.b * x + t.a * y + t.ty];
export const scaleOf = (t) => Math.hypot(t.a, t.b);
export const turnOf = (t) => Math.atan2(t.b, t.a) / DEG;

// ---------------------------------------------------------------- labels

// Glyphs drawn one after another at the same turn, each starting where the last one ended, are one
// label. A gap wider than a quarter of the text size is a space. Returns { text, centre, angle, size }.
export function labelsOf(items) {
  const labels = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    const text = cur.text.replace(/\s+/g, " ").trim();
    if (text) {
      const run = Math.hypot(cur.end[0] - cur.start[0], cur.end[1] - cur.start[1]);
      const [dx, dy] = [Math.cos(cur.angle), Math.sin(cur.angle)];
      const up = cur.size * 0.35;
      labels.push({ text, angle: cur.angle, size: cur.size, centre: [cur.start[0] + (dx * run) / 2 - dy * up, cur.start[1] + (dy * run) / 2 + dx * up] });
    }
    cur = null;
  };
  for (const it of items) {
    if (typeof it.angle !== "number" || !it.str) continue;
    const [dx, dy] = [Math.cos(it.angle), Math.sin(it.angle)];
    if (cur) {
      const along = (it.x - cur.end[0]) * dx + (it.y - cur.end[1]) * dy;
      const across = Math.abs(-(it.x - cur.end[0]) * dy + (it.y - cur.end[1]) * dx);
      const sameTurn = Math.abs(Math.sin(it.angle - cur.angle)) < 0.03 && Math.cos(it.angle - cur.angle) > 0;
      if (sameTurn && Math.abs(it.size - cur.size) < 0.5 && across < it.size * 0.4 && along > -it.size * 0.3 && along < it.size * 1.5) {
        if (along > it.size * 0.25 && !cur.text.endsWith(" ")) cur.text += " ";
        cur.text += it.str;
        cur.end = [it.x + dx * it.width, it.y + dy * it.width];
        continue;
      }
      close();
    }
    cur = { text: it.str, angle: it.angle, size: it.size, start: [it.x, it.y], end: [it.x + dx * it.width, it.y + dy * it.width] };
  }
  close();
  return labels;
}

// ---------------------------------------------------------------- the street data

// Node sets and lines per street name, from ways { name, nodes, geometry }, in metres.
export function streetIndex(ways, toM) {
  const byKey = new Map();
  for (const w of ways) {
    if (!w.name) continue;
    const key = streetKey(w.name);
    if (!byKey.has(key)) byKey.set(key, { names: new Set(), nodes: new Map(), lines: [] });
    const s = byKey.get(key);
    s.names.add(w.name);
    const pts = w.geometry.map(toM);
    w.nodes.forEach((id, i) => s.nodes.set(id, pts[i]));
    s.lines.push(pts);
  }
  return byKey;
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

export function distToLines(p, lines) {
  let best = Infinity;
  for (const line of lines) for (let i = 1; i < line.length; i++) best = Math.min(best, segDist(p, line[i - 1], line[i]));
  return best;
}

// Where two streets meet: the nodes they share.
function meetings(a, b) {
  const out = [];
  for (const [id, pt] of a.nodes) if (b.nodes.has(id)) out.push(pt);
  // A divided road meets a cross street twice, metres apart: one point is enough.
  return out.filter((pt, i) => out.slice(0, i).every((o) => Math.hypot(o[0] - pt[0], o[1] - pt[1]) > 60));
}

// Where the lines through two labels cross on the page, or null when they run nearly together.
function pageCrossing(l1, l2) {
  const [d1x, d1y] = [Math.cos(l1.angle), Math.sin(l1.angle)];
  const [d2x, d2y] = [Math.cos(l2.angle), Math.sin(l2.angle)];
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < Math.sin(50 * DEG)) return null;
  const [ex, ey] = [l2.centre[0] - l1.centre[0], l2.centre[1] - l1.centre[1]];
  const t = (ex * d2y - ey * d2x) / den;
  const s = (ex * d1y - ey * d1x) / den;
  return { p: [l1.centre[0] + t * d1x, l1.centre[1] + t * d1y], reach: Math.max(Math.abs(t), Math.abs(s)) };
}

// A seeded random number source, so a run gives the same answer every time.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Places the page on the ground. labels from labelsOf; index from streetIndex.
// Returns { transform, used, pairs, inliers } or { problem }.
// maxReach: how far (page points) from a label its line is trusted to stay on the street.
// tolerance: how close (metres) a fitted pair must land to count.
export function placeMap(labels, index, { maxReach = 120, tolerance = 25, tries = 4000, seed = 1 } = {}) {
  const named = labels.map((l) => ({ ...l, street: index.get(streetKey(l.text)) })).filter((l) => l.street);
  const pairs = [];
  for (let i = 0; i < named.length; i++) {
    for (let j = i + 1; j < named.length; j++) {
      const [a, b] = [named[i], named[j]];
      if (a.street === b.street) continue;
      const c = pageCrossing(a, b);
      if (!c || c.reach > maxReach) continue;
      for (const q of meetings(a.street, b.street)) pairs.push({ p: c.p, q, names: [a.text, b.text] });
    }
  }
  if (pairs.length < 4) return { problem: `only ${pairs.length} label crossings matched the street data` };

  const rand = rng(seed);
  let best = null;
  for (let k = 0; k < tries; k++) {
    const p1 = pairs[Math.floor(rand() * pairs.length)];
    const p2 = pairs[Math.floor(rand() * pairs.length)];
    if (Math.hypot(p1.p[0] - p2.p[0], p1.p[1] - p2.p[1]) < 40) continue;
    const t = fitSimilarity([p1, p2]);
    // North is up on a city route map: allow a small turn only.
    if (!t || Math.abs(turnOf(t)) > 10) continue;
    let count = 0;
    for (const pr of pairs) {
      const g = apply(t, pr.p);
      if (Math.hypot(g[0] - pr.q[0], g[1] - pr.q[1]) < tolerance) count++;
    }
    if (!best || count > best.count) best = { t, count };
  }
  if (!best) return { problem: "no fit kept north up" };
  // Refine on the pairs that agree, twice.
  let t = best.t;
  let inliers = [];
  for (let round = 0; round < 2; round++) {
    inliers = pairs.filter((pr) => {
      const g = apply(t, pr.p);
      return Math.hypot(g[0] - pr.q[0], g[1] - pr.q[1]) < tolerance;
    });
    if (inliers.length < 3) return { problem: `only ${inliers.length} label crossings agree on where the map sits` };
    t = fitSimilarity(inliers);
  }
  return { transform: t, used: named.length, pairs: pairs.length, inliers: inliers.length };
}

// How many named labels land on their own street once placed. Returns { near, of, share }.
export function labelsOnStreets(labels, index, transform, { within = 35 } = {}) {
  let near = 0;
  let of = 0;
  for (const l of labels) {
    const s = index.get(streetKey(l.text));
    if (!s) continue;
    of++;
    if (distToLines(apply(transform, l.centre), s.lines) <= within) near++;
  }
  return { near, of, share: of ? near / of : 0 };
}

// ---------------------------------------------------------------- the route line

const close3 = (c, want, tol = 0.08) => c.every((v, i) => Math.abs(v - want[i]) <= tol);

// The route's subpaths: strokes of the route colour, at least `minWidth` wide, inside `box`
// [x0, y0, x1, y1] when given, and none of their points within 30 page points of a point in
// `away` (the legend's word "Route", beside its sample line).
export function routeStrokes(strokes, colour, { minWidth = 2, box = null, away = [] } = {}) {
  const inside = (p) => !box || (p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
  const clear = (p) => away.every((a) => Math.hypot(p[0] - a[0], p[1] - a[1]) > 30);
  return strokes
    .filter((s) => s.width >= minWidth && close3(s.colour, colour))
    .flatMap((s) => s.subpaths)
    .filter((sp) => sp.every(inside) && sp.every(clear));
}

// Points every `step` metres along lines (each a list of points in metres).
export function sample(lines, step = 10) {
  const out = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(len / step));
      for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    if (line.length) out.push(line[line.length - 1]);
  }
  return out;
}

// Points every `step` metres along one line, each with the unit heading of its piece.
function sampleWithHeading(line, step = 10) {
  const out = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) out.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], dir });
  }
  return out;
}

// The nearest piece of any of `lines` to p: { d, dir } with its unit heading.
function nearestSegment(p, lines) {
  let best = { d: Infinity, dir: [1, 0] };
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const d = segDist(p, line[i - 1], line[i]);
      if (d < best.d) {
        const [dx, dy] = [line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]];
        const len = Math.hypot(dx, dy) || 1;
        best = { d, dir: [dx / len, dy / len] };
      }
    }
  }
  return best;
}

// The traced line against the map's line, both in metres: how far each strays from the other.
// Returns { mapToTrace, traceToMap } (largest distances, metres) and `far`, the map's points
// more than `within` metres from the trace, run together into stretches with their length.
export function compareLines(mapLines, traceLine, { within = 50 } = {}) {
  const mapPts = sample(mapLines);
  const tracePts = sample([traceLine]);
  let mapToTrace = 0;
  const far = [];
  let run = null;
  for (const p of mapPts) {
    const d = distToLines(p, [traceLine]);
    mapToTrace = Math.max(mapToTrace, d);
    if (d > within) {
      if (!run) far.push((run = { from: p, to: p, metres: 0, worst: d }));
      else {
        run.metres += Math.hypot(p[0] - run.to[0], p[1] - run.to[1]);
        run.to = p;
        run.worst = Math.max(run.worst, d);
      }
    } else run = null;
  }
  let traceToMap = 0;
  for (const p of tracePts) traceToMap = Math.max(traceToMap, distToLines(p, mapLines));
  return { mapToTrace, traceToMap, far };
}

// The page point of a word on the map ("START", "FINISH"): the centre of the first label that
// reads exactly that. Null when there is none.
export function wordAt(labels, word) {
  const l = labels.find((x) => x.text.toUpperCase() === word.toUpperCase());
  return l ? l.centre : null;
}

// The route's pieces joined into one line, starting from the end nearest `start`: each next piece
// is the one with an end nearest the line's end so far (turned round when needed).
export function chain(lines, start) {
  const left = lines.map((l) => [...l]);
  if (!left.length) return [];
  let first = 0;
  let flip = false;
  let bestD = Infinity;
  left.forEach((l, i) => {
    for (const [end, f] of [[l[0], false], [l[l.length - 1], true]]) {
      const d = start ? Math.hypot(end[0] - start[0], end[1] - start[1]) : 0;
      if (d < bestD) [bestD, first, flip] = [d, i, f];
    }
  });
  let line = left.splice(first, 1)[0];
  if (flip) line.reverse();
  while (left.length) {
    const tail = line[line.length - 1];
    let pick = 0;
    let rev = false;
    let d0 = Infinity;
    left.forEach((l, i) => {
      for (const [end, r] of [[l[0], false], [l[l.length - 1], true]]) {
        const d = Math.hypot(end[0] - tail[0], end[1] - tail[1]);
        if (d < d0) [d0, pick, rev] = [d, i, r];
      }
    });
    const next = left.splice(pick, 1)[0];
    if (rev) next.reverse();
    line = line.concat(next);
  }
  return line;
}

// The streets a line (metres) runs along, in order: each point every 10 m takes the nearest street
// within `within` metres; a street held for less than `minRun` metres is a crossing, not a leg.
// Returns [{ key, names, metres }].
export function streetsAlong(line, index, { within = 60, minRun = 50, turnPenalty = 40 } = {}) {
  const runs = [];
  const prev = [];
  const pad = within + 200;
  const [x0, y0, x1, y1] = [Math.min(...line.map((p) => p[0])) - pad, Math.min(...line.map((p) => p[1])) - pad, Math.max(...line.map((p) => p[0])) + pad, Math.max(...line.map((p) => p[1])) + pad];
  const nearby = [...index].filter(([, s]) => s.lines.some((l) => l.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)));
  for (const { p, dir } of sampleWithHeading(line)) {
    let best = null;
    for (const [key, s] of nearby) {
      const near = nearestSegment(p, s.lines);
      if (near.d > within) continue;
      // A street the line crosses counts as farther than one it runs beside: a route drawn a little
      // off its street (beside the same route going the other way) still reads as that street.
      const across = Math.abs(dir[0] * near.dir[1] - dir[1] * near.dir[0]);
      const score = near.d + turnPenalty * across;
      if (!best || score < best.score) best = { key, s, score };
    }
    const key = best?.key ?? null;
    const last = runs[runs.length - 1];
    const step = prev.length ? Math.hypot(p[0] - prev[0], p[1] - prev[1]) : 0;
    prev[0] = p[0];
    prev[1] = p[1];
    if (last && last.key === key) last.metres += step;
    else runs.push({ key, names: best ? [...best.s.names] : [], metres: step });
  }
  // Drop short runs, then join neighbours left with the same street.
  const kept = runs.filter((r) => r.key && r.metres >= minRun);
  const out = [];
  for (const r of kept) {
    const last = out[out.length - 1];
    if (last && last.key === r.key) last.metres += r.metres;
    else out.push({ ...r });
  }
  return out;
}

// A street's name without the side of town in front: "North Royal Street" is "Royal Street". The
// halves of one street are one leg; the definition lists the halves as aliases.
export const baseName = (name) => String(name).replace(/^(North|South|East|West) /, "");

// The runs from streetsAlong as the streets of a definition, in order: halves of a street joined,
// and short runs dropped where the line only brushes a street at a corner. A short run between two
// streets that meet, or a short last run off a street it meets, is such a brush. `meets(a, b)` says
// whether two streets (base names) share a corner. Returns [{ street, metres }].
export function streetsInOrder(runs, meets, { short = 100 } = {}) {
  let list = [];
  for (const r of runs) {
    const street = baseName(r.names[0]);
    const last = list[list.length - 1];
    if (last && last.street === street) last.metres += r.metres;
    else list.push({ street, metres: r.metres });
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 1; i < list.length; i++) {
      const r = list[i];
      if (r.metres >= short) continue;
      const prev = list[i - 1];
      const next = list[i + 1];
      if ((next && meets(prev.street, next.street) && prev.street !== next.street) || (!next && meets(prev.street, r.street))) {
        list.splice(i, 1);
        // Neighbours left with the same street become one.
        if (next && list[i - 1].street === list[i]?.street) {
          list[i - 1].metres += list[i].metres;
          list.splice(i, 1);
        }
        changed = true;
        break;
      }
    }
  }
  list = list.filter((r, i) => i === 0 || r.street !== list[i - 1].street);
  return list;
}

// The end of the route's lines nearest to a page point.
export function nearestEnd(lines, p) {
  let best = null;
  for (const line of lines) {
    for (const e of [line[0], line[line.length - 1]]) {
      const d = Math.hypot(e[0] - p[0], e[1] - p[1]);
      if (!best || d < best.d) best = { e, d };
    }
  }
  return best?.e ?? null;
}
