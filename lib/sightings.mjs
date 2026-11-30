// Sightings: where someone saw the front or the end of a parade, as a reading with its age.
// Never an arrival time: the page says what was seen and how long ago, nothing more. Pure and
// browser-safe. `at` is milliseconds since 1970; `miles` is along the route from its start.
import { alongRoute, legSpans } from "./along.mjs";

export const SIGHT_WINDOW_MIN = 360; // a sighting older than six hours is not shown or kept
export const SIGHT_MAX_OFF = 300; // metres from the route line; farther and the reading is refused
const METRES_PER_MILE = 1609.344;
const KINDS = ["front", "end"];
const KIND_WORD = { front: "Front", end: "End" };
const ROAD = 6371000;
const rad = (d) => (d * Math.PI) / 180;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ageText(minutes) {
  const m = Math.floor(minutes);
  if (!(m >= 1)) return "just now";
  if (m < 60) return `${plural(m, "minute")} ago`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${plural(h, "hour")}${rest ? ` ${plural(rest, "minute")}` : ""} ago`;
}

export function sightingLabel(s) {
  if (s.from === "link") return "A text link says";
  if (s.from === "crowd") return s.count === 1 ? "1 person saw" : `${s.count} people saw`;
  return "You saw";
}

// The street the route is on at `miles`, or null.
function streetAt(route, miles) {
  const legs = route?.legs ?? [];
  const spans = legSpans(legs);
  let i = spans.findIndex((s) => miles <= s.to + 1e-9);
  if (i < 0) i = spans.length - 1;
  return legs[i]?.along ?? null;
}

// "Front seen about 0.8 miles along, on Howard Avenue, 12 minutes ago." With a saved spot on the
// route (`spot` = { miles }), says whether it had passed it.
export function sightingText(s, route, now, spot, directionKnown = true) {
  const street = streetAt(route, s.miles);
  const where = street ? `, on ${street}` : "";
  const base = `${KIND_WORD[s.kind]} seen about ${s.miles.toFixed(1)} miles along${where}, ${ageText((now - s.at) / 60000)}.`;
  if (directionKnown === false || !spot || !Number.isFinite(spot.miles)) return base;
  return `${base} ${s.miles >= spot.miles ? "It had passed your spot." : "It had not reached your spot yet."}`;
}

// The point on the line `miles` along it, as [lon, lat]. Clamped to the line's two ends.
export function pointAlong(coords, legs, miles) {
  const spans = legSpans(legs);
  const legTotal = spans.length ? spans.at(-1).to : 0;
  const seg = [];
  let run = 0;
  for (let i = 1; i < coords.length; i++) {
    const lat0 = rad((coords[i][1] + coords[i - 1][1]) / 2);
    const len = Math.hypot(rad(coords[i][0] - coords[i - 1][0]) * ROAD * Math.cos(lat0), rad(coords[i][1] - coords[i - 1][1]) * ROAD);
    seg.push(len);
    run += len;
  }
  const want = legTotal > 0 ? (miles / legTotal) * run : (miles * METRES_PER_MILE);
  if (!(want > 0)) return [...coords[0]];
  let left = want;
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i]) {
      const t = seg[i] === 0 ? 0 : left / seg[i];
      return [coords[i][0] + t * (coords[i + 1][0] - coords[i][0]), coords[i][1] + t * (coords[i + 1][1] - coords[i][1])];
    }
    left -= seg[i];
  }
  return [...coords.at(-1)];
}

// A position reading becomes a sighting, or says in words why not.
export function snapSighting(coords, legs, point, kind, parade, now) {
  const at = alongRoute(coords, legs, point);
  if (at.offMetres > SIGHT_MAX_OFF) return { problem: `You look to be more than ${SIGHT_MAX_OFF} metres from the route.` };
  return { sighting: { parade, kind, miles: Math.round(at.miles * 100) / 100, at: now, from: "you" } };
}

// A sighting from a text link: { sighting }, or { old: true } past the window, or { bad: true }.
export function acceptLink(parade, seen, now, totalMiles) {
  const nowMin = Math.floor(now / 60000);
  if (!KINDS.includes(seen.kind) || !(seen.miles >= 0) || seen.miles > totalMiles + 0.05 || seen.atMinutes > nowMin + 5) return { bad: true };
  if (nowMin - seen.atMinutes > SIGHT_WINDOW_MIN) return { old: true };
  return { sighting: { parade, kind: seen.kind, miles: seen.miles, at: seen.atMinutes * 60000, from: "link" } };
}

const valid = (s) => s && typeof s === "object" && KINDS.includes(s.kind) && Number.isFinite(s.miles) && Number.isFinite(s.at);
const isFresh = (s, now) => now - s.at <= SIGHT_WINDOW_MIN * 60000;

// Keeps the latest sighting per kind and source, drops the stale. Returns a new list.
export function keepSighting(list, s, now) {
  const rest = (Array.isArray(list) ? list : []).filter((x) => valid(x) && isFresh(x, now));
  if (!valid(s) || !isFresh(s, now)) return rest;
  const same = (x) => x.kind === s.kind && x.from === s.from;
  const prior = rest.find(same);
  if (prior && prior.at > s.at) return rest;
  return [...rest.filter((x) => !same(x)), s];
}

// The sightings worth showing, newest first.
export function freshSightings(list, now) {
  return (Array.isArray(list) ? list : []).filter((s) => valid(s) && isFresh(s, now)).sort((a, b) => b.at - a.at);
}

// The text message: "Front passed Howard Avenue, 6:42 pm: <link>".
export function smsText(s, route, link, timeZone) {
  const street = streetAt(route, s.miles);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(s.at).replace(/\s/g, " ").toLowerCase();
  return `${KIND_WORD[s.kind]} passed ${street ?? `about ${s.miles.toFixed(1)} miles along`}, ${time}: ${link}`;
}

// The short label on the map: "F 12m", "E 1h5m", "F now".
export function markerText(s, now) {
  const m = Math.max(0, Math.floor((now - s.at) / 60000));
  const age = m < 1 ? "now" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ""}`;
  return `${s.kind === "end" ? "E" : "F"} ${age}`;
}
