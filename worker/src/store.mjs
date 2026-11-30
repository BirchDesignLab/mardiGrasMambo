// One storage interface, two backings: D1 on the deployed worker, memory for tests and the local
// fake. Everything is async. `at` is milliseconds. Nothing here records who sent a reading.
import { RETAIN_MS } from "../../lib/live.mjs";

const TABLES = { sighting: "sightings", parking: "parking" };

export function memoryStore() {
  const rows = { sighting: [], parking: [] };
  return {
    async addSighting(r) { rows.sighting.push({ ...r }); },
    async addParking(r) { rows.parking.push({ ...r }); },
    async sightings(parade, since) { return rows.sighting.filter((r) => r.parade === parade && r.at >= since).map((r) => ({ ...r })); },
    async parking(since) { return rows.parking.filter((r) => r.at >= since).map((r) => ({ ...r })); },
    async count(what, since) { return rows[what].filter((r) => r.at >= since).length; },
    async purge(before) {
      for (const k of Object.keys(rows)) rows[k] = rows[k].filter((r) => r.at >= before);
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
  };
}

export const storeFor = (env) => (env.DB ? d1Store(env.DB) : null);
export const purgeOld = (store, now) => store.purge(now - RETAIN_MS);
