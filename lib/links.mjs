// Addresses in the hash, and the corrections link (the form lives on this page). Pure; no HTML.
const ID = /^[a-z0-9-]+$/;
const NUM = /^-?\d+(\.\d+)?$/;

function parseSpot(text) {
  const parts = text.split(",");
  if (parts.length !== 2 || !parts.every((p) => NUM.test(p))) return null;
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon };
}

function realDate(text) {
  const t = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === text;
}

function parseDay(date, pairText) {
  if (!realDate(date)) return { view: "list" };
  const out = { view: "day", date };
  const ids = pairText === undefined ? [] : pairText.split("+");
  if (ids.length === 2 && ids.every((id) => ID.test(id))) out.pair = ids;
  return out;
}

export function parseHash(hash) {
  const list = { view: "list" };
  if (typeof hash !== "string") return list;
  if (hash === "#/about") return { view: "about" };
  if (hash === "#/regions") return { view: "regions" };
  const r = /^#\/r\/([a-z][a-z0-9-]*)$/.exec(hash);
  if (r) return { view: "list", region: r[1] };
  if (hash === "#/bingo") return { view: "bingo" };
  if (hash === "#/first-time") return { view: "first-time" };
  if (hash === "#/parked") return { view: "parked" };
  if (hash === "#/today") return { view: "today" };
  if (hash === "#/saved") return { view: "saved" };
  if (hash === "#/admin") return { view: "admin" };
  const d = /^#\/day\/(\d{4}-\d{2}-\d{2})(?:\/([^/]*))?$/.exec(hash);
  if (d) return parseDay(d[1], d[2]);
  const s = /^#\/p\/([^/]*)\/sign\/(.*)$/.exec(hash);
  if (s && ID.test(s[1])) {
    const spot = parseSpot(s[2]);
    return spot ? { view: "sign", id: s[1], spot } : { view: "parade", id: s[1] };
  }
  const w = /^#\/p\/([^/]*)\/seen(?:\/(.*))?$/.exec(hash);
  if (w && ID.test(w[1])) {
    const out = { view: "parade", id: w[1] };
    const q = /^(front|end)\/(\d+\.\d\d)\/(\d{1,9})$/.exec(w[2] ?? "");
    if (q) out.seen = { kind: q[1], miles: Number(q[2]), atMinutes: Number(q[3]) };
    return out;
  }
  const m = /^#\/p\/([^/]*)(?:\/(fix|card|krewe-card|add-place)|\/at\/(.*))?$/.exec(hash);
  if (!m || !ID.test(m[1])) return list;
  if (m[2] === "fix") return { view: "fix", id: m[1] };
  if (m[2] === "krewe-card") return { view: "fix", id: m[1], form: "krewe-card" };
  if (m[2] === "add-place") return { view: "fix", id: m[1], form: "open-place" };
  if (m[2] === "card") return { view: "card", id: m[1] };
  const out = { view: "parade", id: m[1] };
  if (m[3] !== undefined) {
    const spot = parseSpot(m[3]);
    if (spot) out.spot = spot;
  }
  return out;
}

export const regionHash = (slug) => `#/r/${slug}`;

export const savedHash = () => "#/saved";

export function paradeHash(id) {
  return `#/p/${id}`;
}

export function dayHash(date, pair) {
  return pair ? `#/day/${date}/${pair[0]}+${pair[1]}` : `#/day/${date}`;
}

export function cardHash(id) {
  return `${paradeHash(id)}/card`;
}

// The form for one parade: a report of a mistake, or (`form`) a krewe card or a business to add.
export function fixHash(id, form = "fix") {
  return `${paradeHash(id)}/${{ "krewe-card": "krewe-card", "open-place": "add-place" }[form] ?? "fix"}`;
}

const round4 = (n) => Number(n.toFixed(4));

export function spotHash(id, lat, lon) {
  return `${paradeHash(id)}/at/${round4(lat)},${round4(lon)}`;
}

export function signHash(id, lat, lon) {
  return `${paradeHash(id)}/sign/${round4(lat)},${round4(lon)}`;
}

// A sighting passed on by text: which end of the parade, how far along, and when (minutes since 1970).
export function seenHash(id, kind, miles, atMinutes) {
  return `${paradeHash(id)}/seen/${kind}/${miles.toFixed(2)}/${atMinutes}`;
}

export function absolute(config, hash) {
  if (!config?.origin) return hash;
  return `${config.origin.replace(/\/+$/, "")}/${hash}`;
}

// Where reports are sent, or null when they cannot be. Only https, so a report never travels
// in the clear; plain http is allowed for this machine alone, for trying the form out.
export function reportAddress(config) {
  const c = config?.corrections;
  if (typeof c !== "string") return null;
  if (c.startsWith("https://")) return c;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(c) ? c : null;
}

export function correctionsLink(config, row) {
  return reportAddress(config) ? fixHash(row.id) : null;
}
