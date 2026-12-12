// Sightings: where someone saw the front or the end of a parade, as a reading with its age.
// Never an arrival time: the page says what was seen and how long ago, nothing more. Pure and
// browser-safe. `at` is milliseconds since 1970; `miles` is along the route from its start.
import { alongRoute, legSpans } from "./along.mjs";
import { POOL_MILES, POOL_MS, SHOW_MS, LATE_MAX_S, POLL, inWindow, nextPollDelay } from "./live.mjs";
import { pack, cell as wireCell } from "./wire.mjs";
import { readStatus } from "./status.mjs";

// A sighting older than six hours is not shown or kept; one farther than 300 m from the line is refused.
export const SIGHT_WINDOW_MIN = 360;
export const SIGHT_MAX_OFF = 300;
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
  return s.from === "link" ? "A text link says" : "You saw";
}

// The street the route is on at `miles`, or null.
function streetAt(route, miles) {
  const legs = route?.legs ?? [];
  const spans = legSpans(legs);
  let i = spans.findIndex((s) => miles <= s.to + 1e-9);
  if (i < 0) i = spans.length - 1;
  return legs[i]?.along ?? null;
}

// "about 0.8 miles along, on Howard Avenue", or on a loop or out-and-back route, where miles along
// could be either way past, "on this stretch, on Howard Avenue".
function whereText(route, miles, loop, street = true) {
  const name = street ? streetAt(route, miles) : null;
  return `${loop ? "on this stretch" : `about ${miles.toFixed(1)} miles along`}${name ? `, on ${name}` : ""}`;
}

const spotClaim = (miles, spot) => (miles >= spot.miles ? "It had passed your spot." : "It had not reached your spot yet.");
const hasSpot = (spot) => Boolean(spot) && Number.isFinite(spot.miles);

// "Front seen about 0.8 miles along, on Howard Avenue, 12 minutes ago." With a saved spot on the
// route (`spot` = { miles }), says whether it had passed it. `directionKnown` false reads as a loop.
export function sightingText(s, route, now, spot, directionKnown = true) {
  const base = `${KIND_WORD[s.kind]} seen ${whereText(route, s.miles, directionKnown === false)}, ${ageText((now - s.at) / 60000)}.`;
  if (directionKnown === false || !hasSpot(spot)) return base;
  return `${base} ${spotClaim(s.miles, spot)}`;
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

// Earlier sent readings remembered per kind, so the crowd's count can leave them out.
const SENT_KEEP = 20;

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
      .filter((r) => Math.abs(r.miles - c.miles) <= POOL_MILES && Math.abs(r.at - c.at) <= POOL_MS).length;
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


// ---- The live read: one cached answer per parade, from the backend ----
// Every call has a timeout, fails quietly into these words and is never retried in a loop. Nothing
// from other people is shown without its count, its basis and its age.
export const CROWD_LIMIT_MS = 8000;
export const CROWD_WORDS = {
  unreachable: "Could not reach the sightings service. Your own sightings still work.",
  odd: "The sightings service sent something this page could not read. Your own sightings still work.",
  notSent: "Could not send it to the sightings service. It is saved on this phone.",
  slowDown: "Too many sightings sent just now. It is saved on this phone; try again in a minute.",
  notToday: "The sightings service only takes sightings on the parade's date. It is saved on this phone.",
};
export const LIVE_WORDS = {
  noneYet: "No one has reported this parade yet. Most parades get no reports. Check the source for delays.",
  noRoute: "This route has no map yet, so live reports are off.",
  beforeWindow: "Live reports from people on the route show here from 90 minutes before the start.",
  paused: "Live reports are paused for this parade.",
  resting: "Live reports are resting. Everything else on this page works.",
  noSignal: "No signal. Your sighting is saved and will be sent if you get signal within 20 minutes.",
};
// A trusted reading says where it came from, by the label on the key that sent it, never a name.
export const TRUSTED_WORDS = { organiser: "From the parade's organisers", city: "From a city source", volunteer: "From a volunteer on the route" };
export const TRUSTED_DEFAULT = "From a trusted reporter";

const MAY_MOVE_MS = 15 * 60000;
const BASES = ["single", "crowd", "trusted"];
const PARK_CELL_STATES = ["full", "spaces", "mixed"];

// A plain timer, not AbortSignal.timeout: older phones do not have it.
export async function callLive(url, init, fetchFn, limitMs) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limitMs);
  try { return await fetchFn(url, { ...init, signal: stop.signal }); } finally { clearTimeout(timer); }
}

// The backend's address with no trailing slash, so "https://x/" and "https://x" both work.
export const liveBase = (live) => String(live).replace(/\/+$/, "");

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const wholeFrom = (v, min) => Number.isInteger(v) && v >= min;

function readReading(r) {
  if (r === null) return null;
  if (!isPlain(r) || !Number.isFinite(r.miles) || r.miles < 0 || !wholeFrom(r.count, 1) || !wholeFrom(r.age, 0) || !BASES.includes(r.basis)) return undefined;
  if (r.label !== undefined && !(r.basis === "trusted" && Object.hasOwn(TRUSTED_WORDS, r.label))) return undefined;
  return { miles: r.miles, count: r.count, age: r.age, basis: r.basis, ...(r.label ? { label: r.label } : {}) };
}

function readCell(c) {
  if (!isPlain(c) || !wireCell.check(c.cell).ok || !PARK_CELL_STATES.includes(c.state) || !wholeFrom(c.count, 1) || !wholeFrom(c.age, 0)) return null;
  return { cell: c.cell, state: c.state, count: c.count, age: c.age };
}

// The answer to GET /v1/live?o=, for the parade asked about, or null when it is not one.
export function readLive(body, o) {
  if (!isPlain(body) || body.ok !== true || body.v !== 1 || body.o !== o) return null;
  const front = readReading(body.front ?? null);
  const end = readReading(body.end ?? null);
  const cells = body.parking === null && body.rest === "paused" ? [] : body.parking;
  if (front === undefined || end === undefined || !Array.isArray(cells)) return null;
  const parking = cells.map(readCell);
  if (parking.includes(null) || !(Number.isFinite(body.poll) && body.poll > 0)) return null;
  const rest = body.rest ?? null;
  if (rest !== null && rest !== "paused") return null;
  return { o, status: readStatus(body.status), front, end, parking, poll: body.poll, rest };
}

// What a failure says: no signal keeps the old words; an answer that is not the backend's, or a
// fetch that fails while the phone has signal (an error page sent without the backend's CORS
// headers), means the backend is resting.
const isAbort = (err) => err?.name === "AbortError";

// The live read of one parade: { answer } or { problem }. `online` false asks nothing.
export async function fetchLive(live, o, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS, online = true } = {}) {
  if (!live) return { answer: null };
  if (online === false) return { problem: CROWD_WORDS.unreachable };
  let res;
  try { res = await callLive(`${liveBase(live)}/v1/live${pack("live", { o })}`, { cache: "no-store" }, fetchFn, limitMs); } catch (err) {
    return { problem: isAbort(err) ? CROWD_WORDS.unreachable : LIVE_WORDS.resting };
  }
  let body;
  try { body = await res.json(); } catch { return { problem: LIVE_WORDS.resting }; }
  if (!res.ok) return { problem: body?.error === "resting" ? LIVE_WORDS.resting : CROWD_WORDS.odd };
  const answer = readLive(body, o);
  return answer ? { answer } : { problem: CROWD_WORDS.odd };
}

// The words for one reading, from the server's age plus the seconds since the answer came, measured
// on the phone's own clock. Readings over 45 minutes old go under "Last report", without a headline.
// `own` is this phone's kept list: your sent readings are taken out of the count.
export function readingLines({ answer, receivedAt, now, route, spot, loop, own = [] }) {
  const items = [];
  const last = [];
  for (const kind of KINDS) {
    const r = answer?.[kind];
    if (!r) continue;
    const age = r.age + Math.max(0, Math.floor((now - receivedAt) / 1000));
    const at = now - age * 1000;
    let { count, basis } = r;
    if (basis !== "trusted") {
      const left = withoutYours([{ kind, miles: r.miles, at, count }], own);
      if (left.length === 0) continue;
      count = left[0].count;
      if (count === 1) basis = "single";
    }
    if (age * 1000 > SHOW_MS) {
      last.push({ kind, text: `${KIND_WORD[kind]} ${whereText(route, r.miles, loop, false)}, ${ageText(age / 60)}.` });
      continue;
    }
    const lead = basis === "trusted" ? TRUSTED_WORDS[r.label] ?? TRUSTED_DEFAULT : basis === "single" ? "1 report, not confirmed" : `${count} reports`;
    const words = [`${lead}: ${kind} ${whereText(route, r.miles, loop)}, ${ageText(age / 60)}.`];
    if (basis !== "single" && !loop && hasSpot(spot)) words.push(spotClaim(r.miles, spot));
    const old = age * 1000 >= MAY_MOVE_MS;
    if (old) words.push("It may have moved since.");
    items.push({ kind, miles: r.miles, at, count, text: words.join(" "), muted: basis === "single" || old });
  }
  return { items, last };
}

// The words for a send that got an answer from the server, by its error.
function sendProblem(status, body) {
  const error = body?.error;
  if (error === "busy" || status === 429) return CROWD_WORDS.slowDown;
  if (error === "not-open") return CROWD_WORDS.notToday;
  if (error === "paused") return LIVE_WORDS.paused;
  if (error === "resting" || body === undefined) return LIVE_WORDS.resting;
  return CROWD_WORDS.notSent;
}

// Sends one sighting: { sent: true }, { problem } when the server answered no, or { unsent: true }
// when no answer came (kept for the outbox). Always the public call.
export async function postSighting(live, { o, what, miles, seenAgo }, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS } = {}) {
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: pack("sighting", { o, what, miles, seenAgo }) };
  let res;
  try { res = await callLive(`${liveBase(live)}/v1/sighting`, init, fetchFn, limitMs); } catch { return { unsent: true }; }
  if (res?.ok) return { sent: true };
  let body;
  try { body = await res.json(); } catch { body = undefined; }
  return { problem: sendProblem(res?.status, body) };
}

// ---- Late sightings: kept while there is no signal, sent within 20 minutes with their real age ----
const OUTBOX_MAX = 20;
const validEntry = (e) => isPlain(e) && typeof e.parade === "string" && typeof e.o === "string" && KINDS.includes(e.what) && Number.isFinite(e.miles) && Number.isFinite(e.seenAt);

export function keepOutbox(list, entry) {
  const kept = (Array.isArray(list) ? list : []).filter(validEntry);
  return validEntry(entry) ? [...kept, entry].slice(-OUTBOX_MAX) : kept;
}

// Sends what is under 20 minutes old, oldest first, each with `seenAgo` in whole seconds (the
// phone's clock against itself). Any server answer removes an entry; no answer keeps it and the
// rest; older entries are dropped (they stay on the phone as your own sighting).
export async function flushOutbox(live, list, now, opts = {}) {
  const out = { left: [], sent: [], answered: [], dropped: [] };
  let quiet = false;
  for (const e of keepOutbox(list)) {
    const ms = now - e.seenAt;
    if (!(ms < LATE_MAX_S * 1000)) { out.dropped.push(e); continue; }
    if (quiet) { out.left.push(e); continue; }
    const got = await postSighting(live, { o: e.o, what: e.what, miles: e.miles, seenAgo: Math.max(0, Math.floor(ms / 1000)) }, opts);
    if (got.unsent) { quiet = true; out.left.push(e); continue; }
    out.answered.push(e);
    if (got.sent) out.sent.push(e);
  }
  return out;
}

// What an answer says, leaving out ages: two answers alike here changed nothing.
export const liveSig = (a) => JSON.stringify(a ? [a.status, a.rest, ...KINDS.map((k) => a[k] && [a[k].miles, a[k].count, a[k].basis]), a.parking.map((c) => [c.cell, c.state, c.count])] : null);

// The first poll waits past pollFrom longer than the live read's 20 second cache, so it never gets
// an answer cached before the window opened.
const FIRST_POLL_S = 30;
const FIRST_POLL_SPREAD_S = 60;

// The parade page's reads. `open` asks once whatever the hour (a morning cancellation shows);
// after that it asks only while the page is visible and inside the poll window, at the server's
// pace with backoff, never after the parade ends or is cancelled. The server's closed is final only
// once this window has had an open answer: before that it can be a cached or clock-skewed edge.
// `ask` resolves to fetchLive's result; times are the phone's clock in ms.
export function livePoller({ ask, win, now, setTimer, clearTimer, visible, random = Math.random, onAnswer }) {
  let timer = null;
  let lastAt = null;
  let serverPoll;
  let unchanged = 0;
  let sig = null;
  let closed = false;
  let seenOpen = false;
  let stopped = false;
  let asking = false;
  let delay = nextPollDelay({ serverPoll, unchanged, random }) * 1000;
  const firstAt = win.pollFrom + (FIRST_POLL_S + random() * FIRST_POLL_SPREAD_S) * 1000;
  const clear = () => { if (timer !== null) clearTimer(timer); timer = null; };
  function plan() {
    clear();
    const t = now();
    if (stopped || closed || asking || !visible() || t >= win.until) return;
    const due = Math.max(lastAt === null ? t : lastAt + delay, firstAt);
    timer = setTimer(tick, Math.max(0, due - t));
  }
  function tick() {
    timer = null;
    if (visible() && inWindow(win, now(), "poll")) read(); else plan();
  }
  async function read() {
    clear();
    asking = true;
    const got = await ask();
    asking = false;
    if (stopped) return;
    lastAt = now();
    if (got.answer) {
      const next = liveSig(got.answer);
      unchanged = next === sig ? unchanged + 1 : 0;
      sig = next;
      serverPoll = got.answer.poll;
      const ended = ["ended", "cancelled"].includes(got.answer.status?.state);
      const said = got.answer.poll >= POLL.closed;
      const inside = inWindow(win, lastAt, "poll");
      closed = ended || (said && inside && seenOpen);
      if (inside && !said) seenOpen = true;
    }
    delay = nextPollDelay({ serverPoll, unchanged, random }) * 1000;
    onAnswer(got);
    plan();
  }
  return {
    open: () => { if (!stopped) read(); },
    // Back to the tab: ask at once only when the last answer is older than the wait.
    resume() {
      if (stopped || closed || asking) return;
      if (inWindow(win, now(), "poll") && now() >= firstAt && (lastAt === null || now() - lastAt >= delay)) read(); else plan();
    },
    // A send of your own: ask again now, so the count on show can include it; never outside the window.
    refresh: () => { if (!stopped && !asking && inWindow(win, now(), "poll")) read(); },
    hide: clear,
    stop() { stopped = true; clear(); },
    get delay() { return delay; },
    get closed() { return closed; },
  };
}

// The page remounts on every redraw. A poller parked on unmount is taken back by the next mount of
// its occurrence in the same turn; one not taken back when `defer` runs is stopped (the page was left).
export function keepPoller(defer = queueMicrotask) {
  let held = null;
  let parked = false;
  return {
    take(o, make) {
      parked = false;
      if (held?.o === o) return held.p.resume();
      held?.p.stop();
      held = { o, p: make() };
      held.p.open();
    },
    park() {
      parked = true;
      held?.p.hide();
      defer(() => { if (parked) { held?.p.stop(); held = null; } });
    },
    get poller() { return held?.p ?? null; },
  };
}

// ---- Loops and out-and-back routes ----
const NEAR_M = 25;
const END_M = 402;
const APART_M = 400;
const STEP_M = 10;

// True when the line passes within 25 m of itself, more than a quarter mile from both ends, after at
// least 400 m of line: there, "miles along" could be either way past, so no claim is made.
export function routeIsAmbiguous(feature) {
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const lat0 = rad(coords.reduce((n, c) => n + c[1], 0) / coords.length);
  const xy = coords.map(([lon, lat]) => [rad(lon) * ROAD * Math.cos(lat0), rad(lat) * ROAD]);
  const pts = [];
  let along = 0;
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1];
    const len = Math.hypot(xy[i][0] - ax, xy[i][1] - ay);
    for (let d = 0; d < len; d += STEP_M) pts.push({ x: ax + ((xy[i][0] - ax) * d) / len, y: ay + ((xy[i][1] - ay) * d) / len, along: along + d });
    along += len;
  }
  pts.push({ x: xy.at(-1)[0], y: xy.at(-1)[1], along });
  const inner = pts.filter((p) => p.along > END_M && along - p.along > END_M);
  const grid = new Map();
  const cellOf = (v) => Math.floor(v / NEAR_M);
  for (const p of inner) {
    const k = `${cellOf(p.x)},${cellOf(p.y)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  for (const p of inner) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const q of grid.get(`${cellOf(p.x) + dx},${cellOf(p.y) + dy}`) ?? []) {
          if (q.along - p.along >= APART_M && Math.hypot(q.x - p.x, q.y - p.y) <= NEAR_M) return true;
        }
      }
    }
  }
  return false;
}
