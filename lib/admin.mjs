// Who may do what on the admin screen. Pure and browser-safe: the screen, the worker and the
// scripts import this one file, so they cannot drift apart.
//
// There are no accounts. Each device has its own key: 32 random bytes, shown once when made. The
// worker keeps only the key's SHA-256 beside { name, label, capabilities, scope, expires }, and one
// check, can(key, capability, target), decides every admin call.
export const CAPABILITIES = {
  "live:post": "Send front and end readings that show as trusted",
  "live:status": "Post a same-day status",
  "live:hide": "Pause or clear live readings",
  "reports:read": "Read and close visitors' corrections",
  "notes:read": "Read every note in scope",
  "notes:write": "Send notes and photos, mark them used; see your own",
  "flags:device": "Turn unfinished features on for this device",
  "keys:manage": "Make and revoke keys",
};

// Screen conveniences for making a key; a key stores its capabilities, never a preset's name.
export const PRESETS = {
  owner: Object.keys(CAPABILITIES),
  status: ["live:status", "live:hide", "reports:read"],
  qa: ["notes:write"],
};

// The words a trusted reading shows for where it came from, chosen per key; never a person's name.
export const LABELS = {
  organiser: "From the parade's organisers",
  city: "From a city source",
  volunteer: "From a volunteer on the route",
};

// The old screen's roles, kept until the screen and the key script move to capabilities.
export const ROLES = {
  owner: ["notes:add", "notes:read", "notes:read-all", "notes:update", "keys:manage", "flags:device"],
  qa: ["notes:add", "notes:read"],
};
export const ROLE_LABELS = { owner: "Owner", qa: "QA" };
export const roleCan = (role, capability) => Object.hasOwn(ROLES, role) && ROLES[role].includes(capability);
export const capabilitiesOf = (role) => (Object.hasOwn(ROLES, role) ? [...ROLES[role]] : []);

const DAY_MS = 86_400_000;
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// A scope list's name, and the target field it is matched against.
const DIMENSIONS = [["regions", "region"], ["events", "event"], ["organisers", "organiser"]];

// `target` is { region?, event?, organiser? }. A key with any scope reaches a target when one listed
// dimension holds it, and never reaches a call asked with no target. Anything malformed is refused.
export function can(key, capability, target = null, now = Date.now()) {
  if (!isPlain(key) || key.revoked != null) return false;
  if (!Number.isFinite(key.expires) || now >= key.expires) return false;
  if (!Object.hasOwn(CAPABILITIES, capability) || !Array.isArray(key.capabilities) || !key.capabilities.includes(capability)) return false;
  if (!isPlain(key.scope)) return false;
  if (Object.keys(key.scope).length === 0) return true;
  if (!isPlain(target)) return false;
  return DIMENSIONS.some(([list, field]) => typeof target[field] === "string" && Array.isArray(key.scope[list]) && key.scope[list].includes(target[field]));
}

// A key is "mk_" and 43 characters of base64url (32 bytes). The prefix makes a pasted key easy to spot.
export const KEY_PATTERN = /^mk_[A-Za-z0-9_-]{43}$/;

const base64url = (bytes) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export function newKey(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return `mk_${base64url(random(32))}`;
}

// A random id for a key or a note: 16 bytes as hex.
export function newId(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return hex(random(16));
}

// The key's SHA-256 as hex. Keys are random, so a plain hash is enough: there is nothing to guess.
export async function keyHash(key) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
}

// The bearer key from an Authorization header, or null.
export function bearer(header) {
  const m = /^Bearer\s+(\S+)$/.exec(header ?? "");
  return m && KEY_PATTERN.test(m[1]) ? m[1] : null;
}

export const KEY_NAME = /^[A-Za-z0-9 ._-]{1,40}$/;
export const EXPIRES_MAX_DAYS = 400;
export const EXPIRES_DEFAULT_DAYS = 120;
const SCOPE_ID = /^[a-z0-9-]{1,60}$/;
const SCOPE_MAX = 100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Each piece answers the clean value, or null when refused.
export function validName(v) {
  const name = typeof v === "string" ? v.trim() : "";
  return KEY_NAME.test(name) ? name : null;
}

// A non-empty subset of `held`, in CAPABILITIES' order.
export function validCapabilities(list, held = Object.keys(CAPABILITIES)) {
  if (!Array.isArray(list) || list.length === 0) return null;
  if (!list.every((c) => typeof c === "string" && Object.hasOwn(CAPABILITIES, c) && held.includes(c))) return null;
  return Object.keys(CAPABILITIES).filter((c) => list.includes(c));
}

// null is no scope. An empty list is dropped, so it can never read as a narrower scope than it is.
// A scoped maker may only narrow its own lists: no scope, or a list it has none of, would widen it.
export function validScope(scope, makerScope = {}) {
  if (!isPlain(makerScope)) return null;
  const makerScoped = Object.keys(makerScope).length > 0;
  if (scope === null) return makerScoped ? null : {};
  if (!isPlain(scope)) return null;
  const known = new Set(DIMENSIONS.map(([list]) => list));
  if (!Object.keys(scope).every((k) => known.has(k))) return null;
  const out = {};
  for (const [list] of DIMENSIONS) {
    const ids = scope[list];
    if (ids === undefined) continue;
    if (!Array.isArray(ids) || ids.length > SCOPE_MAX || !ids.every((id) => typeof id === "string" && SCOPE_ID.test(id))) return null;
    if (ids.length) out[list] = [...new Set(ids)];
  }
  if (!makerScoped) return out;
  if (Object.keys(out).length === 0) return null;
  const within = Object.entries(out).every(([list, ids]) => Array.isArray(makerScope[list]) && ids.every((id) => makerScope[list].includes(id)));
  return within ? out : null;
}

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

// A date (UTC) runs to its end; null is the default length. Never past `cap` (the maker's expiry),
// never before today, never more than EXPIRES_MAX_DAYS ahead. Answers milliseconds.
export function validExpires(v, now, cap = Infinity) {
  if (v === null) return Math.min(now + EXPIRES_DEFAULT_DAYS * DAY_MS, cap);
  if (typeof v !== "string" || !DATE.test(v)) return null;
  const start = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(start) || dayOf(start) !== v) return null;
  if (v < dayOf(now) || v > dayOf(now + EXPIRES_MAX_DAYS * DAY_MS)) return null;
  if (Number.isFinite(cap) && v > dayOf(cap - 1)) return null;
  return Math.min(start + DAY_MS, cap);
}

// `input` is { name, label, capabilities, scope, expires } as sent (scope and expires may be null);
// `maker` is the key making it. Answers the stored shape: expires in milliseconds, scope an object.
export function validateNewKey(input, maker, now) {
  const i = isPlain(input) ? input : {};
  const errors = {};
  const name = validName(i.name);
  if (name === null) errors.name = "A name for the device: letters, numbers, spaces, dots, dashes; up to 40.";
  const label = typeof i.label === "string" && Object.hasOwn(LABELS, i.label) ? i.label : null;
  if (label === null) errors.label = `One of: ${Object.keys(LABELS).join(", ")}.`;
  const capabilities = validCapabilities(i.capabilities, Array.isArray(maker?.capabilities) ? maker.capabilities : []);
  if (capabilities === null) errors.capabilities = "At least one capability, each one this key holds.";
  const scope = validScope(i.scope, maker?.scope);
  if (scope === null) errors.scope = "Regions, events or organisers, each within this key's own scope.";
  const expires = Number.isFinite(maker?.expires) ? validExpires(i.expires, now, maker.expires) : null;
  if (expires === null) errors.expires = `A date from today, at most ${EXPIRES_MAX_DAYS} days ahead and not after this key's own expiry.`;
  if (Object.keys(errors).length) return { ok: false, errors, value: null };
  return { ok: true, errors: {}, value: { name, label, capabilities, scope, expires } };
}

// The old screen's key script, until it makes keys in the new shape.
export function validateRoleKey(input) {
  const i = isPlain(input) ? input : {};
  const errors = {};
  const name = validName(i.name);
  if (name === null) errors.name = "A name for the device: letters, numbers, spaces, dots, dashes; up to 40.";
  const role = Object.hasOwn(ROLES, i.role) ? i.role : null;
  if (role === null) errors.role = `One of: ${Object.keys(ROLES).join(", ")}.`;
  if (Object.keys(errors).length) return { ok: false, errors, value: null };
  return { ok: true, errors: {}, value: { name, role } };
}
