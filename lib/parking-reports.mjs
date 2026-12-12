// Parking reports from people on the street: "full" or "spaces", near a route, fading after 30
// minutes. Readings from other people, never checked, always shown with their age. Pure and
// browser-safe. Positions are rounded to about 100 metres before they leave the phone.
import { sideOfRoute } from "./boxed-in.mjs";
import { ageText, CROWD_WORDS, LIVE_WORDS } from "./live-words.mjs";
import { callLive, liveBase, CROWD_LIMIT_MS } from "./live-fetch.mjs";
import { pack, cell as wireCell } from "./wire.mjs";

// Farther from the route than this and a report is refused, and not shown.
export const PARK_MAX_M = 1500;
export const PARK_WINDOW_MIN = 30;
export const PARK_SHOWN = 8;
export const PARK_STATES = ["full", "spaces"];
export const PARK_LABEL = "Reports from other people, not checked. They fade after 30 minutes.";
export const PARK_WORDS = {
  unreachable: "Could not reach the parking reports service. The rest of this page still works.",
  odd: "The parking reports service sent something this page could not read. The rest of this page still works.",
  far: "Parking reports are for near the route.",
  notSent: "Could not send the parking report.",
  slowDown: "Too many parking reports sent just now. Try again in a minute.",
};
// A report at its oldest is still drawn, faintly.
const FLOOR = 0.3;

// Opacity of a report's dot: 1 when new, falling to 0.3 at 30 minutes.
export function parkingOpacity(ageMinutes) {
  const a = Math.min(Math.max(Number.isFinite(ageMinutes) ? ageMinutes : PARK_WINDOW_MIN, 0), PARK_WINDOW_MIN);
  return Number((1 - (1 - FLOOR) * (a / PARK_WINDOW_MIN)).toFixed(3));
}

function distanceText(metres) {
  if (metres < 50) return "less than 50 m";
  if (metres < 1000) return `about ${Math.round(metres / 50) * 50} m`;
  return `about ${(metres / 1000).toFixed(1)} km`;
}

// "Full, about 300 m from the route, 12 minutes ago."
export function parkingLine(state, metres, ageMinutes) {
  return `${state === "full" ? "Full" : "Spaces"}, ${distanceText(metres)} from the route, ${ageText(ageMinutes)}.`;
}

// One shown cell: what the backend agreed on, or your own report until someone agrees.
function spotText(s, ageMinutes) {
  const where = `${distanceText(s.metres)} from the route, ${ageText(ageMinutes)}.`;
  if (s.mine) return `Your report: ${s.state}, ${where} It shows to others once someone else agrees.`;
  if (s.state === "mixed") return `Mixed reports: ${where}`;
  return `${s.count} ${s.count === 1 ? "report" : "reports"}: ${s.state}, ${where}`;
}

const cellPoint = (c) => {
  if (!wireCell.check(c).ok) return null;
  const [lat, lon] = c.split(",").map(Number);
  return { lat, lon };
};
export const cellOf = (point) => `${point.lat.toFixed(3)},${point.lon.toFixed(3)}`;

// A position and a state become one report for this parade (`o`), or say in words why not.
// `point` is { lat, lon }; it leaves the phone as its cell, rounded to about 100 metres.
export async function reportParking(live, coords, o, point, state, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS } = {}) {
  if (!live) return { skipped: true };
  if (!PARK_STATES.includes(state)) return { problem: PARK_WORDS.notSent };
  if (sideOfRoute(coords, [point.lon, point.lat]).metres > PARK_MAX_M) return { problem: PARK_WORDS.far };
  const cell = cellOf(point);
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: pack("parking", { o, cell, state }) };
  let res;
  try { res = await callLive(`${liveBase(live)}/v1/parking`, init, fetchFn, limitMs); } catch { return { problem: PARK_WORDS.notSent }; }
  if (res?.ok) return { sent: `Sent: ${state}, near here, rounded to about 100 metres.`, cell };
  if (res?.status === 429) return { problem: PARK_WORDS.slowDown };
  if (res?.status === 423) return { problem: LIVE_WORDS.paused };
  if (res?.status === 503) return { problem: LIVE_WORDS.resting };
  return { problem: PARK_WORDS.notSent };
}

// The one live read carries parking too: its failure, said in the parking block's own words.
export const parkingNote = (problem) => (problem === CROWD_WORDS.unreachable ? PARK_WORDS.unreachable : problem === CROWD_WORDS.odd ? PARK_WORDS.odd : problem);

// Spots (lat, lon, state, at, metres) become shown spots at this moment: age, words and opacity
// from the clock, nothing older than 30 minutes. Call it again as time passes.
export function ageParking(spots, now) {
  const out = [];
  for (const r of spots) {
    const age = (now - r.at) / 60000;
    if (age < -5 || age > PARK_WINDOW_MIN) continue;
    const ageMinutes = Math.max(0, Math.floor(age));
    out.push({ ...r, ageMinutes, opacity: parkingOpacity(ageMinutes), text: spotText(r, ageMinutes) });
  }
  return out;
}

// The live read's cells near this route, with your own reports no cell agrees with yet: nearest
// first, at most 8, none past 1,500 m. Ages are the server's plus the time since the answer, on the
// phone's clock; `mine` is [{ cell, state, at }] kept in memory.
export function parkingSpots({ cells, receivedAt, now, coords, mine = [] }) {
  const spots = [];
  const place = (c) => {
    const p = cellPoint(c);
    if (!p) return null;
    const metres = sideOfRoute(coords, [p.lon, p.lat]).metres;
    return metres > PARK_MAX_M ? null : { ...p, metres };
  };
  for (const c of Array.isArray(cells) ? cells : []) {
    const p = place(c.cell);
    if (p) spots.push({ ...p, cell: c.cell, state: c.state, count: c.count, at: receivedAt - c.age * 1000 });
  }
  const agreed = new Set(spots.map((s) => s.cell));
  for (const m of mine) {
    const p = agreed.has(m.cell) ? null : place(m.cell);
    if (p) spots.push({ ...p, cell: m.cell, state: m.state, count: 1, at: m.at, mine: true });
  }
  spots.sort((a, b) => a.metres - b.metres);
  return ageParking(spots, now).slice(0, PARK_SHOWN);
}
