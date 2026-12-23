// The admin routes under /v1/admin/. Each call's method, path, fields and capabilities come from the
// wire (lib/wire-admin.mjs); can() in lib/admin.mjs is the one access check. A key
// holding a capability but not for this parade is told `scope`. Nothing here logs a body or a key.
import { occ, validate } from "../../../lib/wire.mjs";
import { CALLS } from "../../../lib/wire-admin.mjs";
import { bearer, can, keyHash, newId, newKey, validateNewKey } from "../../../lib/admin.mjs";
import { BATCH_MAX, NOTE_STATUSES, PHOTO_MAX_BYTES, PHOTO_TYPES, photoOk, validateNote } from "../../../lib/admin-notes.mjs";
import { senderKey } from "../../../lib/live.mjs";
import { keyOf, occurrencesOn, today } from "../../../lib/occurrences.mjs";
import { liveCacheKey, viaCache } from "./cache.mjs";
import { failReply, readJson, reply } from "./http.mjs";
import { acceptReading } from "./live.mjs";
import { noteOut } from "./store.mjs";

const JSON_MAX = 64 * 1024;
const ID = /^[a-f0-9]{32}$/;
const HOUR_MS = 3_600_000;
const NOTES_PAGE = 200;
// Newest first, this many a page: the screen reads the newest, a later page reaches older ones.
const REPORTS_PAGE = 200;
const NOTES_PAGE_MAX = 500;

const decoded = (raw) => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
};

// Each admin call's path as a pattern whose named groups are its <params>.
const ADMIN_CALLS = Object.entries(CALLS).filter(([name]) => name.startsWith("admin.")).map(([name, call]) => ({
  name, call, re: new RegExp(`^${call.path.replace(/<([a-z]+)>/g, "(?<$1>[^/]+)")}$`),
}));

function callFor(method, pathname) {
  for (const { name, call, re } of ADMIN_CALLS) {
    const m = call.method === method ? re.exec(pathname) : null;
    if (m) return { name, call, params: Object.fromEntries(Object.entries(m.groups ?? {}).map(([k, v]) => [k, decoded(v)])) };
  }
  return null;
}

// The series an occurrence key names, under its current id, and what a scope is matched against.
function occurrenceOf(rules, o) {
  if (typeof o !== "string" || !occ.check(o).ok) return null;
  const cut = o.lastIndexOf("@");
  const asked = o.slice(0, cut);
  const id = Object.hasOwn(rules.events, asked) ? asked : Object.hasOwn(rules.was, asked) ? rules.was[asked] : null;
  if (id === null) return null;
  const series = rules.events[id];
  const date = o.slice(cut + 1);
  return { series, date, o: keyOf(id, date), target: seriesTarget(series) };
}

const seriesTarget = (series) => ({ region: series.region ?? null, event: series.id, organiser: series.organiser ?? null });

// A run on that date in any state but not held (a cancelled run still takes a status), or a
// status that moved the series there: the intake's rule without its window.
async function runExists(store, at) {
  if (occurrencesOn(at.date, [at.series]).some((x) => x.key === at.o)) return true;
  const rows = await store.statusesFor(at.series.region, at.date);
  return rows.some((s) => s.series === at.series.id && s.state === "moved" && s.newDate === at.date);
}

// A note's reach: its parade (with the parade's region and organiser), else the region it was sent from.
function noteTarget(rules, note) {
  const series = note.parade && Object.hasOwn(rules.events, note.parade) ? rules.events[note.parade] : null;
  return { region: series?.region ?? note.region ?? null, event: note.parade ?? null, organiser: series?.organiser ?? null };
}

// A note this key may see: its own, while in reach of notes:write, or any in reach of notes:read.
function sees(c, note) {
  const t = noteTarget(c.rules, note);
  return (note.key_id === c.key.id && c.allowed("notes:write", t)) || c.allowed("notes:read", t);
}

async function noteSeen(c) {
  const id = c.params.id;
  const note = id && ID.test(id) ? await c.store.note(id) : null;
  return note && sees(c, note) ? note : null;
}

// A note this key sees and may change.
async function noteToChange(c) {
  const note = await noteSeen(c);
  return note && c.allowed("notes:write", noteTarget(c.rules, note)) ? note : null;
}

// A scoped reader, or a key seeing only its own: the store cannot filter by reach, so read store
// pages and keep what the key sees until `limit` are kept or the store runs out. `since` is
// inclusive, so each next page starts at the last row's time and skips the ids already read.
async function notesInReach(c, { since, status, limit }) {
  const keyId = c.holds("notes:read") ? null : c.key.id;
  const kept = [];
  const read = new Set();
  let from = since;
  for (;;) {
    const rows = await c.store.notes({ since: from, status, keyId, limit: NOTES_PAGE_MAX });
    const fresh = rows.filter((n) => !read.has(n.id));
    for (const n of fresh) {
      read.add(n.id);
      if (sees(c, n) && kept.push(n) === limit) return kept;
    }
    if (rows.length < NOTES_PAGE_MAX) return kept;
    // A full page of rows already read all share one time: step past it rather than loop.
    from = fresh.length === 0 ? from + 1 : rows.at(-1).received;
  }
}

const dropLiveRead = (c, o) => viaCache(c.deps, c.route, (cache) => cache.delete(liveCacheKey(c.request, o)));

const statusWords = { status: `One of: ${NOTE_STATUSES.join(", ")}.` };

const ROUTES = {
  "admin.me": (c) => c.ok({ id: c.key.id, name: c.key.name, label: c.key.label, capabilities: c.key.capabilities, scope: c.key.scope, expires: c.key.expires }),

  async "admin.notes.add"(c) {
    const list = Array.isArray(c.body.notes) ? c.body.notes : null;
    if (!list || list.length === 0 || list.length > BATCH_MAX) return c.fail("invalid", { errors: { notes: `1 to ${BATCH_MAX} notes.` } });
    const parades = new Set(Object.keys(c.rules.events));
    const good = [];
    const errors = {};
    list.forEach((n, i) => {
      const name = typeof n?.id === "string" ? n.id : `#${i}`;
      const v = validateNote(n, { parades, now: c.now });
      if (!v.ok) errors[name] = v.errors;
      else if (!c.allowed("notes:write", noteTarget(c.rules, v.note))) errors[name] = { scope: "Outside this key's reach." };
      else good.push(v.note);
    });
    const saved = await c.store.addNotes(good, c.key.id, c.now);
    // `kept`: every good note, new or already there, so the phone can stop sending them.
    return c.ok({ kept: good.map((n) => n.id), saved, errors });
  },

  async "admin.notes.list"(c) {
    const { since = 0, status = null, limit = NOTES_PAGE } = c.query;
    if (status !== null && !NOTE_STATUSES.includes(status)) return c.fail("invalid", { errors: statusWords });
    if (c.allowed("notes:read")) return c.ok({ notes: (await c.store.notes({ since, status, limit })).map(noteOut) });
    return c.ok({ notes: (await notesInReach(c, { since, status, limit })).map(noteOut) });
  },

  async "admin.notes.status"(c) {
    if (!NOTE_STATUSES.includes(c.body.status)) return c.fail("invalid", { errors: statusWords });
    const note = await noteToChange(c);
    if (!note) return c.fail("none");
    await c.store.setNoteStatus(note.id, c.body.status);
    return c.ok();
  },

  async "admin.photo.put"(c) {
    const note = await noteToChange(c);
    if (!note) return c.fail("none");
    const type = (c.request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!PHOTO_TYPES.includes(type)) return c.fail("type");
    if (Number(c.request.headers.get("content-length")) > PHOTO_MAX_BYTES) return c.fail("size");
    const bytes = new Uint8Array(await c.request.arrayBuffer());
    if (!photoOk(type, bytes.length)) return c.fail("size");
    await c.store.putPhoto(note.id, type, bytes);
    return c.ok();
  },

  async "admin.photo.get"(c) {
    const note = await noteSeen(c);
    const photo = note ? await c.store.photo(note.id) : null;
    if (!photo) return c.fail("none");
    return reply(c.env, 200, photo.bytes, { "content-type": photo.type });
  },

  async "admin.photo.delete"(c) {
    const note = await noteToChange(c);
    if (!note) return c.fail("none");
    await c.store.deletePhoto(note.id);
    return c.ok();
  },

  async "admin.keys.list"(c) {
    if (!c.allowed("keys:manage")) return c.refuse("keys:manage");
    return c.ok({ keys: await c.store.listKeys(), self: c.key.id });
  },

  async "admin.keys.make"(c) {
    if (!c.allowed("keys:manage")) return c.refuse("keys:manage");
    const v = validateNewKey(c.body, c.key, c.now);
    if (!v.ok) return c.fail("invalid", { errors: v.errors });
    const id = newId();
    const made = newKey();
    await c.store.addKey({ id, hash: await keyHash(made), ...v.value, made: c.now, madeBy: c.key.id });
    // The only time the key itself is answered: the backend keeps its hash.
    return reply(c.env, 201, { ok: true, id, key: made, ...v.value });
  },

  async "admin.keys.revoke"(c) {
    if (!c.allowed("keys:manage")) return c.refuse("keys:manage");
    const id = c.params.id;
    if (!id || !ID.test(id)) return c.fail("none");
    // A key cannot revoke itself, so the last owner key cannot be lost from the screen.
    if (id === c.key.id) return c.fail("self");
    return (await c.store.revokeKey(id, c.now)) ? c.ok() : c.fail("none");
  },

  async "admin.status.set"(c) {
    const b = c.body;
    if (b.state === "moved" && (!b.newDate || b.newDate === b.o.slice(b.o.lastIndexOf("@") + 1))) {
      return c.fail("invalid", { errors: { newDate: "A moved parade needs its new date." } });
    }
    const at = occurrenceOf(c.rules, b.o);
    if (!at) return c.fail("none");
    if (!c.allowed("live:status", at.target)) return c.refuse("live:status");
    if (!(await runExists(c.store, at))) return c.fail("none");
    await c.store.setStatus({
      o: at.o, series: at.series.id, region: at.series.region, date: at.date, newDate: b.state === "moved" ? b.newDate : null,
      state: b.state, note: b.note ?? "", source: { name: b.source.name, url: b.source.url ?? null }, keyId: c.key.id, at: c.now,
    });
    await dropLiveRead(c, at.o);
    return c.ok({ o: at.o });
  },

  async "admin.status.clear"(c) {
    const at = occurrenceOf(c.rules, c.params.o);
    if (!at) return c.fail("none");
    if (!c.allowed("live:status", at.target)) return c.refuse("live:status");
    if (!(await c.store.clearStatus(at.o))) return c.fail("none");
    await dropLiveRead(c, at.o);
    return c.ok();
  },

  async "admin.status.list"(c) {
    const rows = await c.store.statusesSince(c.query.since ?? 0);
    const target = (s) => (Object.hasOwn(c.rules.events, s.series) ? seriesTarget(c.rules.events[s.series]) : { region: s.region, event: s.series });
    return c.ok({ statuses: rows.filter((s) => c.allowed("live:status", target(s))) });
  },

  async "admin.sighting"(c) {
    const at = occurrenceOf(c.rules, c.body.o);
    if (!at) return c.fail("not-open");
    if (!c.allowed("live:post", at.target)) return c.refuse("live:post");
    const accept = c.deps.acceptReading ?? acceptReading;
    const got = await accept({ ...c.deps, key: c.key }, c.body, { trusted: true, kind: "sighting", env: c.env, request: c.request, label: c.key.label });
    if (!got.ok) return c.fail(got.error, got.errors ? { errors: got.errors } : {});
    return reply(c.env, 201, { ok: true, o: got.o, at: got.at });
  },

  async "admin.hold.set"(c) {
    const reach = holdReach(c, c.body.target);
    if (reach instanceof Response) return reach;
    const { kinds, hours, note = "" } = c.body;
    await c.store.setHold({ target: reach, kinds, until: c.now + hours * HOUR_MS, note, keyId: c.key.id, at: c.now });
    if (reach !== "*") await dropLiveRead(c, reach);
    return c.ok();
  },

  async "admin.hold.clear"(c) {
    const reach = holdReach(c, c.params.target);
    if (reach instanceof Response) return reach;
    if (!(await c.store.clearHold(reach))) return c.fail("none");
    if (reach !== "*") await dropLiveRead(c, reach);
    return c.ok();
  },

  async "admin.clear"(c) {
    const at = occurrenceOf(c.rules, c.body.o);
    if (!at) return c.fail("none");
    if (!c.allowed("live:hide", at.target)) return c.refuse("live:hide");
    await c.store.clearReadings(at.o);
    await dropLiveRead(c, at.o);
    return c.ok();
  },

  // A report names a parade only in the visitor's words until it is read, so it is never in a scope.
  async "admin.reports.list"(c) {
    if (!c.allowed("reports:read")) return c.refuse("reports:read");
    const page = c.query.page ?? 1;
    return c.ok({ reports: await c.store.reports({ limit: REPORTS_PAGE, offset: (page - 1) * REPORTS_PAGE }) });
  },

  async "admin.reports.done"(c) {
    if (!c.allowed("reports:read")) return c.refuse("reports:read");
    const id = c.params.id;
    if (!id || !ID.test(id)) return c.fail("none");
    return (await c.store.deleteReport(id)) ? c.ok() : c.fail("none");
  },

  async "admin.counts"(c) {
    const day = c.query.day ?? today(c.rules.timeZone, c.now);
    return c.ok({ day, counts: await c.store.counts(day) });
  },
};

// A hold's target: "*" (every parade, an unscoped key only) or an occurrence in reach. Answers the
// stored target, or the refusal.
function holdReach(c, target) {
  if (target === "*") return c.allowed("live:hide") ? "*" : c.refuse("live:hide");
  const at = occurrenceOf(c.rules, target);
  if (!at) return c.fail("none");
  return c.allowed("live:hide", at.target) ? at.o : c.refuse("live:hide");
}

export async function handleAdmin(request, env, deps) {
  // A browser always sends its origin, and it must be the page's. Scripts send none and rely on the key.
  const origin = request.headers.get("origin");
  if (origin !== null && (!env.ALLOWED_ORIGIN || origin !== env.ALLOWED_ORIGIN)) return failReply(env, "origin");
  const { store } = deps;
  // No store or no limiter binding: fail closed.
  if (!store || !env.ADMIN_LIMIT) return failReply(env, "resting");
  if (!(await env.ADMIN_LIMIT.limit({ key: senderKey(request) })).success) return failReply(env, "busy");

  const presented = bearer(request.headers.get("authorization"));
  const key = presented ? await store.keyByHash(await keyHash(presented)) : null;
  if (!key || key.revoked != null) return failReply(env, "key");
  const now = deps.now();
  if (!Number.isFinite(key.expires) || now >= key.expires) return failReply(env, "key-expired");

  const url = new URL(request.url);
  const route = url.pathname.replace(/\/+$/, "");
  const found = callFor(request.method, route);
  if (!found) return failReply(env, "route");
  const { name, call, params } = found;
  const holds = (capability) => Array.isArray(key.capabilities) && key.capabilities.includes(capability);
  // Not one of the call's capabilities held: refused before the body is read. Reach is can()'s, per route.
  if (call.capability.length > 0 && !call.capability.some(holds)) return failReply(env, "not-allowed");

  let body;
  if (call.body) {
    const read = await readJson(request, JSON_MAX);
    if (read.error) return failReply(env, read.error);
    body = read.input;
  }
  const v = validate(name, { query: url.searchParams, body });
  if (!v.ok) return failReply(env, v.error, { errors: v.errors });

  return ROUTES[name]({
    request, env, deps, store, rules: deps.rules, key, now, params, route, query: v.value.query, body: v.value.body,
    holds, allowed: (capability, target = null) => can(key, capability, target, now),
    refuse: (capability) => failReply(env, holds(capability) ? "scope" : "not-allowed"),
    ok: (extra = {}) => reply(env, 200, { ok: true, ...extra }),
    fail: (code, extra) => failReply(env, code, extra),
  });
}
