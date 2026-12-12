// The rules for live readings: where the front and the end of a parade are, and whether a parking
// spot is full or has room. Pure and browser-safe: the page and the worker import this one file.
// A sighting is a reading with its age, never an arrival time. Nothing here predicts anything.

// `box` is { south, west, north, east }.
export function insideBox(lat, lon, box) {
  return Boolean(box) && lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// The shared rules: the backend's intake and the page's polling read the same numbers.
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const POOL_MILES = 0.3;
export const POOL_MS = 20 * MINUTE;
export const SHOW_MS = 45 * MINUTE;
export const KEEP_MS = 3 * HOUR; // how far back the live read looks
export const BACK_MILES = 0.15;
export const OUTLIER_MILES = 0.4; // used from 4 readings up
export const END_AHEAD_MILES = 0.15;
export const ROUTE_SLACK_MILES = 0.1;
export const LATE_MAX_S = 1200;
export const PARK_MS = 30 * MINUTE;
export const PARK_QUORUM = 2;
export const PARK_MARGIN_M = 1500;
export const RETAIN_READINGS_MS = 23 * HOUR;
export const RETAIN_STATUS_MS = 7 * 24 * HOUR;
export const RETAIN_COUNTERS_MS = 2 * 24 * HOUR;
export const RETAIN_REPORTS_MS = 90 * 24 * HOUR; // unread corrections
export const CAPS = { sighting: { day: 5000, occurrence: 300 }, parking: { day: 3000, occurrence: 150 }, report: { day: 50 } };
export const POLL = { busy: 90, quiet: 120, closed: 600, min: 30, max: 600, backoffMax: 300 }; // seconds
export const OPEN_BEFORE_MIN = 45;
export const POLL_BEFORE_MIN = 90;
export const OPEN_FOR_H = 6;
export const NO_TIME_OPEN = "06:00";
export const NO_TIME_CLOSE = "23:59";

const wallFormats = new Map();
// The zone's wall clock at `ms`, read back as if it were UTC.
function wallAsUtc(ms, timeZone) {
  if (!wallFormats.has(timeZone)) {
    const opts = { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" };
    wallFormats.set(timeZone, new Intl.DateTimeFormat("en-US", opts));
  }
  const p = Object.fromEntries(wallFormats.get(timeZone).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// A local date and "HH:MM" in the zone, as ms. The second pass settles a day whose offset changes.
function zonedMs(date, hhmm, timeZone) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const first = asUtc - (wallAsUtc(asUtc, timeZone) - asUtc);
  return asUtc - (wallAsUtc(first, timeZone) - first);
}

// `occ.time` is the confirmed or usual start; the caller passes whichever the occurrence has.
export function liveWindow(occ, timeZone) {
  if (!occ.time) {
    const open = zonedMs(occ.date, NO_TIME_OPEN, timeZone);
    return { pollFrom: open, intakeFrom: open, until: zonedMs(occ.date, NO_TIME_CLOSE, timeZone) };
  }
  const start = zonedMs(occ.date, occ.time, timeZone);
  return { pollFrom: start - POLL_BEFORE_MIN * MINUTE, intakeFrom: start - OPEN_BEFORE_MIN * MINUTE, until: start + OPEN_FOR_H * HOUR };
}

// `which` is "poll" (the page asks) or "intake" (the backend takes readings).
export function inWindow(win, now, which) {
  const from = { poll: win.pollFrom, intake: win.intakeFrom }[which];
  if (from === undefined) throw new Error(`inWindow: unknown window ${which}`);
  return now >= from && now < win.until;
}

// Seconds until the next live read. `unchanged` counts answers in a row that changed nothing.
export function nextPollDelay({ serverPoll, unchanged = 0, random = Math.random }) {
  const asked = Number.isFinite(serverPoll) ? serverPoll : POLL.quiet;
  const base = Math.min(Math.max(asked, POLL.min), POLL.max);
  const times = Number.isFinite(unchanged) ? unchanged : 0;
  const backed = base * 2 ** Math.max(0, times - 1);
  const delay = Math.min(backed, Math.max(POLL.backoffMax, base));
  const jittered = Math.round(delay * (1 + (random() * 2 - 1) * 0.1));
  return Math.min(Math.max(jittered, POLL.min), POLL.max);
}

// ---- Pooling: what the live read shows. Rows come newest first, as the store gives them. ----
const SLACK = 1e-9; // miles at 0.01 steps meet a distance limit exactly; float sums must not push them out
const round2 = (n) => Math.round(n * 100 + 1e-6) / 100;

// The rows of `set` within POOL_MILES and POOL_MS of `r`, centred on their median with outliers
// dropped from 4 rows up.
function clusterAround(r, set) {
  let rows = set.filter((x) => Math.abs(x.miles - r.miles) <= POOL_MILES + SLACK && Math.abs(x.at - r.at) <= POOL_MS);
  let miles = median(rows.map((x) => x.miles));
  if (rows.length >= 4) {
    rows = rows.filter((x) => Math.abs(x.miles - miles) <= OUTLIER_MILES + SLACK);
    miles = median(rows.map((x) => x.miles));
  }
  return { miles, count: rows.length, at: Math.max(...rows.map((x) => x.at)), basis: rows.length >= 2 ? "crowd" : "single" };
}

// The cluster with the most rows; a tie goes to the one whose newest row is newest.
function winner(set) {
  let best = null;
  for (const r of set) {
    const c = clusterAround(r, set);
    if (!best || c.count > best.count || (c.count === best.count && c.at > best.at)) best = c;
  }
  return best;
}

// `rows` are one kind's { miles, at, trusted }. `routeMiles`, when known, is the most a reading can show.
export function poolKind(rows, now, { routeMiles } = {}) {
  const live = rows.filter((r) => r.at <= now && now - r.at <= KEEP_MS);
  const recent = live.filter((r) => now - r.at <= POOL_MS);
  const earlier = live.filter((r) => now - r.at > POOL_MS && now - r.at <= SHOW_MS);
  const old = live.filter((r) => now - r.at > SHOW_MS);
  const trusted = recent.find((r) => r.trusted);
  const w = trusted ? { miles: trusted.miles, count: 1, at: trusted.at, basis: "trusted", label: trusted.label } : winner(recent);
  const e = winner(earlier);
  // A single newer reading behind an agreed earlier one is held out: the front never runs backwards on one report.
  const shown = w && (!e || w.miles >= e.miles - BACK_MILES - SLACK || w.count >= 2) ? w : e ?? (old.length ? clusterAround(old[0], old) : null);
  if (!shown) return null;
  const miles = Number.isFinite(routeMiles) ? Math.min(shown.miles, routeMiles) : shown.miles;
  return { miles: round2(miles), count: shown.count, age: Math.floor((now - shown.at) / 1000), basis: shown.basis, ...(shown.basis === "trusted" && shown.label ? { label: shown.label } : {}) };
}

// `sightings` are { what, miles, at, trusted }; `parking` are { cell, state, at }.
export function poolLive(sightings, parking, now, { routeMiles } = {}) {
  const front = poolKind(sightings.filter((r) => r.what === "front"), now, { routeMiles });
  let end = poolKind(sightings.filter((r) => r.what === "end"), now, { routeMiles });
  if (front && end && end.basis !== "trusted" && end.miles > front.miles + END_AHEAD_MILES + SLACK) end = null;
  return { front, end, parking: parkingCells(parking, now) };
}

const PARK_CELLS_MAX = 60;

// A cell shows only when PARK_QUORUM reports agree; as many each way (PARK_QUORUM or more) is "mixed".
export function parkingCells(rows, now) {
  const cells = new Map();
  for (const r of rows) {
    if (r.at > now || now - r.at > PARK_MS) continue;
    if (!cells.has(r.cell)) cells.set(r.cell, { full: [], spaces: [] });
    cells.get(r.cell)[r.state]?.push(r.at);
  }
  const out = [];
  for (const [cell, { full, spaces }] of cells) {
    const newest = (list) => Math.max(...list);
    let shown = null;
    if (full.length === spaces.length && full.length >= PARK_QUORUM) shown = { state: "mixed", count: full.length * 2, at: newest([...full, ...spaces]) };
    else if (Math.max(full.length, spaces.length) >= PARK_QUORUM) {
      const [state, list] = full.length > spaces.length ? ["full", full] : ["spaces", spaces];
      shown = { state, count: list.length, at: newest(list) };
    }
    if (shown) out.push({ cell, state: shown.state, count: shown.count, at: shown.at });
  }
  return out
    .sort((a, b) => b.at - a.at)
    .slice(0, PARK_CELLS_MAX)
    .map(({ at, ...c }) => ({ ...c, age: Math.floor((now - at) / 1000) }));
}

const STATUS_BUSY_MS = 2 * HOUR;

// Seconds the page waits. `lastReading` is the newest reading's ms or null; `status` is { state, at }
// with `at` in ms, or null; `runState` is the written run's state; `min` is the backend's floor, when it has one.
export function pollFor({ now, win, lastReading, status, runState, min }) {
  const over = (status && (status.state === "ended" || status.state === "cancelled")) || runState === "cancelled" || runState === "postponed";
  let poll = POLL.quiet;
  if (over || !inWindow(win, now, "poll")) poll = POLL.closed;
  else if ((lastReading !== null && lastReading !== undefined && now - lastReading <= SHOW_MS) || (status && now - status.at <= STATUS_BUSY_MS)) poll = POLL.busy;
  return Number.isFinite(min) ? Math.max(poll, min) : poll;
}

// The rate limit's key: an IPv4 address whole, an IPv6 address cut to its first four groups (one
// home or phone network). Used for the limiter only and never written anywhere.
export function senderKey(request) {
  const ip = (request.headers.get("cf-connecting-ip") ?? "").trim().toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = null] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === null ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => (g.replace(/^0+/, "") || "0")).join(":");
}
