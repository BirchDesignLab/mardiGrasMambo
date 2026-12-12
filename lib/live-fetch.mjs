// The live read of one parade: the timed call, the backend's address, the reply's parse and the fetch.
import { pack, cell as wireCell } from "./wire.mjs";
import { readStatus } from "./status.mjs";
import { CROWD_WORDS, LIVE_WORDS, TRUSTED_WORDS } from "./live-words.mjs";

export const CROWD_LIMIT_MS = 8000;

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

export const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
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
