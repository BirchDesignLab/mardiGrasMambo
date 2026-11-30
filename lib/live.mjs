// The rules for live readings: where the front and the end of a parade are, and whether a parking
// spot is full or has room. Pure and browser-safe: the page and the worker import this one file.
// A sighting is a reading with its age, never an arrival time. Nothing here predicts anything.
export const SIGHTING_KINDS = ["front", "end"];
export const PARKING_STATES = ["full", "spaces"];
export const MILES_MAX = 30;
export const MILES_STEP = 0.05;
export const CLUSTER_MILES = 0.25;
export const CLUSTER_MS = 15 * 60 * 1000;
export const SIGHTING_WINDOW_MS = 3 * 60 * 60 * 1000;
export const PARKING_WINDOW_MS = 30 * 60 * 1000;
export const RETAIN_MS = 24 * 60 * 60 * 1000;
export const RATE = { sighting: 6, parking: 4 }; // per sender per minute
export const DEFAULT_DAILY_CAP = 5000;

const ID = /^[a-z0-9-]{1,40}$/;

const round = (n, step) => Math.round(Math.round((n / step) * 1e6) / 1e6) * step;

export function validateSighting(input) {
  const i = input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = {};
  const parade = typeof i.parade === "string" && ID.test(i.parade) ? i.parade : null;
  if (parade === null) errors.parade = "Pick a parade from the list.";
  const kind = SIGHTING_KINDS.includes(i.kind) ? i.kind : null;
  if (kind === null) errors.kind = "Say front or end.";
  const ok = typeof i.miles === "number" && Number.isFinite(i.miles) && i.miles >= 0 && i.miles <= MILES_MAX;
  if (!ok) errors.miles = `Miles along the route, 0 to ${MILES_MAX}.`;
  if (Object.keys(errors).length) return { ok: false, errors, sighting: null };
  const miles = Number(round(i.miles, MILES_STEP).toFixed(2));
  return { ok: true, errors: {}, sighting: { parade, kind, miles } };
}

// `box` is { south, west, north, east }, built from the parade data's regions.
export function insideBox(lat, lon, box) {
  return Boolean(box) && lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

export function validateParking(input, box) {
  const i = input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = {};
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  let lat = null;
  let lon = null;
  if (num(i.lat) && num(i.lon)) {
    lat = Number(i.lat.toFixed(3));
    lon = Number(i.lon.toFixed(3));
    if (!insideBox(lat, lon, box)) errors.where = "That spot is outside the coast area.";
  } else {
    errors.where = "Needs a place.";
  }
  const state = PARKING_STATES.includes(i.state) ? i.state : null;
  if (state === null) errors.state = "Say full or spaces.";
  if (Object.keys(errors).length) return { ok: false, errors, parking: null };
  return { ok: true, errors: {}, parking: { lat, lon, state } };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Rows are { kind, miles, at } with `at` in ms. For each kind, the latest cluster: reports within
// CLUSTER_MILES and CLUSTER_MS of the newest one. Anything over 3 hours old is ignored.
export function poolSightings(rows, now) {
  const out = { front: null, end: null };
  for (const kind of SIGHTING_KINDS) {
    const live = rows.filter((r) => r.kind === kind && r.at <= now && now - r.at <= SIGHTING_WINDOW_MS);
    if (!live.length) continue;
    const newest = live.reduce((a, b) => (b.at > a.at ? b : a));
    const cluster = live.filter((r) => Math.abs(r.miles - newest.miles) <= CLUSTER_MILES && newest.at - r.at <= CLUSTER_MS);
    out[kind] = { miles: Number(median(cluster.map((r) => r.miles)).toFixed(3)), at: newest.at, count: cluster.length };
  }
  return out;
}

// Rows are { lat, lon, state, at }. Last 30 minutes only; one entry per spot, the newest.
export function freshParking(rows, now) {
  const bySpot = new Map();
  for (const r of rows) {
    if (r.at > now || now - r.at > PARKING_WINDOW_MS) continue;
    const key = `${r.lat},${r.lon}`;
    const held = bySpot.get(key);
    if (!held || r.at > held.at) bySpot.set(key, r);
  }
  return [...bySpot.values()]
    .sort((a, b) => b.at - a.at)
    .map((r) => ({ lat: r.lat, lon: r.lon, state: r.state, at: r.at, ageMinutes: Math.floor((now - r.at) / 60000) }));
}
