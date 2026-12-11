// The same-day status layer, reading side: what the backend says about today's runs (delayed,
// cancelled, moved...), read, worded and placed. Pure and browser-safe. Nothing is stored; the
// page asks again and shows only what it was just told, with its source and age.
import { shortDate } from "./view-model.mjs";
import { shouldRerender } from "./clock.mjs";

export const STATES = ["rolled", "delayed", "cancelled", "moved", "postponed", "ended"];

// How often the page asks while it is in front of someone, in milliseconds.
export const STATUS_INTERVAL_MS = 600000;

// A status older than this is not shown: it may no longer be true.
const MAX_AGE_MS = 12 * 3600000;

const KEY = /^[a-z0-9][a-z0-9-]*@(\d{4}-\d{2}-\d{2})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isDate = (v) => typeof v === "string" && ISO_DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

// The backend's answer to GET /v1/status?region=<id>&date=<date>, as { "<occurrence key>": status }.
// Keeps only what is well formed for this region and date; anything else reads as no statuses.
export function readStatusReply(json, { region, date }) {
  const none = {};
  if (json === null || typeof json !== "object" || Array.isArray(json)) return none;
  if (json.ok === false || json.region !== region || json.date !== date) return none;
  const given = json.statuses;
  if (given === null || typeof given !== "object" || Array.isArray(given)) return none;
  const out = {};
  for (const [key, s] of Object.entries(given)) {
    const k = KEY.exec(key);
    if (!k || k[1] !== date) continue;
    if (s === null || typeof s !== "object" || Array.isArray(s)) continue;
    if (!STATES.includes(s.state) || !isText(s.source) || typeof s.at !== "string" || Number.isNaN(Date.parse(s.at))) continue;
    out[key] = {
      state: s.state,
      note: isText(s.note) ? s.note.trim() : null,
      ...(isDate(s.newDate) ? { newDate: s.newDate } : {}),
      source: s.source.trim(),
      at: s.at,
    };
  }
  return out;
}

function ageText(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return `about ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

// The one line for a status: { state, text }, or null when it is bad or too old to show.
// A delayed status quotes the source's own words; nothing here is a computed time.
export function statusLine(status, nowMs) {
  if (status === null || typeof status !== "object" || !STATES.includes(status.state) || !isText(status.source)) return null;
  const at = Date.parse(status.at);
  if (Number.isNaN(at) || !Number.isFinite(nowMs)) return null;
  const age = nowMs - at;
  if (age >= MAX_AGE_MS) return null;
  const { state } = status;
  const word = state === "moved" ? (isDate(status.newDate) ? `Moved to ${shortDate(status.newDate)}` : "Moved") : `${state[0].toUpperCase()}${state.slice(1)}`;
  const note = state === "delayed" && isText(status.note) ? ` "${status.note.trim()}"` : "";
  return { state, text: `${word}.${note} From ${status.source.trim()}, ${ageText(age)}.` };
}

// The rows with the status of each one that has a key in `statuses`: `now` and `liveStatus` added
// to those rows, every other field as it was. Rows without a status are returned as they are.
export function withStatus(rows, statuses, nowMs) {
  if (statuses === null || typeof statuses !== "object") return rows;
  return rows.map((r) => (typeof r.key === "string" && Object.hasOwn(statuses, r.key) ? { ...r, now: nowMs, liveStatus: statuses[r.key] } : r));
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

// The backend is asked only with the flag on, an address set and a row today.
export function statusWanted({ flagOn, live, rows, today }) {
  return Boolean(flagOn && live && rows.some((r) => r.date === today));
}

// What the lines say, leaving their ages out: a change here means the screen is drawn again; a
// change of age alone is written over the words in place.
export function statusSig(statuses, nowMs) {
  return JSON.stringify(Object.keys(statuses ?? {}).sort()
    .filter((k) => statusLine(statuses[k], nowMs) !== null)
    .map((k) => [k, statuses[k].state, statuses[k].note, statuses[k].newDate ?? null, statuses[k].source]));
}

const STATUS_VIEWS = new Set(["list", "today", "parade"]);

// Draw again only on the screens that show the line, only when it changed, and never over a form
// or work in flight (the clock's rule).
export function shouldRedrawStatus({ before, after, view, busy }) {
  if (!STATUS_VIEWS.has(view)) return false;
  return shouldRerender({ before: { today: before, season: "" }, after: { today: after, season: "" }, view, busy });
}
