// One storage interface, two backings: D1 on the deployed worker, memory for tests and the local
// fake. Everything is async. `at` is milliseconds. Nothing here records who sent a reading.
// The admin tables (device keys, notes, photos) hold only what the admin screen sends.
import { RETAIN_MS } from "../../lib/live.mjs";

const TABLES = { sighting: "sightings", parking: "parking" };

export function memoryStore() {
  const rows = { sighting: [], parking: [] };
  return {
    async addSighting(r) { rows.sighting.push({ ...r }); },
    async addParking(r) { rows.parking.push({ ...r }); },
    async sightings(parade, since) { return rows.sighting.filter((r) => r.parade === parade && r.at >= since).map((r) => ({ ...r })); },
    async parking(since) { return rows.parking.filter((r) => r.at >= since).map((r) => ({ ...r })); },
    async ping() { return true; },
    async count(what, since) { return rows[what].filter((r) => r.at >= since).length; },
    async purge(before) {
      for (const k of Object.keys(rows)) rows[k] = rows[k].filter((r) => r.at >= before);
    },
    ...memoryAdmin(),
  };
}

const NOTE_COLUMNS = ["id", "key_id", "kind", "parade", "region", "at", "received", "lat", "lon", "acc", "text", "fields", "status", "photo"];

// A stored note as the admin routes give it out.
export function noteOut(row) {
  return {
    id: row.id, kind: row.kind, parade: row.parade, region: row.region, at: row.at, received: row.received,
    lat: row.lat, lon: row.lon, acc: row.acc, text: row.text,
    fields: typeof row.fields === "string" ? JSON.parse(row.fields) : row.fields,
    status: row.status, photo: Boolean(row.photo), by: row.by ?? null,
  };
}

function memoryAdmin() {
  const keys = [];
  const notes = [];
  const photos = new Map();
  const byWhen = (a, b) => a.received - b.received || (a.id < b.id ? -1 : 1);
  return {
    async keyByHash(hash) { const k = keys.find((x) => x.hash === hash); return k ? { ...k } : null; },
    async addKey(k) { keys.push({ ...k, revoked: null }); },
    async listKeys() { return keys.map(({ hash, ...k }) => ({ ...k })); },
    async revokeKey(id, at) { const k = keys.find((x) => x.id === id && x.revoked === null); if (k) k.revoked = at; return Boolean(k); },
    async addNotes(list, keyId, received) {
      const saved = [];
      for (const n of list) {
        if (notes.some((x) => x.id === n.id)) continue;
        notes.push({ ...n, key_id: keyId, received, fields: JSON.stringify(n.fields), status: "open", photo: 0 });
        saved.push(n.id);
      }
      return saved;
    },
    async note(id) { const n = notes.find((x) => x.id === id); return n ? { ...n } : null; },
    async notes({ since = 0, status = null, keyId = null, limit = 200 } = {}) {
      const name = (id) => keys.find((k) => k.id === id)?.name ?? null;
      return notes.filter((n) => n.received >= since && (!status || n.status === status) && (!keyId || n.key_id === keyId))
        .sort(byWhen).slice(0, limit).map((n) => ({ ...n, by: name(n.key_id) }));
    },
    async setNoteStatus(id, status) { const n = notes.find((x) => x.id === id); if (n) n.status = status; return Boolean(n); },
    async putPhoto(id, type, bytes) { photos.set(id, { type, bytes: new Uint8Array(bytes) }); const n = notes.find((x) => x.id === id); if (n) n.photo = 1; },
    async photo(id) { const p = photos.get(id); return p ? { type: p.type, bytes: p.bytes } : null; },
  };
}

function d1Admin(db, all) {
  return {
    async keyByHash(hash) { const [k] = await all("SELECT id, hash, name, role, made, revoked FROM admin_keys WHERE hash = ?", hash); return k ?? null; },
    async addKey(k) { await db.prepare("INSERT INTO admin_keys (id, hash, name, role, made) VALUES (?, ?, ?, ?, ?)").bind(k.id, k.hash, k.name, k.role, k.made).run(); },
    listKeys: () => all("SELECT id, name, role, made, revoked FROM admin_keys ORDER BY made"),
    async revokeKey(id, at) {
      const r = await db.prepare("UPDATE admin_keys SET revoked = ? WHERE id = ? AND revoked IS NULL").bind(at, id).run();
      return (r.meta?.changes ?? 0) > 0;
    },
    async addNotes(list, keyId, received) {
      if (list.length === 0) return [];
      const sql = `INSERT OR IGNORE INTO notes (${NOTE_COLUMNS.join(", ")}) VALUES (${NOTE_COLUMNS.map(() => "?").join(", ")})`;
      const out = await db.batch(list.map((n) => db.prepare(sql).bind(n.id, keyId, n.kind, n.parade, n.region, n.at, received, n.lat, n.lon, n.acc, n.text, JSON.stringify(n.fields), "open", 0)));
      return list.filter((_, i) => (out[i]?.meta?.changes ?? 0) > 0).map((n) => n.id);
    },
    async note(id) { const [n] = await all(`SELECT ${NOTE_COLUMNS.join(", ")} FROM notes WHERE id = ?`, id); return n ?? null; },
    notes({ since = 0, status = null, keyId = null, limit = 200 } = {}) {
      const where = ["n.received >= ?"];
      const args = [since];
      if (status) { where.push("n.status = ?"); args.push(status); }
      if (keyId) { where.push("n.key_id = ?"); args.push(keyId); }
      const cols = NOTE_COLUMNS.map((c) => `n.${c}`).join(", ");
      return all(`SELECT ${cols}, k.name AS by FROM notes n LEFT JOIN admin_keys k ON k.id = n.key_id WHERE ${where.join(" AND ")} ORDER BY n.received, n.id LIMIT ?`, ...args, limit);
    },
    async setNoteStatus(id, status) {
      const r = await db.prepare("UPDATE notes SET status = ? WHERE id = ?").bind(status, id).run();
      return (r.meta?.changes ?? 0) > 0;
    },
    async putPhoto(id, type, bytes) {
      await db.batch([
        db.prepare("INSERT OR REPLACE INTO note_photos (note_id, type, bytes) VALUES (?, ?, ?)").bind(id, type, bytes),
        db.prepare("UPDATE notes SET photo = 1 WHERE id = ?").bind(id),
      ]);
    },
    async photo(id) {
      const [p] = await all("SELECT type, bytes FROM note_photos WHERE note_id = ?", id);
      return p ? { type: p.type, bytes: new Uint8Array(p.bytes) } : null;
    },
  };
}

export function d1Store(db) {
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results ?? [];
  return {
    async addSighting(r) {
      await db.prepare("INSERT INTO sightings (parade, kind, miles, at) VALUES (?, ?, ?, ?)").bind(r.parade, r.kind, r.miles, r.at).run();
    },
    async addParking(r) {
      await db.prepare("INSERT INTO parking (lat, lon, state, at) VALUES (?, ?, ?, ?)").bind(r.lat, r.lon, r.state, r.at).run();
    },
    sightings: (parade, since) => all("SELECT parade, kind, miles, at FROM sightings WHERE parade = ? AND at >= ?", parade, since),
    parking: (since) => all("SELECT lat, lon, state, at FROM parking WHERE at >= ?", since),
    async ping() {
      await all("SELECT 1");
      return true;
    },
    async count(what, since) {
      const [row] = await all(`SELECT COUNT(*) AS n FROM ${TABLES[what]} WHERE at >= ?`, since);
      return row?.n ?? 0;
    },
    async purge(before) {
      await db.batch([
        db.prepare("DELETE FROM sightings WHERE at < ?").bind(before),
        db.prepare("DELETE FROM parking WHERE at < ?").bind(before),
      ]);
    },
    ...d1Admin(db, all),
  };
}

export const storeFor = (env) => (env.DB ? d1Store(env.DB) : null);
export const purgeOld = (store, now) => store.purge(now - RETAIN_MS);
