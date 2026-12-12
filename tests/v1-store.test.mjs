import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { d1Store, memoryStore } from "../worker/src/v1/store.mjs";

let DatabaseSync = null;
let noSqlite = false;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch {
  noSqlite = `node:sqlite does not load on Node ${process.versions.node}; the D1 backing is not run here`;
  console.log(`skipped: ${noSqlite}`);
}

const migration = (f) => readFileSync(fileURLToPath(new URL(`../worker/migrations/${f}`, import.meta.url)), "utf8");

// D1's prepare().bind().run()/all()/first() and batch() shape, over a real SQLite.
function d1Over(db) {
  const exec = (sql, args) => {
    const rows = db.prepare(sql).all(...args).map((r) => ({ ...r }));
    const select = /^\s*SELECT\b/i.test(sql);
    const changes = select ? 0 : db.prepare("SELECT changes() AS c").get().c;
    return { success: true, results: rows, meta: { changes } };
  };
  const stmt = (sql, args) => ({
    run: async () => exec(sql, args),
    all: async () => exec(sql, args),
    first: async (col) => {
      const [row] = exec(sql, args).results;
      return row === undefined ? null : col ? row[col] : row;
    },
    exec: () => exec(sql, args),
  });
  const adapter = {
    batches: 0,
    prepare: (sql) => ({ ...stmt(sql, []), bind: (...args) => stmt(sql, args) }),
    async batch(list) {
      adapter.batches++;
      db.exec("BEGIN");
      try {
        const out = list.map((s) => s.exec());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return adapter;
}

const BACKINGS = [
  { name: "memory", skip: false, make: () => ({ store: memoryStore() }) },
  {
    name: "d1",
    skip: noSqlite,
    make() {
      const db = new DatabaseSync(":memory:");
      db.exec(migration("0001_init.sql"));
      db.exec(migration("0002_live_v1.sql"));
      const d1 = d1Over(db);
      return { store: d1Store(d1), db, d1 };
    },
  },
];

const DAY = "2027-01-02";
const O = "os-night@2027-01-02";
const P = "later@2027-02-01";
const KEY = { id: "k1", hash: "h1", name: "phone", label: "volunteer", capabilities: ["notes:write"], scope: { regions: ["ms-coast"] }, expires: 9e12, made: 1000, madeBy: null };
const note = (id, extra = {}) => ({ id, kind: "other", parade: null, region: null, at: 5, lat: null, lon: null, acc: null, text: "t", fields: { a: 1 }, ...extra });
const status = (o, extra = {}) => ({
  o, series: o.split("@")[0], region: "ms-coast", date: o.split("@")[1], newDate: null, state: "delayed", note: "",
  source: { name: "the krewe", url: null }, keyId: "k1", at: 100, ...extra,
});

for (const { name, skip, make } of BACKINGS) {
  const t = (title, fn) => test(`${name}: ${title}`, { skip }, () => fn(make()));

  t("ping answers", async ({ store }) => {
    assert.equal(await store.ping(), true);
  });

  t("sightings come newest first, for one occurrence, since a time, up to a limit", async ({ store }) => {
    await store.addSighting({ o: O, what: "front", miles: 1, at: 100 });
    await store.addSighting({ o: O, what: "end", miles: 0.5, at: 300, trusted: true, label: "city" });
    await store.addSighting({ o: O, what: "front", miles: 1.5, at: 200 });
    await store.addSighting({ o: P, what: "front", miles: 9, at: 400 });
    assert.deepEqual(await store.sightings(O, 0), [
      { o: O, what: "end", miles: 0.5, at: 300, trusted: true, label: "city" },
      { o: O, what: "front", miles: 1.5, at: 200, trusted: false, label: null },
      { o: O, what: "front", miles: 1, at: 100, trusted: false, label: null },
    ]);
    assert.deepEqual((await store.sightings(O, 200)).map((r) => r.at), [300, 200], "since is inclusive");
    assert.deepEqual((await store.sightings(O, 0, 2)).map((r) => r.at), [300, 200]);
    assert.deepEqual(await store.sightings("nobody@2027-01-02", 0), []);
  });

  t("the sightings limit defaults to 200 and parking to 100", async ({ store }) => {
    for (let i = 0; i < 210; i++) await store.addSighting({ o: O, what: "front", miles: 1, at: i });
    for (let i = 0; i < 110; i++) await store.addParking({ o: O, cell: "30.396,-88.885", state: "full", at: i });
    assert.equal((await store.sightings(O, 0)).length, 200);
    assert.equal((await store.parking(O, 0)).length, 100);
    assert.equal((await store.sightings(O, 0))[0].at, 209);
  });

  t("parking reports come newest first, for one occurrence, since a time, up to a limit", async ({ store }) => {
    await store.addParking({ o: O, cell: "30.396,-88.885", state: "full", at: 100 });
    await store.addParking({ o: O, cell: "30.397,-88.886", state: "spaces", at: 300 });
    await store.addParking({ o: O, cell: "30.396,-88.885", state: "spaces", at: 200 });
    await store.addParking({ o: P, cell: "30.4,-88.9", state: "full", at: 400 });
    assert.deepEqual(await store.parking(O, 0), [
      { o: O, cell: "30.397,-88.886", state: "spaces", at: 300 },
      { o: O, cell: "30.396,-88.885", state: "spaces", at: 200 },
      { o: O, cell: "30.396,-88.885", state: "full", at: 100 },
    ]);
    assert.deepEqual((await store.parking(O, 200)).map((r) => r.at), [300, 200]);
    assert.deepEqual((await store.parking(O, 0, 1)).map((r) => r.at), [300]);
  });

  t("clearReadings removes one occurrence's sightings and parking, and no other", async ({ store }) => {
    await store.addSighting({ o: O, what: "front", miles: 1, at: 100 });
    await store.addSighting({ o: P, what: "front", miles: 1, at: 100 });
    await store.addParking({ o: O, cell: "30.396,-88.885", state: "full", at: 100 });
    await store.addParking({ o: P, cell: "30.396,-88.885", state: "full", at: 100 });
    await store.clearReadings(O);
    assert.deepEqual(await store.sightings(O, 0), []);
    assert.deepEqual(await store.parking(O, 0), []);
    assert.equal((await store.sightings(P, 0)).length, 1);
    assert.equal((await store.parking(P, 0)).length, 1);
  });

  t("bump counts up from 1 per day, scope and kind", async ({ store }) => {
    assert.equal(await store.bump(DAY, "", "sighting"), 1);
    assert.equal(await store.bump(DAY, "", "sighting"), 2);
    assert.equal(await store.bump(DAY, O, "sighting"), 1);
    assert.equal(await store.bump(DAY, "", "parking"), 1);
    assert.equal(await store.bump("2027-01-03", "", "sighting"), 1);
    assert.equal(await store.bump(DAY, "", "sighting"), 3);
  });

  t("bumpMany bumps each counter and answers each new count, in order", async ({ store }) => {
    await store.bump(DAY, "", "sighting");
    assert.deepEqual(await store.bumpMany([{ day: DAY, scope: "", kind: "sighting" }, { day: DAY, scope: O, kind: "sighting" }]), [2, 1]);
    assert.deepEqual(await store.bumpMany([{ day: DAY, scope: "", kind: "sighting" }, { day: DAY, scope: O, kind: "sighting" }]), [3, 2]);
    assert.deepEqual(await store.bumpMany([]), []);
  });

  t("counts(day) lists that day's rows by scope then kind", async ({ store }) => {
    await store.bump(DAY, O, "sighting");
    await store.bump(DAY, "", "parking");
    await store.bump(DAY, "", "sighting");
    await store.bump(DAY, "", "sighting");
    await store.bump("2027-01-03", "", "sighting");
    assert.deepEqual(await store.counts(DAY), [
      { scope: "", kind: "parking", n: 1 },
      { scope: "", kind: "sighting", n: 2 },
      { scope: O, kind: "sighting", n: 1 },
    ]);
    assert.deepEqual(await store.counts("2030-01-01"), []);
  });

  t("a status is set, read, replaced and cleared by occurrence", async ({ store }) => {
    assert.equal(await store.status(O), null);
    await store.setStatus(status(O));
    assert.deepEqual(await store.status(O), status(O));
    await store.setStatus(status(O, { state: "cancelled", note: "rain", source: { name: "the city", url: "https://example.test/x" }, at: 200 }));
    const got = await store.status(O);
    assert.equal(got.state, "cancelled");
    assert.deepEqual(got.source, { name: "the city", url: "https://example.test/x" });
    assert.equal(got.at, 200);
    assert.equal(await store.clearStatus(O), true);
    assert.equal(await store.status(O), null);
    assert.equal(await store.clearStatus(O), false);
  });

  t("statusesFor finds a region's rows by their date or their new date", async ({ store }) => {
    await store.setStatus(status("a@2027-02-06"));
    await store.setStatus(status("b@2027-02-04", { state: "moved", newDate: "2027-02-06" }));
    await store.setStatus(status("c@2027-02-07"));
    await store.setStatus(status("d@2027-02-06", { region: "la-nola" }));
    assert.deepEqual((await store.statusesFor("ms-coast", "2027-02-06")).map((s) => s.o).sort(), ["a@2027-02-06", "b@2027-02-04"]);
    assert.deepEqual((await store.statusesFor("ms-coast", "2027-02-04")).map((s) => s.o), ["b@2027-02-04"]);
    assert.deepEqual(await store.statusesFor("ms-coast", "2030-01-01"), []);
    assert.deepEqual((await store.statusesFor("ms-coast", "2027-02-06")).find((s) => s.o === "b@2027-02-04").newDate, "2027-02-06");
  });

  t("statusesSince lists statuses set at or after a time, newest first", async ({ store }) => {
    await store.setStatus(status("a@2027-02-06", { at: 100 }));
    await store.setStatus(status("b@2027-02-06", { at: 300 }));
    await store.setStatus(status("c@2027-02-06", { at: 200 }));
    assert.deepEqual((await store.statusesSince(200)).map((s) => s.o), ["b@2027-02-06", "c@2027-02-06"]);
    assert.equal((await store.statusesSince(0)).length, 3);
  });

  t("holdsFor answers the unexpired holds on the targets asked, and a hold is replaced and cleared by target", async ({ store }) => {
    const hold = (target, until, extra = {}) => ({ target, kinds: "all", until, note: "", keyId: "k1", at: 1, ...extra });
    await store.setHold(hold(O, 1000));
    await store.setHold(hold("*", 2000, { kinds: "parking", note: "all pause" }));
    await store.setHold(hold(P, 5000));
    await store.setHold(hold("old@2027-01-01", 10));
    assert.deepEqual((await store.holdsFor([O, "*"], 500)).map((h) => h.target).sort(), ["*", O]);
    assert.deepEqual((await store.holdsFor([O, "*"], 1000)).map((h) => h.target), ["*"], "a hold ends at its until");
    assert.deepEqual(await store.holdsFor([O, "*"], 2000), []);
    assert.deepEqual(await store.holdsFor(["old@2027-01-01"], 500), []);
    assert.deepEqual((await store.holdsFor(["*"], 500))[0], hold("*", 2000, { kinds: "parking", note: "all pause" }));
    await store.setHold(hold(O, 9000, { kinds: "sighting" }));
    assert.deepEqual(await store.holdsFor([O], 5000), [hold(O, 9000, { kinds: "sighting" })]);
    assert.equal(await store.clearHold(O), true);
    assert.equal(await store.clearHold(O), false);
    assert.deepEqual(await store.holdsFor([O], 0), []);
  });

  t("reports are stored, listed newest first up to a limit from an offset, and deleted by id", async ({ store }) => {
    const r = (id, received, extra = {}) => ({ id, event: "os-night", kind: "wrong-time", text: "it is at 7", source: "", received, ...extra });
    await store.addReport(r("r2", 200));
    await store.addReport(r("r1", 100, { source: "https://example.test/a" }));
    await store.addReport(r("r3", 300));
    await store.addReport(r("r4", 300));
    assert.deepEqual((await store.reports()).map((x) => x.id), ["r4", "r3", "r2", "r1"], "the same time: the later id first");
    assert.deepEqual((await store.reports({ limit: 2 })).map((x) => x.id), ["r4", "r3"]);
    assert.deepEqual((await store.reports({ limit: 2, offset: 2 })).map((x) => x.id), ["r2", "r1"]);
    assert.deepEqual((await store.reports({ offset: 4 })).map((x) => x.id), []);
    assert.deepEqual((await store.reports()).at(-1), r("r1", 100, { source: "https://example.test/a" }));
    assert.equal(await store.deleteReport("r2"), true);
    assert.equal(await store.deleteReport("r2"), false);
    assert.deepEqual((await store.reports()).map((x) => x.id), ["r4", "r3", "r1"]);
  });

  t("statusesFor, statusesSince and holdsFor come in the order the database gives, with no sorting by the caller", async ({ store }) => {
    for (const o of ["c@2027-02-06", "a@2027-02-06", "b@2027-02-06"]) await store.setStatus(status(o));
    assert.deepEqual((await store.statusesFor("ms-coast", "2027-02-06")).map((s) => s.o), ["a@2027-02-06", "b@2027-02-06", "c@2027-02-06"]);
    await store.setStatus(status("d@2027-02-06", { at: 300 }));
    await store.setStatus(status("e@2027-02-06", { at: 100 }));
    assert.deepEqual((await store.statusesSince(0)).map((s) => s.o), ["d@2027-02-06", "a@2027-02-06", "b@2027-02-06", "c@2027-02-06", "e@2027-02-06"], "newest first, ties by o");
    const hold = (target) => ({ target, kinds: "all", until: 1000, note: "", keyId: "k1", at: 1 });
    for (const target of ["c@2027-02-06", "*", "b@2027-02-06"]) await store.setHold(hold(target));
    assert.deepEqual((await store.holdsFor(["c@2027-02-06", "b@2027-02-06", "*"], 500)).map((h) => h.target), ["*", "b@2027-02-06", "c@2027-02-06"]);
  });

  t("a second key with the same hash or id, or a second report with the same id, is refused", async ({ store }) => {
    await store.addKey(KEY);
    await assert.rejects(() => store.addKey({ ...KEY, id: "k2" }), /UNIQUE|constraint/i);
    await assert.rejects(() => store.addKey({ ...KEY, hash: "h2" }), /UNIQUE|constraint/i);
    assert.deepEqual((await store.listKeys()).map((k) => k.id), ["k1"]);
    const report = { id: "r1", event: "os-night", kind: "wrong-time", text: "t", source: "", received: 100 };
    await store.addReport(report);
    await assert.rejects(() => store.addReport({ ...report, text: "again" }), /UNIQUE|constraint/i);
    assert.deepEqual((await store.reports()).map((r) => r.text), ["t"]);
  });

  t("keys: stored by hash with their capabilities and scope, listed without the hash, revoked once", async ({ store }) => {
    await store.addKey(KEY);
    await store.addKey({ ...KEY, id: "k2", hash: "h2", name: "second", capabilities: ["live:status", "live:hide"], scope: {}, made: 2000, madeBy: "k1" });
    assert.deepEqual(await store.keyByHash("h1"), { ...KEY, revoked: null });
    assert.equal(await store.keyByHash("nope"), null);
    const listed = await store.listKeys();
    assert.deepEqual(listed.map((k) => k.id), ["k1", "k2"]);
    assert.ok(listed.every((k) => !("hash" in k)));
    assert.deepEqual(listed[1].capabilities, ["live:status", "live:hide"]);
    assert.equal(listed[1].madeBy, "k1");
    assert.equal(await store.revokeKey("k1", 5000), true);
    assert.equal(await store.revokeKey("k1", 6000), false);
    assert.equal((await store.keyByHash("h1")).revoked, 5000);
    assert.equal(await store.revokeKey("nope", 1), false);
  });

  t("notes are kept once by id, read with who sent them, filtered, and their status set", async ({ store }) => {
    await store.addKey(KEY);
    assert.deepEqual(await store.addNotes([note("n1"), note("n2")], "k1", 1000), ["n1", "n2"]);
    assert.deepEqual(await store.addNotes([note("n2"), note("n3")], "k1", 2000), ["n3"]);
    assert.deepEqual(await store.addNotes([], "k1", 3000), []);
    assert.equal((await store.note("n1")).text, "t");
    assert.equal(await store.note("nope"), null);
    const all = await store.notes();
    assert.deepEqual(all.map((n) => n.id), ["n1", "n2", "n3"]);
    assert.equal(all[0].by, "phone");
    assert.equal((await store.notes({ since: 2000 })).length, 1);
    assert.equal((await store.notes({ keyId: "other" })).length, 0);
    assert.equal((await store.notes({ limit: 2 })).length, 2);
    assert.equal(await store.setNoteStatus("n1", "used"), true);
    assert.equal(await store.setNoteStatus("nope", "used"), false);
    assert.deepEqual((await store.notes({ status: "used" })).map((n) => n.id), ["n1"]);
    assert.equal((await store.note("n1")).status, "used");
  });

  t("a photo is kept for a note and deleting it sets photo back to 0", async ({ store }) => {
    await store.addKey(KEY);
    await store.addNotes([note("n1")], "k1", 1000);
    assert.equal(Number((await store.note("n1")).photo), 0);
    await store.putPhoto("n1", "image/jpeg", new Uint8Array([1, 2, 3]));
    assert.equal(Number((await store.note("n1")).photo), 1);
    const p = await store.photo("n1");
    assert.equal(p.type, "image/jpeg");
    assert.deepEqual([...p.bytes], [1, 2, 3]);
    assert.equal(await store.deletePhoto("n1"), true);
    assert.equal(await store.photo("n1"), null);
    assert.equal(Number((await store.note("n1")).photo), 0);
    assert.equal(await store.deletePhoto("n1"), false);
  });

  t("purge keeps a row exactly at its cut and deletes what is older, for readings, statuses, counts and holds", async ({ store }) => {
    for (const at of [99, 100, 101]) {
      await store.addSighting({ o: O, what: "front", miles: 1, at });
      await store.addParking({ o: O, cell: "30.396,-88.885", state: "full", at });
    }
    for (const at of [199, 200]) await store.setStatus(status(`s${at}@2027-02-06`, { at }));
    await store.bump("2027-01-01", "", "sighting");
    await store.bump("2027-01-02", "", "sighting");
    await store.setHold({ target: "gone", kinds: "all", until: 1000, note: "", keyId: "k1", at: 1 });
    await store.setHold({ target: "kept", kinds: "all", until: 1001, note: "", keyId: "k1", at: 1 });
    for (const received of [299, 300, 301]) await store.addReport({ id: `r${received}`, event: "os-night", kind: "wrong-time", text: "t", source: "", received });
    await store.purge({ readingsBefore: 100, statusBefore: 200, countsBefore: "2027-01-02", reportsBefore: 300, now: 1000 });
    assert.deepEqual((await store.reports()).map((r) => r.received), [301, 300], "an unread report is kept at its cut and deleted when older");
    assert.deepEqual((await store.sightings(O, 0)).map((r) => r.at), [101, 100]);
    assert.deepEqual((await store.parking(O, 0)).map((r) => r.at), [101, 100]);
    assert.deepEqual((await store.statusesSince(0)).map((s) => s.at), [200]);
    assert.deepEqual(await store.counts("2027-01-01"), []);
    assert.equal((await store.counts("2027-01-02")).length, 1);
    assert.deepEqual((await store.holdsFor(["gone", "kept"], 0)).map((h) => h.target), ["kept"]);
  });

  t("purge leaves keys and notes alone", async ({ store }) => {
    await store.addKey(KEY);
    await store.addNotes([note("n1")], "k1", 1);
    await store.purge({ readingsBefore: 1e15, statusBefore: 1e15, countsBefore: "9999-12-31", reportsBefore: 0, now: 1e15 });
    assert.equal((await store.listKeys()).length, 1);
    assert.equal((await store.notes()).length, 1);
  });
}

test("d1: bumpMany is one batch, and a failing statement in it changes nothing", { skip: noSqlite }, async () => {
  const { store, d1 } = BACKINGS[1].make();
  await store.bumpMany([{ day: DAY, scope: "", kind: "sighting" }, { day: DAY, scope: O, kind: "sighting" }]);
  assert.equal(d1.batches, 1);
  await assert.rejects(store.bumpMany([{ day: DAY, scope: "", kind: "sighting" }, { day: DAY, scope: O, kind: null }]));
  assert.deepEqual(await store.counts(DAY), [{ scope: "", kind: "sighting", n: 1 }, { scope: O, kind: "sighting", n: 1 }]);
});

test("d1: purge is one batch and also clears old-shape readings, keeping the old tables", { skip: noSqlite }, async () => {
  const { store, db, d1 } = BACKINGS[1].make();
  db.exec("INSERT INTO sightings (parade, kind, miles, at) VALUES ('p', 'front', 1, 99), ('p', 'front', 1, 100)");
  db.exec("INSERT INTO parking (lat, lon, state, at) VALUES (30.4, -88.9, 'full', 99), (30.4, -88.9, 'full', 100)");
  const before = d1.batches;
  await store.purge({ readingsBefore: 100, statusBefore: 0, countsBefore: "0000-00-00", reportsBefore: 0, now: 0 });
  assert.equal(d1.batches, before + 1);
  assert.deepEqual(db.prepare("SELECT at FROM sightings").all().map((r) => r.at), [100]);
  assert.deepEqual(db.prepare("SELECT at FROM parking").all().map((r) => r.at), [100]);
});

test("d1: a key made before the new tables is read through keyByHash, and its notes join it", { skip: noSqlite }, async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(migration("0001_init.sql"));
  db.exec("INSERT INTO admin_keys (id, hash, name, role, made) VALUES ('old', 'oldhash', 'old phone', 'owner', 1000)");
  db.exec("INSERT INTO notes (id, key_id, kind, at, received, text, fields) VALUES ('n1', 'old', 'other', 1, 1, 'x', '{}')");
  db.exec(migration("0002_live_v1.sql"));
  const store = d1Store(d1Over(db));
  const key = await store.keyByHash("oldhash");
  assert.equal(key.id, "old");
  assert.equal(key.capabilities.length, 8);
  assert.deepEqual(key.scope, {});
  assert.equal((await store.notes())[0].by, "old phone");
});
