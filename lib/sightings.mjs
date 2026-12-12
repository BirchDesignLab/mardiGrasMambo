// The kept sighting list: accept a link's reading, keep the latest per kind and source, and take your own out of the crowd's count.
import { POOL_MILES, POOL_MS } from "./live.mjs";

// A sighting older than six hours is not shown or kept.
export const SIGHT_WINDOW_MIN = 360;
export const KINDS = ["front", "end"];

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
