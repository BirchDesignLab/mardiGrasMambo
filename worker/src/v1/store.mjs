// One storage interface, two backings: D1 on the deployed worker, memory for tests and the local
// fake. Everything is async and `at` is milliseconds. Nothing here records who sent a reading.
// It reads and writes only the version 1 tables, plus notes and note photos, which have no new twin.
// Rows leave in camelCase; JSON columns (capabilities, scope, fields) leave parsed.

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

const sightingOut = (r) => ({ o: r.o, what: r.what, miles: r.miles, at: r.at, trusted: Boolean(r.trusted), label: r.label ?? null });
const parkingOut = (r) => ({ o: r.o, cell: r.cell, state: r.state, at: r.at });
const statusOut = (r) => ({
  o: r.o, series: r.series, region: r.region, date: r.date, newDate: r.new_date ?? null, state: r.state, note: r.note,
  source: { name: r.source_name, url: r.source_url ?? null }, keyId: r.key_id, at: r.at,
});
const holdOut = (r) => ({ target: r.target, kinds: r.kinds, until: r.until, note: r.note, keyId: r.key_id, at: r.at });
const reportOut = (r) => ({ id: r.id, event: r.event, kind: r.kind, text: r.text, source: r.source, received: r.received });
const keyOut = (r) => ({
  id: r.id, hash: r.hash, name: r.name, label: r.label, capabilities: JSON.parse(r.capabilities), scope: JSON.parse(r.scope),
  expires: r.expires, made: r.made, madeBy: r.made_by ?? null, revoked: r.revoked ?? null,
});
const keyListed = ({ hash: _hash, ...key }) => key;

const statusRow = (s) => [s.o, s.series, s.region, s.date, s.newDate ?? null, s.state, s.note ?? "", s.source.name, s.source.url ?? null, s.keyId, s.at];

const byNewest = (a, b) => b.at - a.at || b.seq - a.seq;
const strip = ({ seq: _seq, ...row }) => row;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byWhen = (a, b) => a.received - b.received || (a.id < b.id ? -1 : 1);

export function memoryStore() {
  let seq = 0;
  const sightings = [];
  const parking = [];
  const counts = new Map();
  const statuses = new Map();
  const holds = new Map();
  const reports = [];
  const keys = [];
  const notes = [];
  const photos = new Map();
  const countKey = (day, scope, kind) => JSON.stringify([day, scope, kind]);
  const bump = (day, scope, kind) => {
    const k = countKey(day, scope, kind);
    const n = (counts.get(k)?.n ?? 0) + 1;
    counts.set(k, { day, scope, kind, n });
    return n;
  };
  const nameOf = (id) => keys.find((k) => k.id === id)?.name ?? null;

  return {
    async ping() { return true; },

    async addSighting(r) { sightings.push({ o: r.o, what: r.what, miles: r.miles, at: r.at, trusted: Boolean(r.trusted), label: r.label ?? null, seq: seq++ }); },
    async sightings(o, since, limit = 200) {
      return sightings.filter((r) => r.o === o && r.at >= since).sort(byNewest).slice(0, limit).map((r) => sightingOut(strip(r)));
    },
    async addParking(r) { parking.push({ o: r.o, cell: r.cell, state: r.state, at: r.at, seq: seq++ }); },
    async parking(o, since, limit = 100) {
      return parking.filter((r) => r.o === o && r.at >= since).sort(byNewest).slice(0, limit).map((r) => parkingOut(strip(r)));
    },
    async clearReadings(o) {
      for (const list of [sightings, parking]) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i].o === o) list.splice(i, 1);
      }
    },

    async bump(day, scope, kind) { return bump(day, scope, kind); },
    async bumpMany(list) { return list.map(({ day, scope, kind }) => bump(day, scope, kind)); },
    async counts(day) {
      return [...counts.values()].filter((r) => r.day === day).sort((a, b) => (a.scope < b.scope ? -1 : a.scope > b.scope ? 1 : a.kind < b.kind ? -1 : 1))
        .map(({ scope, kind, n }) => ({ scope, kind, n }));
    },

    async setStatus(s) { statuses.set(s.o, structuredClone({ ...s, note: s.note ?? "", newDate: s.newDate ?? null, source: { name: s.source.name, url: s.source.url ?? null } })); },
    async clearStatus(o) { return statuses.delete(o); },
    async status(o) { return statuses.has(o) ? structuredClone(statuses.get(o)) : null; },
    async statusesFor(region, date) {
      return [...statuses.values()].filter((s) => s.region === region && (s.date === date || s.newDate === date)).sort((a, b) => cmp(a.o, b.o)).map((s) => structuredClone(s));
    },
    async statusesSince(since) {
      return [...statuses.values()].filter((s) => s.at >= since).sort((a, b) => b.at - a.at || cmp(a.o, b.o)).map((s) => structuredClone(s));
    },

    async setHold(h) { holds.set(h.target, { target: h.target, kinds: h.kinds, until: h.until, note: h.note ?? "", keyId: h.keyId, at: h.at }); },
    async clearHold(target) { return holds.delete(target); },
    async holdsFor(targets, now) { return [...holds.values()].filter((h) => targets.includes(h.target) && h.until > now).sort((a, b) => cmp(a.target, b.target)).map((h) => ({ ...h })); },

    async addReport(r) {
      if (reports.some((x) => x.id === r.id)) throw new Error("UNIQUE constraint failed: reports.id");
      reports.push({ id: r.id, event: r.event, kind: r.kind, text: r.text, source: r.source ?? "", received: r.received });
    },
    async reports({ limit = 200, offset = 0 } = {}) { return [...reports].sort(byWhen).reverse().slice(offset, offset + limit).map((r) => ({ ...r })); },
    async deleteReport(id) {
      const i = reports.findIndex((r) => r.id === id);
      if (i >= 0) reports.splice(i, 1);
      return i >= 0;
    },

    async keyByHash(hash) { const k = keys.find((x) => x.hash === hash); return k ? structuredClone(k) : null; },
    async addKey(k) {
      if (keys.some((x) => x.id === k.id)) throw new Error("UNIQUE constraint failed: keys.id");
      if (keys.some((x) => x.hash === k.hash)) throw new Error("UNIQUE constraint failed: keys.hash");
      keys.push(structuredClone({ ...k, madeBy: k.madeBy ?? null, revoked: null }));
    },
    async listKeys() { return keys.map((k) => keyListed(structuredClone(k))).sort((a, b) => a.made - b.made); },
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
      return notes.filter((n) => n.received >= since && (!status || n.status === status) && (!keyId || n.key_id === keyId))
        .sort(byWhen).slice(0, limit).map((n) => ({ ...n, by: nameOf(n.key_id) }));
    },
    async setNoteStatus(id, status) { const n = notes.find((x) => x.id === id); if (n) n.status = status; return Boolean(n); },
    async putPhoto(id, type, bytes) { photos.set(id, { type, bytes: new Uint8Array(bytes) }); const n = notes.find((x) => x.id === id); if (n) n.photo = 1; },
    async photo(id) { const p = photos.get(id); return p ? { type: p.type, bytes: p.bytes } : null; },
    async deletePhoto(id) {
      const had = photos.delete(id);
      const n = notes.find((x) => x.id === id);
      if (n) n.photo = 0;
      return had;
    },

    async purge({ readingsBefore, statusBefore, countsBefore, reportsBefore, now }) {
      for (let i = reports.length - 1; i >= 0; i--) if (reports[i].received < reportsBefore) reports.splice(i, 1);
      for (const list of [sightings, parking]) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i].at < readingsBefore) list.splice(i, 1);
      }
      for (const [o, s] of statuses) if (s.at < statusBefore) statuses.delete(o);
      for (const [k, c] of counts) if (c.day < countsBefore) counts.delete(k);
      for (const [target, h] of holds) if (h.until <= now) holds.delete(target);
    },
  };
}

// db is D1's binding, or anything with its prepare().bind().run()/all() and batch() shape.
export function d1Store(db) {
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results ?? [];
  const run = async (sql, ...args) => db.prepare(sql).bind(...args).run();
  const changed = (r) => (r.meta?.changes ?? 0) > 0;
  const BUMP = "INSERT INTO counts (day, scope, kind, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, scope, kind) DO UPDATE SET n = n + 1 RETURNING n";
  const bumped = (day, scope, kind) => db.prepare(BUMP).bind(day, scope, kind);

  return {
    async ping() {
      await all("SELECT 1");
      return true;
    },

    async addSighting(r) {
      await run("INSERT INTO sighting_reports (o, what, miles, at, trusted, label) VALUES (?, ?, ?, ?, ?, ?)", r.o, r.what, r.miles, r.at, r.trusted ? 1 : 0, r.label ?? null);
    },
    async sightings(o, since, limit = 200) {
      return (await all("SELECT o, what, miles, at, trusted, label FROM sighting_reports WHERE o = ? AND at >= ? ORDER BY at DESC, rowid DESC LIMIT ?", o, since, limit)).map(sightingOut);
    },
    async addParking(r) {
      await run("INSERT INTO parking_reports (o, cell, state, at) VALUES (?, ?, ?, ?)", r.o, r.cell, r.state, r.at);
    },
    async parking(o, since, limit = 100) {
      return (await all("SELECT o, cell, state, at FROM parking_reports WHERE o = ? AND at >= ? ORDER BY at DESC, rowid DESC LIMIT ?", o, since, limit)).map(parkingOut);
    },
    async clearReadings(o) {
      await db.batch([
        db.prepare("DELETE FROM sighting_reports WHERE o = ?").bind(o),
        db.prepare("DELETE FROM parking_reports WHERE o = ?").bind(o),
      ]);
    },

    async bump(day, scope, kind) {
      const [row] = (await bumped(day, scope, kind).all()).results;
      return row.n;
    },
    async bumpMany(list) {
      if (list.length === 0) return [];
      const out = await db.batch(list.map(({ day, scope, kind }) => bumped(day, scope, kind)));
      return out.map((r) => r.results[0].n);
    },
    counts: (day) => all("SELECT scope, kind, n FROM counts WHERE day = ? ORDER BY scope, kind", day),

    async setStatus(s) {
      await run(
        `INSERT INTO statuses (o, series, region, date, new_date, state, note, source_name, source_url, key_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (o) DO UPDATE SET series = excluded.series, region = excluded.region, date = excluded.date, new_date = excluded.new_date, state = excluded.state,
           note = excluded.note, source_name = excluded.source_name, source_url = excluded.source_url, key_id = excluded.key_id, at = excluded.at`,
        ...statusRow(s),
      );
    },
    async clearStatus(o) { return changed(await run("DELETE FROM statuses WHERE o = ?", o)); },
    async status(o) { const [row] = await all("SELECT * FROM statuses WHERE o = ?", o); return row ? statusOut(row) : null; },
    async statusesFor(region, date) {
      return (await all("SELECT * FROM statuses WHERE region = ? AND (date = ? OR new_date = ?) ORDER BY o", region, date, date)).map(statusOut);
    },
    async statusesSince(since) { return (await all("SELECT * FROM statuses WHERE at >= ? ORDER BY at DESC, o", since)).map(statusOut); },

    async setHold(h) {
      await run(
        `INSERT INTO holds (target, kinds, until, note, key_id, at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (target) DO UPDATE SET kinds = excluded.kinds, until = excluded.until, note = excluded.note, key_id = excluded.key_id, at = excluded.at`,
        h.target, h.kinds, h.until, h.note ?? "", h.keyId, h.at,
      );
    },
    async clearHold(target) { return changed(await run("DELETE FROM holds WHERE target = ?", target)); },
    async holdsFor(targets, now) {
      if (targets.length === 0) return [];
      const marks = targets.map(() => "?").join(", ");
      return (await all(`SELECT target, kinds, until, note, key_id, at FROM holds WHERE target IN (${marks}) AND until > ? ORDER BY target`, ...targets, now)).map(holdOut);
    },

    async addReport(r) {
      await run("INSERT INTO reports (id, event, kind, text, source, received) VALUES (?, ?, ?, ?, ?, ?)", r.id, r.event, r.kind, r.text, r.source ?? "", r.received);
    },
    async reports({ limit = 200, offset = 0 } = {}) {
      return (await all("SELECT id, event, kind, text, source, received FROM reports ORDER BY received DESC, id DESC LIMIT ? OFFSET ?", limit, offset)).map(reportOut);
    },
    async deleteReport(id) { return changed(await run("DELETE FROM reports WHERE id = ?", id)); },

    async keyByHash(hash) { const [k] = await all("SELECT * FROM keys WHERE hash = ?", hash); return k ? keyOut(k) : null; },
    async addKey(k) {
      await run(
        "INSERT INTO keys (id, hash, name, label, capabilities, scope, expires, made, made_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        k.id, k.hash, k.name, k.label, JSON.stringify(k.capabilities), JSON.stringify(k.scope), k.expires, k.made, k.madeBy ?? null,
      );
    },
    async listKeys() { return (await all("SELECT * FROM keys ORDER BY made, id")).map((k) => keyListed(keyOut(k))); },
    async revokeKey(id, at) { return changed(await run("UPDATE keys SET revoked = ? WHERE id = ? AND revoked IS NULL", at, id)); },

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
      return all(`SELECT ${cols}, k.name AS by FROM notes n LEFT JOIN keys k ON k.id = n.key_id WHERE ${where.join(" AND ")} ORDER BY n.received, n.id LIMIT ?`, ...args, limit);
    },
    async setNoteStatus(id, status) { return changed(await run("UPDATE notes SET status = ? WHERE id = ?", status, id)); },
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
    async deletePhoto(id) {
      const [gone] = await db.batch([
        db.prepare("DELETE FROM note_photos WHERE note_id = ?").bind(id),
        db.prepare("UPDATE notes SET photo = 0 WHERE id = ?").bind(id),
      ]);
      return changed(gone);
    },

    // The readings delete also covers the old tables' rows (the tables stay), so the promise to
    // delete within about a day holds for anything the backend before this one wrote.
    // Unread reports go at `reportsBefore`; a closed one is already deleted by the admin route.
    async purge({ readingsBefore, statusBefore, countsBefore, reportsBefore, now }) {
      await db.batch([
        db.prepare("DELETE FROM sighting_reports WHERE at < ?").bind(readingsBefore),
        db.prepare("DELETE FROM parking_reports WHERE at < ?").bind(readingsBefore),
        db.prepare("DELETE FROM sightings WHERE at < ?").bind(readingsBefore),
        db.prepare("DELETE FROM parking WHERE at < ?").bind(readingsBefore),
        db.prepare("DELETE FROM statuses WHERE at < ?").bind(statusBefore),
        db.prepare("DELETE FROM counts WHERE day < ?").bind(countsBefore),
        db.prepare("DELETE FROM holds WHERE until <= ?").bind(now),
        db.prepare("DELETE FROM reports WHERE received < ?").bind(reportsBefore),
      ]);
    },
  };
}
