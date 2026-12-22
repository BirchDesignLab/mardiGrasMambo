// The same-day status layer, reading side: what the backend says about today's runs (delayed,
// cancelled, moved...), read, worded and placed. Pure and browser-safe. Nothing is stored; the
// page asks again and shows only what it was just told, with its source and age.
import { shortDate } from "./view-model.mjs";
import { shouldRerender } from "./clock.mjs";
import { validStatusWeather, validate, occ, date as wireDate, str, https } from "./wire.mjs";

export const STATES = ["rolled", "delayed", "cancelled", "moved", "postponed", "ended"];

// How often the page asks while it is in front of someone, in milliseconds.
export const STATUS_INTERVAL_MS = 600000;

// A status older than this is not shown: it may no longer be true.
const MAX_AGE_MS = 12 * 3600000;

// The same limits the admin screen's set call has on the wire.
const SOURCE = str(1, 80);
const NOTE = str(1, 200);
const SOURCE_URL = https(300);
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isDate = (v) => wireDate.check(v).ok;
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// One status as the backend gives it (in the status list and in the live read), or null.
export function readStatus(s) {
  if (!isPlain(s) || !STATES.includes(s.state) || typeof s.at !== "string" || Number.isNaN(Date.parse(s.at))) return null;
  const source = SOURCE.check(s.source);
  if (!source.ok) return null;
  const note = NOTE.check(s.note);
  const url = SOURCE_URL.check(s.sourceUrl);
  return {
    state: s.state,
    note: note.ok ? note.value : null,
    ...(isDate(s.newDate) ? { newDate: s.newDate } : {}),
    source: source.value,
    ...(url.ok ? { sourceUrl: url.value } : {}),
    at: s.at,
  };
}

// The backend's answer to GET /v1/status?region=<id>&date=<date>, as { "<occurrence key>": status }.
// Keeps only what is well formed for this region and date; anything else reads as no statuses. A
// run moved onto the asked date is listed under its old date, so that status is kept too.
export function readStatusReply(json, { region, date }) {
  const none = {};
  if (!validate("status", { query: { region, date } }).ok) return none;
  if (!isPlain(json)) return none;
  if (json.ok === false || json.region !== region || json.date !== date) return none;
  const given = json.statuses;
  if (!isPlain(given)) return none;
  const out = {};
  for (const [key, raw] of Object.entries(given)) {
    if (!occ.check(key).ok) continue;
    const s = readStatus(raw);
    if (!s) continue;
    if (key.slice(-10) !== date && !(s.state === "moved" && s.newDate === date)) continue;
    out[key] = s;
  }
  return out;
}

export function readDay(json, asked) {
  const result = { statuses: readStatusReply(json, asked), note: "" };
  if (json?.weather && json.ok !== false && json.region === asked.region && json.date === asked.date &&
      isPlain(json.statuses) && validStatusWeather(json)) result.weather = json.weather;
  return result;
}

function ageText(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return `about ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

// A status's pieces, for a line or a banner: { state, word, note, source, sourceUrl, age }, or
// null when it is bad or too old to show. Only a delayed status carries its note, the source's own
// words; nothing here is a computed time.
export function statusParts(status, nowMs) {
  if (status === null || typeof status !== "object" || !STATES.includes(status.state) || !isText(status.source)) return null;
  const at = Date.parse(status.at);
  if (Number.isNaN(at) || !Number.isFinite(nowMs)) return null;
  const age = nowMs - at;
  if (age >= MAX_AGE_MS) return null;
  const { state } = status;
  const word = state === "moved" ? (isDate(status.newDate) ? `Moved to ${shortDate(status.newDate)}` : "Moved") : state === "cancelled" ? "Canceled" : `${state[0].toUpperCase()}${state.slice(1)}`;
  const note = state === "delayed" && isText(status.note) ? status.note.trim() : null;
  return { state, word, note, source: status.source.trim(), sourceUrl: status.sourceUrl ?? null, age: ageText(age) };
}

// The one line for a status: { state, text }, or null when it is bad or too old to show.
export function statusLine(status, nowMs) {
  const p = statusParts(status, nowMs);
  return p && { state: p.state, text: `${p.word}.${p.note ? ` "${p.note}"` : ""} From ${p.source}, ${p.age}.` };
}

// Each status under the row key it belongs on: its own key, and for a run moved onto another date
// also <id>@<new date>, the moved row's key. A status under the row's own key wins.
export function statusIndex(statuses) {
  const out = {};
  if (statuses === null || typeof statuses !== "object") return out;
  for (const [key, s] of Object.entries(statuses)) {
    if (s?.state === "moved" && isDate(s.newDate)) out[`${key.slice(0, key.lastIndexOf("@"))}@${s.newDate}`] ??= s;
  }
  for (const [key, s] of Object.entries(statuses)) out[key] = s;
  return out;
}

// The rows with the status of each one that has one: `now` and `liveStatus` added to those rows,
// every other field as it was. Rows without a status are returned as they are.
export function withStatus(rows, statuses, nowMs) {
  const index = statusIndex(statuses);
  return rows.map((r) => (typeof r.key === "string" && Object.hasOwn(index, r.key) ? { ...r, now: nowMs, liveStatus: index[r.key] } : r));
}

// A row's line, or null when it has no status or the status is too old.
export const lineOf = (row) => (row.liveStatus ? statusLine(row.liveStatus, row.now) : null);

// A cancelled or postponed run has nothing to see: its sighting buttons go.
export const hidesSightings = (row) => ["cancelled", "postponed"].includes(lineOf(row)?.state);

// When the page asks: at once when it is in front (on open and on resume), then every 600 seconds;
// never while hidden.
export function planStatusPoll({ visible }) {
  return { fetchNow: visible === true, intervalMs: visible === true ? STATUS_INTERVAL_MS : null };
}

// The backend is asked only with an address set and a row today.
export function statusWanted({ live, rows, today }) {
  return Boolean(live && rows.some((r) => r.date === today));
}

// What the lines say, leaving their ages out: a change here means the screen is drawn again; a
// change of age alone is written over the words in place.
export function statusSig(statuses, nowMs) {
  return JSON.stringify(Object.keys(statuses ?? {}).sort()
    .filter((k) => statusLine(statuses[k], nowMs) !== null)
    .map((k) => [k, statuses[k].state, statuses[k].note, statuses[k].newDate ?? null, statuses[k].source]));
}

const STATUS_VIEWS = new Set(["list", "day", "today", "parade", "route", "layers", "parking"]);

// Draw again only on the screens that show the line, only when it changed, and never over a form
// or work in flight (the clock's rule).
export function shouldRedrawStatus({ before, after, view, busy }) {
  if (!STATUS_VIEWS.has(view)) return false;
  return shouldRerender({ before: { today: before, season: "" }, after: { today: after, season: "" }, view, busy });
}
