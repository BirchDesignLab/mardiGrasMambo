// The admin routes, under /admin. Every request needs a device key (lib/admin.mjs) in an
// Authorization header; what it may do comes from the key's role. Nothing here logs: not a body,
// not a key, not a sender's address.
//
//   GET    /admin/me                     who this key is and what it can do
//   POST   /admin/notes                  { notes: [...] } from the ground; a note sent twice is kept once
//   GET    /admin/notes?since=&status=   notes received since (ms), oldest first
//   PATCH  /admin/notes/<id>             { status } open, used or set-aside
//   PUT    /admin/notes/<id>/photo       the note's photo, as image/jpeg or image/webp bytes
//   GET    /admin/notes/<id>/photo
//   GET    /admin/keys                   the device keys (never the keys themselves)
//   POST   /admin/keys                   { name, role }: makes a key and shows it this once
//   POST   /admin/keys/<id>/revoke
import { bearer, can, capabilitiesOf, keyHash, newId, newKey, validateNewKey } from "../../lib/admin.mjs";
import { BATCH_MAX, NOTE_STATUSES, photoOk, validateNote } from "../../lib/admin-notes.mjs";
import { noteOut } from "./store.mjs";

const JSON_MAX = 64 * 1024;
const ID = /^[a-f0-9]{32}$/;

function reply(env, status, body, extra = {}) {
  const headers = {
    "access-control-allow-origin": env.ALLOWED_ORIGIN ?? "",
    "access-control-allow-methods": "GET, POST, PUT, PATCH",
    "access-control-allow-headers": "authorization, content-type",
    "cache-control": "no-store",
    vary: "Origin",
    ...extra,
  };
  if (status === 204) return new Response(null, { status, headers });
  if (body instanceof Uint8Array) return new Response(body, { status, headers });
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json" } });
}

async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return { status: 415, error: "type" };
  if (Number(request.headers.get("content-length")) > JSON_MAX) return { status: 413, error: "size" };
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > JSON_MAX) return { status: 413, error: "size" };
  try {
    const input = JSON.parse(raw);
    if (input === null || typeof input !== "object" || Array.isArray(input)) return { status: 400, error: "json" };
    return { input };
  } catch {
    return { status: 400, error: "json" };
  }
}

// A note this key may touch: its own, or anyone's with notes:read-all.
const mine = (note, who) => note && (note.key_id === who.id || can(who.role, "notes:read-all"));

export async function handleAdmin(request, env, { store, rules, now = Date.now } = {}) {
  if (request.method === "OPTIONS") return reply(env, 204);
  // A browser always sends its origin, and it must be the page's. Scripts send none and rely on the key.
  const origin = request.headers.get("origin");
  if (origin !== null && (!env.ALLOWED_ORIGIN || origin !== env.ALLOWED_ORIGIN)) return reply(env, 403, { ok: false, error: "origin" });
  if (!store) return reply(env, 503, { ok: false, error: "store" });
  // No limiter binding: fail closed.
  if (!env.ADMIN_LIMIT) return reply(env, 503, { ok: false, error: "limiter" });
  const sender = await env.ADMIN_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" });
  if (!sender.success) return reply(env, 429, { ok: false, error: "busy" });

  const key = bearer(request.headers.get("authorization"));
  if (!key) return reply(env, 401, { ok: false, error: "key" });
  const who = await store.keyByHash(await keyHash(key));
  if (!who || who.revoked !== null) return reply(env, 401, { ok: false, error: "key" });
  const allowed = (cap) => can(who.role, cap);
  const no = () => reply(env, 403, { ok: false, error: "not-allowed" });

  const parts = new URL(request.url).pathname.replace(/\/+$/, "").split("/").slice(2); // after "/admin"
  const m = request.method;
  const t = now();
  try {
    if (m === "GET" && parts.length === 1 && parts[0] === "me") {
      return reply(env, 200, { ok: true, name: who.name, role: who.role, can: capabilitiesOf(who.role) });
    }

    if (parts[0] === "notes" && parts.length === 1 && m === "POST") {
      if (!allowed("notes:add")) return no();
      const read = await readJson(request);
      if (read.error) return reply(env, read.status, { ok: false, error: read.error });
      const list = Array.isArray(read.input.notes) ? read.input.notes : null;
      if (!list || list.length === 0 || list.length > BATCH_MAX) return reply(env, 400, { ok: false, error: "invalid", errors: { notes: `1 to ${BATCH_MAX} notes.` } });
      const parades = new Set(Object.keys(rules?.events ?? {}));
      const good = [];
      const errors = {};
      list.forEach((n, i) => {
        const v = validateNote(n, { parades, now: t });
        if (v.ok) good.push(v.note); else errors[typeof n?.id === "string" ? n.id : `#${i}`] = v.errors;
      });
      const saved = await store.addNotes(good, who.id, t);
      // `kept`: every good note, new or already there, so the phone can stop sending them.
      return reply(env, 200, { ok: true, kept: good.map((n) => n.id), saved, errors });
    }

    if (parts[0] === "notes" && parts.length === 1 && m === "GET") {
      if (!allowed("notes:read")) return no();
      const q = new URL(request.url).searchParams;
      const since = Number(q.get("since") ?? 0);
      const status = q.get("status");
      if (!Number.isFinite(since) || (status !== null && !NOTE_STATUSES.includes(status))) return reply(env, 400, { ok: false, error: "invalid" });
      const limit = Math.min(Math.max(Number.parseInt(q.get("limit") ?? "200", 10) || 200, 1), 500);
      const rows = await store.notes({ since, status, keyId: allowed("notes:read-all") ? null : who.id, limit });
      return reply(env, 200, { ok: true, notes: rows.map(noteOut) });
    }

    if (parts[0] === "notes" && ID.test(parts[1] ?? "")) {
      const note = await store.note(parts[1]);
      if (parts.length === 2 && m === "PATCH") {
        if (!allowed("notes:update")) return no();
        const read = await readJson(request);
        if (read.error) return reply(env, read.status, { ok: false, error: read.error });
        if (!NOTE_STATUSES.includes(read.input.status)) return reply(env, 400, { ok: false, error: "invalid" });
        if (!note) return reply(env, 404, { ok: false, error: "none" });
        await store.setNoteStatus(note.id, read.input.status);
        return reply(env, 200, { ok: true });
      }
      if (parts.length === 3 && parts[2] === "photo" && m === "PUT") {
        if (!allowed("notes:add")) return no();
        if (!mine(note, who)) return reply(env, 404, { ok: false, error: "none" });
        const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
        const told = Number(request.headers.get("content-length"));
        if (Number.isFinite(told) && told > 0 && !photoOk(type, told)) return reply(env, 413, { ok: false, error: "photo" });
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (!photoOk(type, bytes.length)) return reply(env, 413, { ok: false, error: "photo" });
        await store.putPhoto(note.id, type, bytes);
        return reply(env, 200, { ok: true });
      }
      if (parts.length === 3 && parts[2] === "photo" && m === "GET") {
        if (!allowed("notes:read") || !mine(note, who)) return reply(env, 404, { ok: false, error: "none" });
        const p = await store.photo(note.id);
        if (!p) return reply(env, 404, { ok: false, error: "none" });
        return reply(env, 200, p.bytes, { "content-type": p.type });
      }
    }

    if (parts[0] === "keys") {
      if (!allowed("keys:manage")) return no();
      if (parts.length === 1 && m === "GET") return reply(env, 200, { ok: true, keys: await store.listKeys(), self: who.id });
      if (parts.length === 1 && m === "POST") {
        const read = await readJson(request);
        if (read.error) return reply(env, read.status, { ok: false, error: read.error });
        const v = validateNewKey(read.input);
        if (!v.ok) return reply(env, 400, { ok: false, error: "invalid", errors: v.errors });
        const made = { id: newId(), key: newKey(), ...v.value, made: t };
        await store.addKey({ id: made.id, hash: await keyHash(made.key), name: made.name, role: made.role, made: t });
        return reply(env, 201, { ok: true, id: made.id, key: made.key, name: made.name, role: made.role });
      }
      if (parts.length === 3 && parts[2] === "revoke" && m === "POST" && ID.test(parts[1])) {
        // A key cannot revoke itself, so the last owner key cannot be lost from the screen.
        if (parts[1] === who.id) return reply(env, 409, { ok: false, error: "self" });
        const done = await store.revokeKey(parts[1], t);
        return reply(env, done ? 200 : 404, done ? { ok: true } : { ok: false, error: "none" });
      }
    }
    return reply(env, 404, { ok: false, error: "route" });
  } catch {
    return reply(env, 502, { ok: false, error: "store" });
  }
}
