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

export function parseHash(hash) {
  const list = { view: "list" };
  if (typeof hash !== "string") return list;
  if (hash === "#/about") return { view: "about" };
  const m = /^#\/p\/([^/]*)(?:\/(fix)|\/at\/(.*))?$/.exec(hash);
  if (!m || !ID.test(m[1])) return list;
  if (m[2] === "fix") return { view: "fix", id: m[1] };
  const out = { view: "parade", id: m[1] };
  if (m[3] !== undefined) {
    const spot = parseSpot(m[3]);
    if (spot) out.spot = spot;
  }
  return out;
}

export function paradeHash(id) {
  return `#/p/${id}`;
}

export function fixHash(id) {
  return `${paradeHash(id)}/fix`;
}

const round4 = (n) => Number(n.toFixed(4));

export function spotHash(id, lat, lon) {
  return `${paradeHash(id)}/at/${round4(lat)},${round4(lon)}`;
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
