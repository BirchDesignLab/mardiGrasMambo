// Every field of every version 1 call, in plain words. The backend's validators, the page's
// requests and the About privacy line are all built from this file, so they cannot drift apart.
// Pure and browser-safe.
import { REPORT_KINDS, SUBMIT_KINDS } from "./report.mjs";

const isText = (v) => typeof v === "string";
const yes = (value) => ({ ok: true, value });
const NO = { ok: false };
const CONTROL = /[\u0000-\u001f\u007f]/;
// Only a line feed is let through, for report text, which is composed one field per line.
const CONTROL_BUT_LF = /[\u0000-\u0009\u000b-\u001f\u007f]/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pattern = (re, wants) => ({ wants, check: (v) => (isText(v) && re.test(v) ? yes(v) : NO) });

// Each type is { wants, check(value, fromQuery) }; `check` answers { ok, value }.
export const occ = pattern(/^[a-z0-9-]{1,60}@\d{4}-\d{2}-\d{2}$/, "a parade and its date");
export const id = pattern(/^[a-z0-9-]{1,60}$/, "a lowercase id");

export const date = {
  wants: "a date, YYYY-MM-DD",
  check(v) {
    const m = isText(v) ? DATE.exec(v) : null;
    if (!m) return NO;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toISOString().slice(0, 10) === v ? yes(v) : NO;
  },
};

export const one = (list) => ({ wants: `one of ${list.join(", ")}`, check: (v) => (list.includes(v) ? yes(v) : NO) });

// A query carries text, so a number there is read from its digits; a body number must be a number.
const numberIn = (v, fromQuery) => {
  if (typeof v === "number") return v;
  if (fromQuery && isText(v) && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return Number.NaN;
};

export function num(min, max, step) {
  const places = Math.max(0, -Math.floor(Math.log10(step)));
  return {
    wants: `a number from ${min} to ${max}`,
    check(v, fromQuery) {
      const n = numberIn(v, fromQuery);
      if (!Number.isFinite(n)) return NO;
      const r = Number((Math.round(n / step) * step).toFixed(places));
      return r >= min && r <= max ? yes(r) : NO;
    },
  };
}

export const int = (min, max) => ({
  wants: `a whole number from ${min} to ${max}`,
  check(v, fromQuery) {
    const n = numberIn(v, fromQuery);
    return Number.isInteger(n) && n >= min && n <= max ? yes(n) : NO;
  },
});

export const str = (min, max, { lines = false } = {}) => ({
  wants: `text of ${min} to ${max} characters`,
  check(v) {
    if (!isText(v)) return NO;
    const t = v.trim();
    return t.length >= min && t.length <= max && !(lines ? CONTROL_BUT_LF : CONTROL).test(t) ? yes(t) : NO;
  },
});

export const https = (max) => ({
  wants: `a link starting with https://, up to ${max} characters`,
  check(v) {
    if (!isText(v)) return NO;
    const t = v.trim();
    if (t.length > max || !t.startsWith("https://") || CONTROL.test(t)) return NO;
    try {
      return new URL(t).hostname ? yes(t) : NO;
    } catch {
      return NO;
    }
  },
});

const COORD = /^-?\d{1,3}\.\d{3}$/;
// Re-printed, so "030.100" and "30.100", or "-0.000" and "0.000", are one cell and not two.
const coord = (n) => (n === 0 ? 0 : n).toFixed(3);
export const cell = {
  wants: "a spot as latitude,longitude, each to 3 decimals",
  check(v) {
    const parts = isText(v) ? v.split(",") : [];
    if (parts.length !== 2 || !parts.every((p) => COORD.test(p))) return NO;
    const [lat, lon] = parts.map(Number);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? yes(`${coord(lat)},${coord(lon)}`) : NO;
  },
};

export const opt = (type) => ({ ...type, optional: true });

const either = (a, b) => ({
  wants: `${a.wants}, or ${b.wants}`,
  check: (v, fromQuery) => {
    const first = a.check(v, fromQuery);
    return first.ok ? first : b.check(v, fromQuery);
  },
});

// Checked by its own module (named in `wants`); the wire passes the value on as sent.
const own = (by) => ({ wants: `checked by ${by}`, check: (v) => (v === undefined ? NO : yes(v)) });

// A field is its type plus `words`, what the privacy line says it carries (null: not in the line).
// `when: "botCheck"` marks a field sent only while a bot check site key is set.
const field = (type, words = null, when = null) => ({ ...type, words, when });

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const absent = (v) => v === undefined || v === null || (isText(v) && v.trim() === "");

function checkFields(fields, given, fromQuery, path = "") {
  const value = {};
  const errors = {};
  let unknown = false;
  for (const name of Object.keys(given)) {
    if (!Object.hasOwn(fields, name)) {
      errors[path + name] = "not a field of this call";
      unknown = true;
    }
  }
  for (const [name, f] of Object.entries(fields)) {
    const v = given[name];
    if (f.optional && absent(v)) continue;
    if (f.fields) {
      const inner = isPlain(v) ? checkFields(f.fields, v, fromQuery, `${path}${name}.`) : { errors: { [path + name]: f.wants } };
      Object.assign(errors, inner.errors);
      unknown ||= Boolean(inner.unknown);
      if (inner.value) value[name] = inner.value;
      continue;
    }
    const r = f.check(v, fromQuery);
    if (r.ok) value[name] = r.value;
    else errors[path + name] = f.wants;
  }
  return { value, errors, unknown };
}

// A nested object of declared fields, checked as strictly as the top level.
const obj = (fields) => ({ wants: "an object", fields });

const forecastFields = {
  fetchedAt: int(0, 8640000000000000), startTime: str(1, 40),
  timeWord: one(["the published time", "the usual time", "the time it historically rolled"]),
  shortForecast: opt(str(1, 160)), rainChance: opt(num(0, 100, 0.1)),
  temperature: opt(num(-200, 200, 0.1)), unit: opt(one(["F", "C"])),
  windSpeed: opt(str(1, 40)), windDirection: opt(str(1, 8)),
};

// A bad optional forecast must never suppress a day's status notices.
export function validStatusWeather({ weather }) {
  if (weather === undefined) return true;
  if (!isPlain(weather) || weather.source !== "National Weather Service" || !isPlain(weather.at) || Object.keys(weather).length !== 2) return false;
  return Object.entries(weather.at).every(([key, entry]) => {
    if (!occ.check(key).ok || !isPlain(entry) || !Number.isFinite(Date.parse(entry.startTime))) return false;
    const { errors, unknown } = checkFields(forecastFields, entry, false);
    return !unknown && !Object.keys(errors).length;
  });
}

const status = one(["rolled", "delayed", "cancelled", "moved", "postponed", "ended"]);
const what = one(["front", "end"]);

const ADMIN = (method, path, capability, parts = {}) => ({ method, path, auth: true, capability, ...parts });

// `capability` lists the capabilities any one of which opens an admin call; [] is any valid key.
// `privacy` places a public call's clause in the About line: `group` is its sentence, `lead` opens
// the clause, `keep` names its keeping time in RETAIN_WORDS.
export const CALLS = {
  sighting: {
    method: "POST",
    path: "/v1/sighting",
    auth: false,
    body: {
      o: field(occ, "which parade"),
      what: field(what, "front or end"),
      miles: field(num(0, 30, 0.01), "how far along the route you are"),
      seenAgo: field(opt(int(0, 1200)), "if it waited for signal, how long ago you saw it"),
    },
    privacy: { group: "send", lead: "a sighting sends only", keep: "readings" },
  },
  parking: {
    method: "POST",
    path: "/v1/parking",
    auth: false,
    body: {
      o: field(occ, "which parade"),
      cell: field(cell, "a spot rounded to about 300 feet"),
      state: field(one(["full", "spaces"]), "full or spaces"),
    },
    privacy: { group: "send", lead: "a parking report sends", keep: "readings" },
  },
  report: {
    method: "POST",
    path: "/v1/report",
    auth: false,
    body: {
      event: field(id, "the parade"),
      kind: field(one([...REPORT_KINDS, ...SUBMIT_KINDS].map((k) => k.id)), "the kind of mistake"),
      text: field(str(1, 600, { lines: true }), "your words"),
      source: field(opt(https(300)), "your link"),
      trap: field(opt(str(0, 200))),
      token: field(opt(str(1, 2048)), "a one-time token from the bot check", "botCheck"),
    },
    privacy: { group: "correction", lead: "a correction sends", keep: "reports" },
  },
  live: {
    method: "GET",
    path: "/v1/live",
    auth: false,
    query: { o: field(occ, "which parade page you have open") },
    privacy: { group: "read", lead: "to show live reports, the page asks only for" },
  },
  status: {
    method: "GET",
    path: "/v1/status",
    auth: false,
    query: { region: field(id, "the region"), date: field(date, "the date on screen") },
    privacy: { group: "read", lead: "to show the day's notices, for" },
  },
  health: { method: "GET", path: "/v1/health", auth: false },

  "admin.me": ADMIN("GET", "/v1/admin/me", []),
  "admin.notes.add": ADMIN("POST", "/v1/admin/notes", ["notes:write"], { body: { notes: field(own("validateNote")) } }),
  "admin.notes.list": ADMIN("GET", "/v1/admin/notes", ["notes:read", "notes:write"], {
    query: { since: field(opt(int(0, Number.MAX_SAFE_INTEGER))), status: field(opt(own("NOTE_STATUSES"))), limit: field(opt(int(1, 500))) },
  }),
  "admin.notes.status": ADMIN("PATCH", "/v1/admin/notes/<id>", ["notes:write"], { body: { status: field(own("NOTE_STATUSES")) } }),
  "admin.photo.put": ADMIN("PUT", "/v1/admin/notes/<id>/photo", ["notes:write"], { bytes: true }),
  "admin.photo.get": ADMIN("GET", "/v1/admin/notes/<id>/photo", ["notes:read", "notes:write"]),
  "admin.photo.delete": ADMIN("DELETE", "/v1/admin/notes/<id>/photo", ["notes:write"]),
  "admin.keys.list": ADMIN("GET", "/v1/admin/keys", ["keys:manage"]),
  "admin.keys.make": ADMIN("POST", "/v1/admin/keys", ["keys:manage"], {
    body: Object.fromEntries(["name", "label", "capabilities", "scope", "expires"].map((n) => [n, field(own("validateNewKey"))])),
  }),
  "admin.keys.revoke": ADMIN("POST", "/v1/admin/keys/<id>/revoke", ["keys:manage"]),
  "admin.status.set": ADMIN("POST", "/v1/admin/status", ["live:status"], {
    body: {
      o: field(occ),
      state: field(status),
      note: field(opt(str(0, 200))),
      newDate: field(opt(date)),
      source: field(obj({ name: field(str(1, 80)), url: field(opt(https(300))) })),
    },
  }),
  "admin.status.clear": ADMIN("DELETE", "/v1/admin/status/<o>", ["live:status"]),
  "admin.status.list": ADMIN("GET", "/v1/admin/status", ["live:status"], { query: { since: field(opt(int(0, Number.MAX_SAFE_INTEGER))) } }),
  "admin.sighting": ADMIN("POST", "/v1/admin/sighting", ["live:post"], { body: { o: field(occ), what: field(what), miles: field(num(0, 30, 0.01)) } }),
  "admin.hold.set": ADMIN("POST", "/v1/admin/hold", ["live:hide"], {
    body: {
      target: field(either(occ, one(["*"]))),
      kinds: field(one(["sighting", "parking", "all"])),
      hours: field(int(1, 48)),
      note: field(opt(str(0, 200))),
    },
  }),
  "admin.hold.clear": ADMIN("DELETE", "/v1/admin/hold/<target>", ["live:hide"]),
  "admin.clear": ADMIN("POST", "/v1/admin/clear", ["live:hide"], { body: { o: field(occ) } }),
  "admin.reports.list": ADMIN("GET", "/v1/admin/reports", ["reports:read"], { query: { page: field(opt(int(1, 1000))) } }),
  "admin.reports.done": ADMIN("DELETE", "/v1/admin/reports/<id>", ["reports:read"]),
  "admin.counts": ADMIN("GET", "/v1/admin/counts", [], { query: { day: field(opt(date)) } }),
};

function callOf(name) {
  if (!Object.hasOwn(CALLS, name)) throw new Error(`wire: no call named ${name}`);
  return CALLS[name];
}

// The hosts the page may call besides its own origin and the backend, each under its condition.
export const OUTSIDE = [
  { origin: "https://challenges.cloudflare.com", words: "The bot check on the correction form comes from Cloudflare.", when: "botCheck" },
];

const conditionHolds = (item, { botCheck = false }) => item.when !== "botCheck" || botCheck;

export function outsideHosts(opts = {}) {
  return OUTSIDE.filter((o) => conditionHolds(o, opts)).map((o) => o.origin);
}

export const ERRORS = {
  method: 405,
  origin: 403,
  type: 415,
  size: 413,
  json: 400,
  invalid: 400,
  "unknown-field": 400,
  route: 404,
  none: 404,
  "not-open": 409,
  "no-route": 409,
  "beyond-route": 400,
  "end-ahead": 409,
  "too-old": 400,
  busy: 429,
  paused: 423,
  resting: 503,
  key: 401,
  "key-expired": 401,
  "not-allowed": 403,
  scope: 403,
  self: 409,
  check: 403,
  store: 502,
};

export function fail(code, extra = {}) {
  if (!Object.hasOwn(ERRORS, code)) throw new Error(`wire: no error code ${code}`);
  return { status: ERRORS[code], body: { ok: false, error: code, ...extra } };
}

const entriesOf = (q) => (q instanceof URLSearchParams ? Object.fromEntries(q) : q ?? {});

// Strict: a field the call does not declare is `unknown-field`, anything else wrong is `invalid`.
// `errors` maps each field to the words for what it wants.
export function validate(callName, { query, body } = {}) {
  const call = callOf(callName);
  const q = checkFields(call.query ?? {}, entriesOf(query), true);
  const b = call.bytes || (body === undefined && !call.body)
    ? { value: undefined, errors: {}, unknown: false }
    : isPlain(body)
      ? checkFields(call.body ?? {}, body, false)
      : { value: undefined, errors: { body: "an object of fields" }, unknown: false };
  const errors = { ...q.errors, ...b.errors };
  if (Object.keys(errors).length === 0) return { ok: true, value: { query: q.value, body: b.value }, errors };
  return { ok: false, error: q.unknown || b.unknown ? "unknown-field" : "invalid", value: null, errors };
}

// The page's only way to build a request: the query string ("" when there is none) for a call
// with a query, the JSON body otherwise. An optional field left undefined or empty is not sent.
export function pack(callName, values = {}) {
  const call = callOf(callName);
  const fields = call.query ?? call.body ?? {};
  const kept = {};
  for (const [name, v] of Object.entries(values)) {
    if (!Object.hasOwn(fields, name)) throw new Error(`wire: ${callName} has no field ${name}`);
    if (!(fields[name].optional && absent(v))) kept[name] = v;
  }
  if (call.body) return JSON.stringify(kept);
  const qs = new URLSearchParams(Object.entries(kept).map(([k, v]) => [k, String(v)])).toString();
  return qs ? `?${qs}` : "";
}

export const RETAIN_WORDS = { readings: "within about a day", reports: "once they are read, or after 90 days" };
const KEPT_NAMES = { readings: "sightings and parking reports", reports: "corrections" };

const OPENING = "Your position never leaves your phone unless you tap to send a sighting or a parking report.";
const NO_NAME = "None of these carries your name.";
const ERROR_LOG = "When something fails, the backend notes the error without your address or anything you sent.";

// A last item with its own comma reads better after "and,".
function listed(items) {
  if (items.length < 2) return items.join("");
  const and = items.at(-1).includes(",") ? " and, " : " and ";
  return `${items.slice(0, -1).join(", ")}${and}${items.at(-1)}`;
}
const sentence = (s) => `${s[0].toUpperCase()}${s.slice(1)}.`;

// The About line: which public calls send what, kept how long, and the outside hosts in use.
export function privacyLine({ botCheck = false } = {}) {
  const groups = new Map();
  const kept = [];
  for (const call of Object.values(CALLS)) {
    if (call.auth || !call.privacy || !conditionHolds(call, { botCheck })) continue;
    const fields = [...Object.values(call.query ?? {}), ...Object.values(call.body ?? {})];
    const words = fields.filter((f) => f.words && conditionHolds(f, { botCheck })).map((f) => f.words);
    const { group, lead, keep } = call.privacy;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(`${lead} ${listed(words)}`);
    if (keep && !kept.includes(keep)) kept.push(keep);
  }
  const keeping = kept.map((k, i) => (i === 0 ? `${KEPT_NAMES[k]} are deleted ${RETAIN_WORDS[k]}` : `${KEPT_NAMES[k]} ${RETAIN_WORDS[k]}`));
  return [
    OPENING,
    ...[...groups.values()].map((clauses) => sentence(clauses.join("; "))),
    ...OUTSIDE.filter((o) => conditionHolds(o, { botCheck })).map((o) => o.words),
    NO_NAME,
    ...(keeping.length ? [sentence(keeping.join(", "))] : []),
    ERROR_LOG,
  ].join(" ");
}
