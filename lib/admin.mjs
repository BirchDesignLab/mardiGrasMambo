// Who may do what on the admin screen. Pure and browser-safe: the screen, the worker and the
// scripts import this one file, so they cannot drift apart.
//
// There are no accounts. Each device has its own key: 32 random bytes, shown once when made. The
// worker keeps only the key's SHA-256, a name for the device and a role. A role is a list of
// capabilities; a new admin job adds a capability here and a section on the screen.
export const CAPABILITIES = {
  "notes:add": "Add notes from the ground",
  "notes:read": "Read notes",
  "notes:read-all": "Read everyone's notes, not just this device's",
  "notes:update": "Mark notes used or set aside",
  "keys:manage": "Make and revoke device keys",
  "flags:device": "Turn unfinished features on for this device",
};

export const ROLES = {
  owner: Object.keys(CAPABILITIES),
  qa: ["notes:add", "notes:read"],
};

export const ROLE_LABELS = { owner: "Owner", qa: "QA" };

export const can = (role, capability) => Object.hasOwn(ROLES, role) && ROLES[role].includes(capability);

export const capabilitiesOf = (role) => (Object.hasOwn(ROLES, role) ? [...ROLES[role]] : []);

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

export function validateNewKey(input) {
  const i = input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = {};
  const name = typeof i.name === "string" ? i.name.trim() : "";
  if (!KEY_NAME.test(name)) errors.name = "A name for the device: letters, numbers, spaces, dots, dashes; up to 40.";
  const role = Object.hasOwn(ROLES, i.role) ? i.role : null;
  if (role === null) errors.role = `One of: ${Object.keys(ROLES).join(", ")}.`;
  if (Object.keys(errors).length) return { ok: false, errors, value: null };
  return { ok: true, errors: {}, value: { name, role } };
}
