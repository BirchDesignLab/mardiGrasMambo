// Parking reports from people on the street: "full" or "spaces", near a route, fading after 30
// minutes. Readings from other people, never checked, always shown with their age. Pure and
// browser-safe. Positions are rounded to about 100 metres before they leave the phone.
import { sideOfRoute } from "./boxed-in.mjs";
import { callLive, ageText, liveBase, CROWD_LIMIT_MS } from "./sightings.mjs";

export const PARK_MAX_M = 1500; // farther from the route than this and a report is refused, and not shown
export const PARK_WINDOW_MIN = 30;
export const PARK_SHOWN = 8;
export const PARK_STATES = ["full", "spaces"];
export const PARK_LABEL = "Not checked, and your own reports show here too. They fade after 30 minutes.";
export const PARK_WORDS = {
  far: "Parking reports are for near the route.",
  unreachable: "Could not reach the parking reports service. The rest of this page still works.",
  odd: "The parking reports service sent something this page could not read. The rest of this page still works.",
  notSent: "Could not send the parking report.",
  slowDown: "Too many parking reports sent just now. Try again in a minute.",
};
const FLOOR = 0.3; // a report at its oldest is still drawn, faintly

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

// A position and a state become one report, or say in words why not. `point` is { lat, lon }.
export async function reportParking(live, coords, point, state, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS } = {}) {
  if (!live) return { skipped: true };
  if (!PARK_STATES.includes(state)) return { problem: PARK_WORDS.notSent };
  if (sideOfRoute(coords, [point.lon, point.lat]).metres > PARK_MAX_M) return { problem: PARK_WORDS.far };
  const payload = { lat: Number(point.lat.toFixed(3)), lon: Number(point.lon.toFixed(3)), state };
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) };
  let res;
  try { res = await callLive(`${liveBase(live)}/parking`, init, fetchFn, limitMs); } catch { return { problem: PARK_WORDS.notSent }; }
  if (res?.ok) return { sent: `Sent: ${state}, near here, rounded to about 100 metres.` };
  if (res?.status === 429) return { problem: PARK_WORDS.slowDown };
  return { problem: PARK_WORDS.notSent };
}

// Raw spots (lat, lon, state, at, metres) become shown spots at this moment: age, words and opacity
// from the clock, nothing older than 30 minutes. Call it again as time passes.
export function ageParking(spots, now) {
  const out = [];
  for (const r of spots) {
    const age = (now - r.at) / 60000;
    if (age < -5 || age > PARK_WINDOW_MIN) continue;
    const ageMinutes = Math.max(0, Math.floor(age));
    out.push({ ...r, ageMinutes, opacity: parkingOpacity(ageMinutes), text: parkingLine(r.state, r.metres, ageMinutes) });
  }
  return out;
}

const num = (v) => typeof v === "number" && Number.isFinite(v);

// The recent reports near this route: { spots } (nearest first, at most 8, maybe none) or { problem }.
// Each spot is { lat, lon, state, at, metres, ageMinutes, opacity, text }.
export async function fetchParking(live, coords, now, { fetchFn = globalThis.fetch, limitMs = CROWD_LIMIT_MS } = {}) {
  if (!live) return { spots: [] };
  let res;
  try { res = await callLive(`${liveBase(live)}/parking`, { cache: "no-store" }, fetchFn, limitMs); } catch { return { problem: PARK_WORDS.unreachable }; }
  if (!res || !res.ok) return { problem: PARK_WORDS.unreachable };
  let body;
  try { body = await res.json(); } catch { return { problem: PARK_WORDS.odd }; }
  if (body === null || typeof body !== "object" || Array.isArray(body) || body.ok !== true || !Array.isArray(body.spots)) return { problem: PARK_WORDS.odd };
  const spots = [];
  for (const r of body.spots) {
    if (r === null || typeof r !== "object" || !num(r.lat) || !num(r.lon) || !num(r.at) || !PARK_STATES.includes(r.state)) return { problem: PARK_WORDS.odd };
    const age = (now - r.at) / 60000;
    if (age < -5 || age > PARK_WINDOW_MIN) continue;
    const ageMinutes = Math.max(0, Math.floor(age));
    const metres = sideOfRoute(coords, [r.lon, r.lat]).metres;
    if (metres > PARK_MAX_M) continue;
    spots.push({ lat: r.lat, lon: r.lon, state: r.state, at: r.at, metres });
  }
  spots.sort((a, b) => a.metres - b.metres);
  return { spots: ageParking(spots.slice(0, PARK_SHOWN), now) };
}
