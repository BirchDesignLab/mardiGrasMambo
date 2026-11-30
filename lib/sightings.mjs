// Sightings: where someone saw the front or the end of a parade, as a reading with its age.
// Never an arrival time: the page says what was seen and how long ago, nothing more. Pure and
// browser-safe. `at` is milliseconds since 1970; `miles` is along the route from its start.
import { alongRoute, legSpans } from "./along.mjs";
import { CLUSTER_MILES, CLUSTER_MS } from "./live.mjs";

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
  if (s.from === "crowd" && s.others) return s.count === 1 ? "1 other person saw" : `${s.count} other people saw`;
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
  const lead = s.from === "crowd" ? `${sightingLabel(s)} the ${s.kind}` : `${KIND_WORD[s.kind]} seen`;
  const base = `${lead} about ${s.miles.toFixed(1)} miles along${where}, ${ageText((now - s.at) / 60000)}.`;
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

const SENT_KEEP = 20; // earlier sent readings remembered per kind, so the crowd's count can leave them out

// What a kept sighting has sent before, as fresh { miles, at } readings: its own if sent, and the
// earlier sent ones it replaced.
function sentReadings(x, now) {
  const before = (Array.isArray(x?.sentBefore) ? x.sentBefore : []).filter((r) => Number.isFinite(r?.miles) && Number.isFinite(r?.at) && isFresh(r, now));
  return x?.sent === true ? [...before, { miles: x.miles, at: x.at }] : before;
}

// Keeps the latest sighting per kind and source, drops the stale. Returns a new list. A replaced
// sighting that was sent is remembered in `sentBefore`: the backend still counts it.
export function keepSighting(list, s, now) {
  const rest = (Array.isArray(list) ? list : []).filter((x) => valid(x) && isFresh(x, now));
  if (!valid(s) || !isFresh(s, now)) return rest;
  const same = (x) => x.kind === s.kind && x.from === s.from;
  const prior = rest.find(same);
  if (prior && prior.at > s.at) return rest;
  const { sentBefore: _drop, ...plain } = s;
  const carried = prior ? sentReadings(prior, now).filter((r) => !(r.at === s.at && r.miles === s.miles && s.sent === true)) : [];
  const next = carried.length ? { ...plain, sentBefore: carried.slice(-SENT_KEEP) } : plain;
  return [...rest.filter((x) => !same(x)), next];
}

// The sightings worth showing, newest first.
export function freshSightings(list, now) {
  return (Array.isArray(list) ? list : []).filter((s) => valid(s) && isFresh(s, now)).sort((a, b) => b.at - a.at);
}

// The crowd's count includes your own sent sightings when they fall in the same cluster. Take them out,
// so a reading is never shown as backed by someone else when it is only you: a crowd entry that was
// only you is dropped, the rest say "other people". `own` is this phone's list; `sent: true` marks
// a sighting the backend took; `sentBefore` holds earlier sent ones it replaced.
export function withoutYours(crowd, own) {
  const out = [];
  for (const c of Array.isArray(crowd) ? crowd : []) {
    const mine = (Array.isArray(own) ? own : []).filter((s) => s.from === "you" && s.kind === c.kind)
      .flatMap((s) => sentReadings(s, c.at))
      .filter((r) => Math.abs(r.miles - c.miles) <= CLUSTER_MILES && Math.abs(r.at - c.at) <= CLUSTER_MS).length;
    if (mine === 0) out.push(c);
    else if (c.count > mine) out.push({ ...c, count: c.count - mine, others: true });
  }
  return out;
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
  const crowd = s.from === "crowd" && Number.isInteger(s.count) ? ` x${s.count}` : "";
  return `${s.kind === "end" ? "E" : "F"} ${age}${crowd}`;
}

// ---- The crowd's sightings, from the backend ----
// Every call has a timeout, fails quietly into these words and is never retried in a loop. Nothing
// from the crowd is shown without its count and its age.
export const CROWD_LIMIT_MS = 8000;
export const CROWD_WORDS = {
  unreachable: "Could not reach the sightings service. Your own sightings still work.",
  odd: "The sightings service sent something this page could not read. Your own sightings still work.",
  notSent: "Could not send it to the sightings service. It is saved on this phone.",
  slowDown: "Too many sightings sent just now. It is saved on this phone; try again in a minute.",
  notToday: "The sightings service only takes sightings on the parade's date. It is saved on this phone.",
};

// A plain timer, not AbortSignal.timeout: older phones do not have it.
export async function callLive(url, init, fetchFn, limitMs) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limitMs);
  try { return await fetchFn(url, { ...init, signal: stop.signal }); } finally { clearTimeout(timer); }
}

// The pooled sightings of one parade: { sightings } (crowd sightings, maybe none) or { problem }.
// The backend's address with no trailing slash, so "https://x/" and "https://x" both work.
export const liveBase = (live) => String(live).replace(/\/+$/, "");

export async function fetchCrowd(live, parade, now, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS } = {}) {
  if (!live) return { sightings: [] };
  let res;
  try { res = await callLive(`${liveBase(live)}/sightings?parade=${encodeURIComponent(parade)}`, { cache: "no-store" }, fetchFn, limitMs); } catch { return { problem: CROWD_WORDS.unreachable }; }
  if (!res || !res.ok) return { problem: CROWD_WORDS.unreachable };
  let body;
  try { body = await res.json(); } catch { return { problem: CROWD_WORDS.odd }; }
  if (body === null || typeof body !== "object" || Array.isArray(body) || body.ok !== true) return { problem: CROWD_WORDS.odd };
  const sightings = [];
  for (const kind of KINDS) {
    const r = body[kind];
    if (r === null || r === undefined) continue;
    if (typeof r !== "object" || !Number.isFinite(r.miles) || r.miles < 0 || !Number.isFinite(r.at) || !Number.isInteger(r.count) || r.count < 1) return { problem: CROWD_WORDS.odd };
    const s = { parade, kind, miles: r.miles, at: r.at, from: "crowd", count: r.count };
    if (r.at <= now + 5 * 60000 && isFresh(s, now)) sightings.push(s);
  }
  return { sightings };
}

// Sends one of your own sightings, once: { sent: true }, { skipped: true } (no backend) or { problem }.
export async function postCrowd(live, s, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS } = {}) {
  if (!live) return { skipped: true };
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parade: s.parade, kind: s.kind, miles: s.miles }) };
  let res;
  try { res = await callLive(`${liveBase(live)}/sighting`, init, fetchFn, limitMs); } catch { return { problem: CROWD_WORDS.notSent }; }
  if (res?.ok) return { sent: true };
  if (res?.status === 429) return { problem: CROWD_WORDS.slowDown };
  if (res?.status === 409) return { problem: CROWD_WORDS.notToday };
  return { problem: CROWD_WORDS.notSent };
}
