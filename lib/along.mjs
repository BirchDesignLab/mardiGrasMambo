// How far along: distances from the start of a route, for each stretch and for where you are.
// No clock times: nobody publishes how fast a parade moves or how long it takes to pass, so the
// page gives order and distance only (the developer's ruling). Pure and browser-safe.

const R = 6371000;
const METRES_PER_MILE = 1609.344;
const rad = (d) => (d * Math.PI) / 180;

const mi = (n) => n.toFixed(1);

// Each leg's span in miles from the start, from the legs' own lengths.
export function legSpans(legs) {
  let run = 0;
  return (Array.isArray(legs) ? legs : []).map((l) => {
    const from = run;
    run += Number(l.lengthMiles) || 0;
    return { from, to: run };
  });
}

// The words beside a leg: "from the start to 0.4 miles", "0.4 to 0.9 miles from the start".
export function spanText({ from, to }) {
  if (from < 0.05) return `from the start to ${mi(to)} miles`;
  return `${mi(from)} to ${mi(to)} miles from the start`;
}

// Where a point lies against the route: how far along it (miles from the start, measured along
// the line), how far off it (metres), the leg it is beside, and the route's whole length.
export function alongRoute(coords, legs, point) {
  const lat0 = rad(point.lat);
  const f = ([lon, lat]) => [rad(lon) * R * Math.cos(lat0), rad(lat) * R];
  const p = f([point.lon, point.lat]);
  const line = coords.map(f);
  let run = 0;
  let best = { off: Infinity, at: 0 };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (len * len)));
    const off = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (off < best.off) best = { off, at: run + t * len };
    run += len;
  }
  // The line's own length can differ a little from the legs' sum; scale to the legs so the two agree.
  const spans = legSpans(legs);
  const legTotal = spans.length ? spans.at(-1).to : run / METRES_PER_MILE;
  const miles = run === 0 ? 0 : (best.at / run) * legTotal;
  let leg = spans.findIndex((s) => miles <= s.to + 1e-9);
  if (leg < 0) leg = spans.length - 1;
  return { miles, offMetres: best.off, leg, totalMiles: legTotal };
}

const FAR = 400; // metres: farther than this from the line, "along" means little

// The sentence for where you are. `directionKnown` false: a loop that may run either way.
export function alongText({ miles, offMetres, leg, totalMiles }, legs, directionKnown = true) {
  if (offMetres > FAR) {
    const far = offMetres >= 1000 ? `${(offMetres / METRES_PER_MILE).toFixed(1)} miles` : `${Math.round(offMetres / 50) * 50} metres`;
    return `You are about ${far} from the route, too far to say where along it.`;
  }
  const street = legs?.[leg]?.along;
  const by = street ? ` (along ${street})` : "";
  const end = totalMiles - miles;
  if (directionKnown === false) {
    return `You are about ${mi(miles)} miles along the route from the start one way round, or ${mi(end)} miles the other${by}. Which way it runs is not published.`;
  }
  if (miles < 0.05) return `You are at the start of the route${by}: the front reaches you first.`;
  if (end < 0.05) return `You are at the end of the route${by}: the front reaches you last.`;
  return `You are about ${mi(miles)} miles along the route from the start${by}, ${mi(end)} miles before the end.`;
}

export const ALONG_FIRST = "The front reaches each stretch in this order. How fast it moves and how long the parade takes to pass you are not published, so this page gives no times.";

// The same, for a printed sign at a door; null when the door is too far off the route to say.
export function doorText({ miles, offMetres, leg, totalMiles }, legs, directionKnown = true) {
  if (offMetres > FAR) return null;
  const street = legs?.[leg]?.along;
  const by = street ? ` (along ${street})` : "";
  const end = totalMiles - miles;
  if (directionKnown === false) {
    return `This door is about ${mi(miles)} miles along the route from the start one way round, or ${mi(end)} miles the other${by}. Which way it runs is not published.`;
  }
  if (miles < 0.05) return `This door is at the start of the route${by}.`;
  if (end < 0.05) return `This door is at the end of the route${by}: the front reaches it last.`;
  return `This door is about ${mi(miles)} miles along the route from the start${by}. The front passes the start first, then reaches here.`;
}

// The part of the line between fromMiles and toMiles along it, as a list of [lon, lat]. Miles are
// scaled to the line the same way the legs are, so a stretch matches the legs' words. Clamped to the ends.
export function sliceAlong(coords, legs, fromMiles, toMiles) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const lat0 = rad((coords[i][1] + coords[i - 1][1]) / 2);
    cum.push(cum[i - 1] + Math.hypot(rad(coords[i][0] - coords[i - 1][0]) * R * Math.cos(lat0), rad(coords[i][1] - coords[i - 1][1]) * R));
  }
  const run = cum.at(-1);
  const spans = legSpans(legs);
  const legTotal = spans.length ? spans.at(-1).to : 0;
  const metres = (m) => Math.min(run, Math.max(0, legTotal > 0 ? (m / legTotal) * run : m * METRES_PER_MILE));
  const at = (m) => {
    let i = cum.findIndex((c, k) => k > 0 && c >= m);
    if (i < 1) i = coords.length - 1;
    const len = cum[i] - cum[i - 1];
    const t = len === 0 ? 0 : (m - cum[i - 1]) / len;
    return [coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1])];
  };
  const a = metres(Math.min(fromMiles, toMiles));
  const b = metres(Math.max(fromMiles, toMiles));
  return [at(a), ...coords.filter((_, k) => cum[k] > a && cum[k] < b), at(b)];
}
