// Checks a traced route against the source it was written from, in place of a person looking at it
// on a map (issue 123). A route that passes is still shown as not checked by someone who knows the
// route; the page adds that a script checked it against the source. One that fails is not drawn.
//
//   connected  no gap over GAP_METRES between points: one line, no jumps
//   covered    at least COVER_SHARE of the address points in each named block range, moved onto
//              their street, lie within NEAR_METRES of the line: it runs along the streets and
//              blocks the source names (its first and last blocks, where it turns, are left out)
//   length     no longer than LENGTH_FACTOR times what the named blocks span, plus a little: it
//              does not wander off and back
import { metres, snap, legAddresses } from "./route-from-blocks.mjs";
import { feetWords } from "./distance-words.mjs";

// A straight block of open data can be long; a jump longer than this between two points is not.
export const GAP_METRES = 400;
// Each address is first moved onto its street (buildings sit back from wide avenues), then it
// must be this close to the line: wide enough for the far side of a divided avenue.
export const NEAR_METRES = 60;
export const COVER_SHARE = 0.85;
export const LENGTH_FACTOR = 1.5;
const MILE = 1609.344;

export function distanceToLine(p, coords) {
  let best = Infinity;
  const kx = Math.cos((p[1] * Math.PI) / 180);
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const dx = (b[0] - a[0]) * kx;
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * kx * dx + (p[1] - a[1]) * dy) / len)) : 0;
    best = Math.min(best, metres(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
  }
  return best;
}

// line: { coordinates, lengthMiles }. legs: [{ street, from, to }] (block ranges); legTurns: each
// leg's turns; ctx: { streets, addressesOn(street) }.
export function checkTrace(line, legs, legTurns, ctx) {
  const problems = [];
  const coords = line.coordinates;
  let gap = 0;
  for (let i = 1; i < coords.length; i++) gap = Math.max(gap, metres(coords[i - 1], coords[i]));
  if (gap > GAP_METRES) problems.push(`a gap of ${feetWords(gap)} in the line`);

  let span = 0;
  const cover = [];
  for (const [i, l] of legs.entries()) {
    // The first and last named blocks are only partly walked (the route turns mid-block), so a
    // leg is checked on the blocks between them.
    const pts = legAddresses({ ...l, from: l.from + 100, to: l.to - 100 }, legTurns[i], ctx);
    const ways = ctx.streets.filter((w) => w.name === l.street);
    if (pts.length < 2) continue; // nothing to check this street by (a stadium's drive)
    const near = pts.filter((a) => {
      const on = snap(a.at, ways);
      return on && distanceToLine(on, coords) <= NEAR_METRES;
    }).length;
    const share = near / pts.length;
    cover.push(`${l.street} ${Math.round(share * 100)}%`);
    if (share < COVER_SHARE) problems.push(`${l.street}: only ${Math.round(share * 100)}% of the named blocks lie along the line`);
    const all = legAddresses(l, legTurns[i], ctx);
    const lo = all.reduce((m, a) => (a.number < m.number ? a : m));
    const hi = all.reduce((m, a) => (a.number > m.number ? a : m));
    span += metres(lo.at, hi.at);
  }
  const allowed = (span * LENGTH_FACTOR + 400) / MILE;
  if (line.lengthMiles > allowed) problems.push(`${line.lengthMiles.toFixed(2)} miles long; the named blocks span about ${(span / MILE).toFixed(2)}`);

  return {
    passed: problems.length === 0,
    problems,
    detail: `blocks along the line: ${cover.join(", ")}; ${line.lengthMiles.toFixed(2)} miles traced, blocks span ${(span / MILE).toFixed(2)}`,
  };
}
