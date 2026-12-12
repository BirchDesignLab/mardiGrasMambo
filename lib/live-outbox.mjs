// Sending one sighting and the late-sighting outbox: kept while there is no signal, sent within 20 minutes.
import { LATE_MAX_S } from "./live.mjs";
import { pack } from "./wire.mjs";
import { KINDS } from "./sightings.mjs";
import { CROWD_WORDS, LIVE_WORDS } from "./live-words.mjs";
import { CROWD_LIMIT_MS, callLive, isPlain, liveBase } from "./live-fetch.mjs";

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
