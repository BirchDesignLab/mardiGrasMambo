import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expectedSchema, liveSchema, diffSchemas, main as schemaDiffMain } from "../scripts/deploy/schema-diff.mjs";
import { renderWorkerConfig, main as workerConfigMain } from "../scripts/deploy/worker-config.mjs";
import { pickVersions, main as versionsMain } from "../scripts/deploy/versions.mjs";
import {
  checkBuild, checkHeaders, checkHealth, checkRead, checkHttps, checkHsts, runSmoke, defaultParade, firstSeries, main as smokeMain,
} from "../scripts/deploy/smoke.mjs";

const init = readFileSync(new URL("../worker/migrations/0001_init.sql", import.meta.url), "utf8");

test("expectedSchema reads every table, column and index of the first migration", () => {
  assert.deepEqual(expectedSchema([init]), {
    tables: {
      sightings: ["parade", "kind", "miles", "at"],
      parking: ["lat", "lon", "state", "at"],
      admin_keys: ["id", "hash", "name", "role", "made", "revoked"],
      notes: ["id", "key_id", "kind", "parade", "region", "at", "received", "lat", "lon", "acc", "text", "fields", "status", "photo"],
      note_photos: ["note_id", "type", "bytes"],
    },
    uniques: { admin_keys: [["hash"]] },
    indexes: {
      sightings_parade_at: { table: "sightings", unique: false, columns: ["parade", "at"], directions: ["ASC", "ASC"] },
      sightings_at: { table: "sightings", unique: false, columns: ["at"], directions: ["ASC"] },
      parking_at: { table: "parking", unique: false, columns: ["at"], directions: ["ASC"] },
      notes_received: { table: "notes", unique: false, columns: ["received"], directions: ["ASC"] },
    },
  });
});

test("expectedSchema adds later files in order: tables, added columns, indexes; skips comments, constraints and data", () => {
  const later = [
    "-- a comment; with a semicolon and CREATE TABLE words",
    "CREATE TABLE IF NOT EXISTS \"pins\" (",
    "  a TEXT NOT NULL DEFAULT 'x, y',",
    "  `b` INTEGER CHECK (b IN (1, 2)),",
    "  PRIMARY KEY (a, b),",
    "  UNIQUE (b),",
    "  CONSTRAINT c CHECK (a <> ''),",
    "  FOREIGN KEY (a) REFERENCES notes (id)",
    ");",
    "create unique index if not exists pins_b on pins (b DESC, a COLLATE NOCASE);",
    "ALTER TABLE notes ADD COLUMN check_only TEXT;",
    "ALTER TABLE pins ADD c REAL;",
    "INSERT INTO pins (a, b) VALUES ('q', 1);",
  ].join("\n");
  const s = expectedSchema([init, later]);
  assert.deepEqual(s.tables.pins, ["a", "b", "c"]);
  assert.deepEqual(s.tables.notes.at(-1), "check_only");
  assert.deepEqual(s.uniques.pins, [["b"]]);
  assert.deepEqual(s.indexes.pins_b, { table: "pins", unique: true, columns: ["b", "a"], directions: ["DESC", "ASC"] });
  assert.equal(Object.keys(s.tables).length, 6);
});

test("expectedSchema refuses schema statements it cannot read", () => {
  for (const sql of ["CREATE VIEW v AS SELECT 1;", "CREATE TRIGGER t AFTER INSERT ON notes BEGIN SELECT 1; END;", "ALTER TABLE notes RENAME TO n;", "ALTER TABLE gone ADD COLUMN x TEXT;"]) {
    assert.throws(() => expectedSchema([init, sql]), /cannot read/, sql);
  }
});

test("expectedSchema strips -- and /* */ comments only outside quotes, and splits statements only outside quotes", () => {
  const sql = [
    "CREATE TABLE IF NOT EXISTS t (",
    "  a TEXT DEFAULT '--', -- it's a comment with a quote",
    "  b TEXT DEFAULT 'x;y' /* it's ; a block */,",
    "  \"my col\" TEXT,",
    "  [other col] INTEGER,",
    "  `third col` REAL,",
    "  c TEXT DEFAULT 'it''s UNIQUE' -- UNIQUE",
    ");",
    "CREATE INDEX IF NOT EXISTS t_my ON t (\"my col\", [other col] DESC);",
  ].join("\n");
  const s = expectedSchema([sql]);
  assert.deepEqual(s.tables.t, ["a", "b", "my col", "other col", "third col", "c"]);
  assert.deepEqual(s.indexes.t_my, { table: "t", unique: false, columns: ["my col", "other col"], directions: ["ASC", "DESC"] });
  assert.deepEqual(s.uniques, {}, "a UNIQUE inside a string or a comment is not a constraint");
});

// What `wrangler d1 execute DB --remote --json --command "SELECT type, name, tbl_name, sql FROM sqlite_master"`
// prints: the D1 query API's result list, one entry per statement (wrangler-dist/cli.js, src/d1/execute.ts:
// executeRemotely and the command's handler). SQLite keeps each CREATE's text without IF NOT EXISTS.
function liveRows(sqlText) {
  return sqlText.replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean).map((s) => {
    const sql = s.replace(/IF NOT EXISTS /i, "");
    const [, type, name, table] = /^CREATE (TABLE|INDEX) (\w+)(?: ON (\w+))?/i.exec(sql);
    return { type: type.toLowerCase(), name, tbl_name: table ?? name, sql };
  });
}
function liveJson(rows) {
  return [{
    results: [
      { type: "table", name: "d1_migrations", tbl_name: "d1_migrations", sql: "CREATE TABLE \"d1_migrations\"(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)" },
      { type: "index", name: "sqlite_autoindex_d1_migrations_1", tbl_name: "d1_migrations", sql: null },
      { type: "table", name: "sqlite_sequence", tbl_name: "sqlite_sequence", sql: "CREATE TABLE sqlite_sequence(name,seq)" },
      { type: "table", name: "_cf_KV", tbl_name: "_cf_KV", sql: "CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB) WITHOUT ROWID" },
      ...rows,
      { type: "index", name: "sqlite_autoindex_notes_1", tbl_name: "notes", sql: null },
    ],
    success: true,
    meta: { served_by: "v3-prod", duration: 0.2, changes: 0, last_row_id: 0, changed_db: false, size_after: 65536, rows_read: 20, rows_written: 0 },
  }];
}

test("liveSchema reads the sqlite_master rows into the expectedSchema shape, ignoring sqlite_%, _cf_% and d1_migrations", () => {
  assert.deepEqual(liveSchema(liveJson(liveRows(init))), expectedSchema([init]));
});

test("liveSchema reads a column added later, which SQLite appends to the table's CREATE text", () => {
  const rows = liveRows(init).map((r) => (r.name === "notes" ? { ...r, sql: r.sql.replace(/\)$/, ", check_only TEXT)") } : r));
  assert.equal(liveSchema(liveJson(rows)).tables.notes.at(-1), "check_only");
});

test("liveSchema fails loudly on anything but one successful result list of sqlite_master rows", () => {
  const ok = liveJson(liveRows(init));
  const rows = (...results) => [{ results, success: true }];
  const bad = [
    [{}, /expected \[\{ results/],
    [[], /expected \[\{ results/],
    [[...ok, ...ok], /expected \[\{ results/],
    [[{ ...ok[0], success: false }], /expected \[\{ results/],
    [[{ results: {}, success: true }], /expected \[\{ results/],
    [{ error: { text: "no such table" } }, /wrangler reported an error: no such table/],
    [rows({ name: "x" }), /lacks type, name or tbl_name/],
    [rows({ type: "table", name: "x", tbl_name: "x", sql: null }), /no sql for table x/],
    [rows({ type: "view", name: "v", tbl_name: "v", sql: "CREATE VIEW v AS SELECT 1" }), /cannot read: view v/],
    [rows({ type: "trigger", name: "g", tbl_name: "notes", sql: "CREATE TRIGGER g" }), /cannot read: trigger g/],
  ];
  for (const [json, message] of bad) assert.throws(() => liveSchema(json), message, JSON.stringify(json));
});

test("diffSchemas is empty when the live schema matches the migrations", () => {
  assert.deepEqual(diffSchemas(expectedSchema([init]), liveSchema(liveJson(liveRows(init)))), []);
});

test("diffSchemas lists every missing or extra table, column and index, and an index that differs", () => {
  const want = expectedSchema([init]);
  const live = structuredClone(want);
  delete live.tables.note_photos;
  live.tables.pins = ["a"];
  live.tables.notes = live.tables.notes.filter((c) => c !== "photo").concat("extra_col");
  delete live.indexes.parking_at;
  live.indexes.pins_a = { table: "pins", columns: ["a"] };
  live.indexes.sightings_parade_at = { ...live.indexes.sightings_parade_at, columns: ["parade"], directions: ["ASC"] };
  assert.deepEqual(diffSchemas(want, live), [
    "missing table note_photos",
    "extra table pins",
    "missing column notes.photo",
    "extra column notes.extra_col",
    "missing index parking_at",
    "extra index pins_a",
    "index sightings_parade_at differs: migrations ON sightings (parade, at), live ON sightings (parade)",
  ]);
});

test("expectedSchema reads UNIQUE: inline on a column, table-level (named or not), and on an index; and each index column's direction", () => {
  const sql = [
    "CREATE TABLE u (a TEXT UNIQUE, b TEXT NOT NULL UNIQUE ON CONFLICT FAIL, c TEXT, d TEXT, e TEXT DEFAULT 'unique',",
    "  UNIQUE (d, c), CONSTRAINT named UNIQUE (\"e\"), UNIQUE (c, d), UNIQUE (a));",
    "CREATE UNIQUE INDEX u_cd ON u (c DESC, d asc, e COLLATE NOCASE DESC);",
    "CREATE INDEX u_c ON u (c);",
  ].join("\n");
  const s = expectedSchema([sql]);
  assert.deepEqual(s.tables.u, ["a", "b", "c", "d", "e"]);
  assert.deepEqual(s.uniques.u, [["a"], ["b"], ["c", "d"], ["d", "c"], ["e"]], "a sorted set of column lists");
  assert.deepEqual(s.indexes.u_cd, { table: "u", unique: true, columns: ["c", "d", "e"], directions: ["DESC", "ASC", "DESC"] });
  assert.deepEqual(s.indexes.u_c, { table: "u", unique: false, columns: ["c"], directions: ["ASC"] });
});

test("diffSchemas sees UNIQUE and DESC: a unique index vs a plain one, DESC vs ASC", () => {
  const base = "CREATE TABLE t (a TEXT, b TEXT);\n";
  const diff = (want, live) => diffSchemas(expectedSchema([base + want]), expectedSchema([base + live]));
  assert.deepEqual(diff("CREATE UNIQUE INDEX t_a ON t (a);", "CREATE INDEX t_a ON t (a);"), [
    "index t_a differs: migrations UNIQUE ON t (a), live ON t (a)",
  ]);
  assert.deepEqual(diff("CREATE INDEX t_a ON t (a);", "CREATE UNIQUE INDEX t_a ON t (a);"), [
    "index t_a differs: migrations ON t (a), live UNIQUE ON t (a)",
  ]);
  assert.deepEqual(diff("CREATE INDEX t_ab ON t (a, b DESC);", "CREATE INDEX t_ab ON t (a, b);"), [
    "index t_ab differs: migrations ON t (a, b DESC), live ON t (a, b)",
  ]);
  assert.deepEqual(diff("CREATE INDEX t_ab ON t (a, b ASC);", "CREATE INDEX t_ab ON t (a, b);"), [], "ASC is the default");
});

test("diffSchemas sees unique constraints: inline vs none, table-level UNIQUE(a, b), and the order of the list of lists does not matter", () => {
  const diff = (want, live) => diffSchemas(expectedSchema([want]), expectedSchema([live]));
  assert.deepEqual(diff("CREATE TABLE t (a TEXT UNIQUE, b TEXT);", "CREATE TABLE t (a TEXT, b TEXT);"), [
    "table t unique constraints differ: migrations UNIQUE (a), live none",
  ]);
  assert.deepEqual(diff("CREATE TABLE t (a TEXT, b TEXT);", "CREATE TABLE t (a TEXT, b TEXT, UNIQUE (a, b));"), [
    "table t unique constraints differ: migrations none, live UNIQUE (a, b)",
  ]);
  assert.deepEqual(diff("CREATE TABLE t (a TEXT, b TEXT, UNIQUE (a, b));", "CREATE TABLE t (a TEXT, b TEXT, UNIQUE (a), UNIQUE (b));"), [
    "table t unique constraints differ: migrations UNIQUE (a, b), live UNIQUE (a), UNIQUE (b)",
  ]);
  assert.deepEqual(diff("CREATE TABLE t (a TEXT UNIQUE, b TEXT, UNIQUE (a, b));", "CREATE TABLE t (a TEXT, b TEXT, UNIQUE (a, b), UNIQUE (a));"), []);
});

test("diffSchemas through liveSchema: a live index that lost UNIQUE or DESC is reported, and the real migrations match themselves", () => {
  const rows = liveRows(init);
  const live = (edit) => liveSchema(liveJson(rows.map((r) => (r.name === "admin_keys" ? { ...r, sql: edit(r.sql) } : r))));
  assert.deepEqual(diffSchemas(expectedSchema([init]), live((sql) => sql.replace("hash    TEXT NOT NULL UNIQUE", "hash    TEXT NOT NULL"))), [
    "table admin_keys unique constraints differ: migrations UNIQUE (hash), live none",
  ]);
  assert.deepEqual(diffSchemas(expectedSchema([init]), live((sql) => sql)), []);
});

function schemaFiles(liveText, migrations = { "0001_init.sql": init }) {
  const base = mkdtempSync(join(tmpdir(), "mambo-schema-"));
  const dir = join(base, "migrations");
  mkdirSync(dir);
  for (const [name, text] of Object.entries(migrations)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, "README.md"), "not a migration");
  writeFileSync(join(base, "live.json"), liveText);
  return { live: join(base, "live.json"), dir, done: () => rmSync(base, { recursive: true, force: true }) };
}
const capture = () => {
  const out = [];
  return { out, log: (l) => out.push(l) };
};

test("schema-diff CLI exits 0 with one ok line when the live schema matches the numbered migrations", () => {
  const f = schemaFiles(JSON.stringify(liveJson(liveRows(init))));
  try {
    const { out, log } = capture();
    assert.equal(schemaDiffMain(["--live", f.live, "--migrations", f.dir], { log, error: log }), 0);
    assert.deepEqual(out, ["ok   the live schema matches the migrations (5 tables, 4 indexes)"]);
  } finally {
    f.done();
  }
});

test("schema-diff CLI exits 1 listing each difference, reading every numbered migration in order", () => {
  const f = schemaFiles(JSON.stringify(liveJson(liveRows(init))), { "0001_init.sql": init, "0002_more.sql": "ALTER TABLE notes ADD COLUMN check_only TEXT;" });
  try {
    const { out, log } = capture();
    assert.equal(schemaDiffMain(["--live", f.live, "--migrations", f.dir], { log, error: log }), 1);
    assert.deepEqual(out, ["FAIL the live schema differs from the migrations:", "     missing column notes.check_only"]);
  } finally {
    f.done();
  }
});

test("schema-diff CLI exits 1 with a message on unreadable input, and asks for --live", () => {
  for (const [text, message] of [["not json", /--live .* is not JSON/], [JSON.stringify({ error: { text: "auth" } }), /wrangler reported an error: auth/]]) {
    const f = schemaFiles(text);
    try {
      const { out, log } = capture();
      assert.equal(schemaDiffMain(["--live", f.live, "--migrations", f.dir], { log, error: log }), 1);
      assert.match(out.join("\n"), message);
    } finally {
      f.done();
    }
  }
  const { out, log } = capture();
  assert.equal(schemaDiffMain([], { log, error: log }), 1);
  assert.match(out.join("\n"), /usage: node scripts\/deploy\/schema-diff\.mjs --live <file>/);
});

// worker-config.mjs (contract C4)
const workerText = readFileSync(new URL("../worker/wrangler.jsonc", import.meta.url), "utf8");
const workerJson = JSON.parse(workerText.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
const D1_ID = "d1-test-id-0123456789";
const KV_ID = "kv-test-id-9876543210";
const REHEARSAL_D1_ID = "d1-rehearsal-id-5555";

// A copy of the tracked config as it was while it still named the key-value namespace.
const withKv = workerText.replace('"d1_databases"', '"kv_namespaces": [{ "binding": "COUNTS", "id": "REPLACE-WITH-THE-NAMESPACE-ID" }], "d1_databases"');
const withKvJson = JSON.parse(withKv.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));

test("the tracked config names no key-value namespace", () => {
  assert.equal(Object.hasOwn(workerJson, "kv_namespaces"), false);
});

test("renderWorkerConfig, production: strips comment lines and fills only the D1 id; a key-value id given is ignored", () => {
  const want = structuredClone(workerJson);
  want.d1_databases[0].database_id = D1_ID;
  assert.deepEqual(renderWorkerConfig(workerText, { d1Id: D1_ID }), want);
  assert.deepEqual(renderWorkerConfig(workerText, { d1Id: D1_ID, kvId: KV_ID }), want, "the deploy may still pass one");
});

test("renderWorkerConfig, production: a config that still names the key-value namespace gets its id, and throws without one", () => {
  const want = structuredClone(withKvJson);
  want.d1_databases[0].database_id = D1_ID;
  want.kv_namespaces[0].id = KV_ID;
  assert.deepEqual(renderWorkerConfig(withKv, { d1Id: D1_ID, kvId: KV_ID }), want);
  assert.throws(() => renderWorkerConfig(withKv, { d1Id: D1_ID }), /placeholder left: kv_namespaces\[0\]\.id/);
});

test("renderWorkerConfig, rehearsal: scratch names, no KV, cron or routes, workers.dev on, origins from the page", () => {
  const c = renderWorkerConfig(workerText, { rehearsal: { suffix: "123456", d1Id: REHEARSAL_D1_ID, pageOrigin: "https://mambo-rehearsal-page-123456.example.workers.dev" } });
  assert.equal(c.name, "mambo-rehearsal-backend-123456");
  assert.deepEqual(c.d1_databases, [{ ...workerJson.d1_databases[0], database_name: "mambo-rehearsal-123456", database_id: REHEARSAL_D1_ID }]);
  for (const key of ["kv_namespaces", "triggers", "routes"]) assert.equal(Object.hasOwn(c, key), false, key);
  assert.equal(c.workers_dev, true);
  assert.deepEqual(c.vars, {
    ...workerJson.vars,
    ALLOWED_ORIGIN: "https://mambo-rehearsal-page-123456.example.workers.dev",
    TURNSTILE_HOSTNAMES: "mambo-rehearsal-page-123456.example.workers.dev",
  });
  assert.deepEqual(c.ratelimits, workerJson.ratelimits.map((r, i) => ({ ...r, namespace_id: String(2001 + i) })));
  assert.deepEqual(c.ratelimits.map((r) => r.name), ["SENDER_LIMIT", "SIGHTING_LIMIT", "PARKING_LIMIT", "ADMIN_LIMIT"]);
  assert.equal(c.main, workerJson.main);
  assert.equal(c.compatibility_date, workerJson.compatibility_date);
});

test("renderWorkerConfig throws naming where a REPLACE-WITH- placeholder remains, never the ids", () => {
  assert.throws(() => renderWorkerConfig(withKv, { d1Id: D1_ID }), (e) => /placeholder left: kv_namespaces\[0\]\.id/.test(e.message) && !e.message.includes(D1_ID));
  assert.throws(() => renderWorkerConfig(workerText, { kvId: KV_ID, d1Id: "" }), (e) => /placeholder left: d1_databases\[0\]\.database_id/.test(e.message) && !e.message.includes(KV_ID));
  const extra = workerText.replace(`"LIVE_DAILY_CAP": "5000",`, `"LIVE_DAILY_CAP": "5000", "OTHER": "REPLACE-WITH-SOMETHING",`);
  assert.throws(() => renderWorkerConfig(extra, { d1Id: D1_ID, kvId: KV_ID }), /placeholder left: vars\.OTHER/);
  assert.throws(() => renderWorkerConfig(workerText, { rehearsal: { suffix: "1", pageOrigin: "https://p.example.dev" } }), /placeholder left: d1_databases\[0\]\.database_id/);
});

test("renderWorkerConfig refuses a rehearsal page origin that is not a bare https origin, and a suffix that is not a plain run id", () => {
  for (const pageOrigin of ["http://p.example.dev", "https://p.example.dev/", "https://p.example.dev/x", "p.example.dev"]) {
    assert.throws(() => renderWorkerConfig(workerText, { rehearsal: { suffix: "1", d1Id: REHEARSAL_D1_ID, pageOrigin } }), /page origin/, pageOrigin);
  }
  for (const suffix of ["", "A1", "1 2", "-1", "x/y"]) {
    assert.throws(() => renderWorkerConfig(workerText, { rehearsal: { suffix, d1Id: REHEARSAL_D1_ID, pageOrigin: "https://p.example.dev" } }), /suffix/, suffix);
  }
});

function workerRoot() {
  const root = mkdtempSync(join(tmpdir(), "mambo-wc-"));
  mkdirSync(join(root, "worker"));
  writeFileSync(join(root, "worker", "wrangler.jsonc"), workerText);
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}
const PROD_ENV = { CLOUDFLARE_D1_DATABASE_ID: D1_ID, CLOUDFLARE_KV_NAMESPACE_ID: KV_ID };
const noIds = (out) => {
  for (const id of [D1_ID, KV_ID, REHEARSAL_D1_ID]) assert.ok(!out.join("\n").includes(id), `an id was printed: ${out.join(" | ")}`);
};

test("worker-config CLI writes the production config to worker/wrangler.local.jsonc, printing no id", () => {
  const { root, done } = workerRoot();
  try {
    const { out, log } = capture();
    assert.equal(workerConfigMain([], { env: PROD_ENV, root, cwd: root, log, error: log }), 0);
    const written = JSON.parse(readFileSync(join(root, "worker", "wrangler.local.jsonc"), "utf8"));
    assert.equal(written.d1_databases[0].database_id, D1_ID);
    assert.equal(written.kv_namespaces, undefined, "the tracked config names none, so none is added");
    assert.equal(written.main, "src/index.mjs");
    assert.equal(written.d1_databases[0].migrations_dir, "migrations");
    assert.deepEqual(out, [`wrote ${join("worker", "wrangler.local.jsonc")} (production)`]);
    noIds(out);
  } finally {
    done();
  }
});

test("worker-config CLI refuses to overwrite --out without --force, and overwrites with it", () => {
  const { root, done } = workerRoot();
  try {
    const target = join(root, "worker", "wrangler.local.jsonc");
    writeFileSync(target, "keep me");
    const { out, log } = capture();
    assert.equal(workerConfigMain([], { env: PROD_ENV, root, cwd: root, log, error: log }), 1);
    assert.equal(readFileSync(target, "utf8"), "keep me");
    assert.match(out.join("\n"), /exists; pass --force to overwrite it/);
    assert.equal(workerConfigMain(["--force"], { env: PROD_ENV, root, cwd: root, log, error: log }), 0);
    assert.equal(JSON.parse(readFileSync(target, "utf8")).d1_databases[0].database_id, D1_ID);
    noIds(out);
  } finally {
    done();
  }
});

test("worker-config CLI, rehearsal: reads MAMBO_REHEARSAL_D1_ID, writes --out, and points main and migrations back at worker/", () => {
  const { root, done } = workerRoot();
  try {
    const { out, log } = capture();
    const argv = ["--rehearsal", "77", "--page-origin", "https://page.example.dev", "--out", "scratch/rehearsal.jsonc"];
    assert.equal(workerConfigMain(argv, { env: { MAMBO_REHEARSAL_D1_ID: REHEARSAL_D1_ID, ...PROD_ENV }, root, cwd: root, log, error: log }), 0);
    const written = JSON.parse(readFileSync(join(root, "scratch", "rehearsal.jsonc"), "utf8"));
    assert.equal(written.name, "mambo-rehearsal-backend-77");
    assert.equal(written.d1_databases[0].database_id, REHEARSAL_D1_ID);
    assert.equal(written.kv_namespaces, undefined);
    assert.equal(written.main, "../worker/src/index.mjs");
    assert.equal(written.d1_databases[0].migrations_dir, "../worker/migrations");
    assert.deepEqual(out, [`wrote ${join("scratch", "rehearsal.jsonc")} (rehearsal 77)`]);
    noIds(out);
  } finally {
    done();
  }
});

test("worker-config CLI exits 1 on missing ids or a half-given rehearsal, printing no id", () => {
  const { root, done } = workerRoot();
  try {
    const cases = [
      [[], {}, /placeholder left: d1_databases\[0\]\.database_id/],
      [["--rehearsal", "77"], PROD_ENV, /--rehearsal needs --page-origin/],
      [["--page-origin", "https://page.example.dev"], PROD_ENV, /--page-origin needs --rehearsal/],
      [["--rehearsal", "77", "--page-origin", "https://page.example.dev"], PROD_ENV, /placeholder left: d1_databases\[0\]\.database_id/],
    ];
    for (const [argv, env, message] of cases) {
      const { out, log } = capture();
      assert.equal(workerConfigMain(argv, { env, root, cwd: root, log, error: log }), 1, argv.join(" "));
      assert.match(out.join("\n"), message);
      noIds(out);
    }
    assert.equal(readdirSync(join(root, "worker")).join(), "wrangler.jsonc", "nothing written");
  } finally {
    done();
  }
});

// versions.mjs (contract C5). `wrangler deployments list --json` prints the API's `deployments` array as is,
// sorted oldest first (wrangler-dist/cli.js: src/versions/deployments/list.ts and fetchLatestDeployments$1).
const V = (n) => `${String(n).repeat(8)}-aaaa-4bbb-8ccc-${String(n).repeat(12)}`;
const deployment = (n, created_on, versions, trigger = "upload") => ({
  id: `dddddddd-0000-4000-8000-00000000000${n}`,
  source: "wrangler",
  strategy: "percentage",
  author_email: "ci",
  annotations: { "workers/triggered_by": trigger, "workers/message": `deploy ${n}` },
  versions: versions.map(([version_id, percentage]) => ({ version_id, percentage })),
  created_on,
});
const DEPLOYMENTS = [
  deployment(1, "2026-12-01T10:00:00.000000Z", [[V(1), 100]]),
  deployment(2, "2026-12-02T10:00:00.000000Z", [[V(2), 100]]),
  deployment(3, "2026-12-03T10:00:00.000000Z", [[V(2), 100]], "deployment"),
  deployment(4, "2026-12-04T10:00:00.000000Z", [[V(3), 100]]),
];

test("pickVersions: current is the version at 100 percent in the newest deployment, previous the last different one before it", () => {
  assert.deepEqual(pickVersions(DEPLOYMENTS), { current: V(3), previous: V(2) });
  assert.deepEqual(pickVersions([...DEPLOYMENTS].reverse()), { current: V(3), previous: V(2) }, "order comes from created_on");
  assert.deepEqual(pickVersions(DEPLOYMENTS.slice(0, 3)), { current: V(2), previous: V(1) }, "a redeploy of the same version is skipped");
  assert.deepEqual(pickVersions(DEPLOYMENTS.slice(0, 1)), { current: V(1), previous: null });
  const split = [...DEPLOYMENTS.slice(0, 2), deployment(5, "2026-12-05T10:00:00.000000Z", [[V(4), 50], [V(2), 50]]), deployment(6, "2026-12-06T10:00:00.000000Z", [[V(5), 100]])];
  assert.deepEqual(pickVersions(split), { current: V(5), previous: V(2) }, "a split deployment is not a version to roll back to");
});

test("pickVersions fails loudly on anything but the deployments list shape, or when nothing serves 100 percent now", () => {
  const bad = [
    [{ deployments: DEPLOYMENTS }, /expected an array of deployments/],
    [[], /no deployments/],
    [[{ ...DEPLOYMENTS[0], created_on: undefined }], /deployment 0 .*created_on/],
    [[{ ...DEPLOYMENTS[0], versions: {} }], /deployment 0 .*versions/],
    [[{ ...DEPLOYMENTS[0], versions: [{ version_id: V(1), percentage: "100" }] }], /deployment 0 .*percentage/],
    [[{ ...DEPLOYMENTS[0], versions: [{ id: V(1), percentage: 100 }] }], /deployment 0 .*version_id/],
    [[deployment(1, "2026-12-01T10:00:00Z", [["--yes", 100]])], /deployment 0 .*version_id/],
    [[deployment(1, "2026-12-01T10:00:00Z", [[V(1).toUpperCase(), 100]])], /deployment 0 .*version_id/],
    [[deployment(1, "2026-12-01T10:00:00Z", [[V(1), 60], [V(2), 40]])], /newest deployment serves no version at 100 percent/],
  ];
  for (const [json, message] of bad) assert.throws(() => pickVersions(json), message, JSON.stringify(json));
});

test("pickVersions orders created_on as dates, not strings", () => {
  // As strings the first sorts after the second ("10" > "08"); as dates it is five hours earlier.
  const early = deployment(1, "2026-12-01T10:00:00+05:00", [[V(1), 100]]);
  const late = deployment(2, "2026-12-01T08:00:00Z", [[V(2), 100]]);
  assert.ok(early.created_on > late.created_on);
  assert.deepEqual(pickVersions([early, late]), { current: V(2), previous: V(1) });
  assert.deepEqual(pickVersions([late, early]), { current: V(2), previous: V(1) });
});

test("pickVersions rejects a created_on that is not a date", () => {
  for (const created_on of ["yesterday", "", "2026-13-45T00:00:00Z"]) {
    assert.throws(() => pickVersions([{ ...DEPLOYMENTS[0], created_on }]), /deployment 0 .*created_on .* not a date/, created_on);
  }
});

function fakeWrangler(result = { status: 0, stdout: JSON.stringify(DEPLOYMENTS, null, 2) }) {
  const calls = [];
  return { calls, run: (args, opts) => (calls.push({ args, opts }), result) };
}

test("versions current and previous read deployments list --json with stdin closed and print one id", () => {
  for (const [command, want] of [["current", V(3)], ["previous", V(2)]]) {
    const w = fakeWrangler();
    const { out, log } = capture();
    assert.equal(versionsMain([command, "--name", "mardi-gras-mambo-backend"], { wrangler: w.run, log, error: log }), 0);
    assert.deepEqual(out, [want]);
    assert.deepEqual(w.calls, [{ args: ["deployments", "list", "--name", "mardi-gras-mambo-backend", "--json"], opts: { capture: true, stdin: "ignore" } }]);
  }
});

test("versions current and previous exit 1 with a message when wrangler fails, prints something else, or there is no previous", () => {
  const cases = [
    [["current"], { status: 1, stdout: "" }, /wrangler deployments list exited 1/],
    [["current"], { status: 0, stdout: "Not logged in" }, /deployments list did not print JSON/],
    [["current"], { status: 0, stdout: "{}" }, /expected an array of deployments/],
    [["previous"], { status: 0, stdout: JSON.stringify(DEPLOYMENTS.slice(0, 1)) }, /no earlier version to roll back to/],
  ];
  for (const [command, result, message] of cases) {
    const { out, log } = capture();
    assert.equal(versionsMain([...command, "--name", "mardi-gras-mambo"], { wrangler: fakeWrangler(result).run, log, error: log }), 1);
    assert.match(out.join("\n"), message);
  }
});

test("versions rollback runs wrangler rollback with the id, --name, --message and --yes, stdin closed, and passes its exit code", () => {
  for (const status of [0, 1]) {
    const w = fakeWrangler({ status, stdout: "" });
    const { log } = capture();
    const argv = ["rollback", "--name", "mardi-gras-mambo", "--to", V(2), "--message", "rollback: abc failed its smoke test"];
    assert.equal(versionsMain(argv, { wrangler: w.run, log, error: log }), status);
    assert.deepEqual(w.calls, [{ args: ["rollback", V(2), "--name", "mardi-gras-mambo", "--message=rollback: abc failed its smoke test", "--yes"], opts: { stdin: "ignore" } }]);
  }
});

test("versions never puts a bad version id, worker name or missing message on a command line", () => {
  const cases = [
    [["rollback", "--name", "w", "--to=--yes", "--message", "m"], /--to must be a version id/],
    [["rollback", "--name", "w", "--to=------------------------------------", "--message", "m"], /--to must be a version id/],
    [["rollback", "--name", "w", "--to", `${V(2)} --x`, "--message", "m"], /--to must be a version id/],
    [["rollback", "--name", "w", "--message", "m"], /--to must be a version id/],
    [["rollback", "--name", "w", "--to", V(2)], /--message is required/],
    [["rollback", "--name=-w", "--to", V(2), "--message", "m"], /--name must be a worker name/],
    [["current"], /--name must be a worker name/],
    [["current", "--name", "W x"], /--name must be a worker name/],
    [["undo", "--name", "w"], /usage: node scripts\/deploy\/versions\.mjs/],
  ];
  for (const [argv, message] of cases) {
    const w = fakeWrangler();
    const { out, log } = capture();
    assert.equal(versionsMain(argv, { wrangler: w.run, log, error: log }), 1, argv.join(" "));
    assert.match(out.join("\n"), message, argv.join(" "));
    assert.deepEqual(w.calls, [], argv.join(" "));
  }
});

// smoke.mjs (contract C6)
const PAGE = "https://page.example.test";
const API = "https://api.example.test";
const GOOD_HEADERS = {
  "content-security-policy": "default-src 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "geolocation=(self)",
  "strict-transport-security": "max-age=15552000; includeSubDomains",
};

test("checkBuild: the page's build.json commit must equal --commit; empty --commit skips it", () => {
  assert.equal(checkBuild({ commit: "abc" }, "abc"), null);
  assert.equal(checkBuild({ commit: "old" }, "abc"), "build.json commit is old, expected abc");
  assert.equal(checkBuild({}, "abc"), "build.json commit is none, expected abc");
  assert.equal(checkBuild(null, "abc"), "build.json commit is none, expected abc");
  assert.equal(checkBuild({ commit: "old" }, ""), null);
});

test("checkHeaders: CSP, nosniff, no-referrer and Permissions-Policy, naming each one missing or wrong", () => {
  assert.equal(checkHeaders(new Headers(GOOD_HEADERS)), null);
  assert.equal(
    checkHeaders(new Headers({ "x-content-type-options": "sniff", "referrer-policy": "origin" })),
    "missing Content-Security-Policy; X-Content-Type-Options is sniff, expected nosniff; Referrer-Policy is origin, expected no-referrer; missing Permissions-Policy",
  );
  assert.equal(checkHeaders(new Headers({ ...GOOD_HEADERS, "x-content-type-options": "NoSniff", "referrer-policy": " no-referrer " })), null);
});

test("checkHealth: { ok: true } and, unless --commit is empty, the same commit", () => {
  assert.equal(checkHealth({ ok: true, commit: "abc" }, "abc"), null);
  assert.equal(checkHealth({ ok: true, commit: null }, ""), null);
  assert.equal(checkHealth({ ok: false }, "abc"), "/health is not { ok: true }: {\"ok\":false}");
  assert.equal(checkHealth(null, ""), "/health is not { ok: true }: null");
  assert.equal(checkHealth({ ok: true, commit: "old" }, "abc"), "/health commit is old, expected abc");
});

test("checkRead: 200 with ok: true", () => {
  assert.equal(checkRead(200, { ok: true, count: 0 }), null);
  assert.equal(checkRead(403, { ok: false, error: "origin" }), "/sightings answered 403: {\"ok\":false,\"error\":\"origin\"}");
  assert.equal(checkRead(200, { ok: false }), "/sightings answered 200: {\"ok\":false}");
});

test("checkHttps and checkHsts are warnings: plain http must redirect to https on the same host, and HSTS must be set", () => {
  const redirect = (status, location) => ({ status, headers: new Headers(location ? { location } : {}) });
  const HOST = "page.example.test";
  const refused = (status) => `http:// answered ${status} without a redirect to https://${HOST}`;
  assert.equal(checkHttps(redirect(301, `${PAGE}/`), HOST), null);
  assert.equal(checkHttps(redirect(308, `${PAGE}/x?y=1`), HOST), null);
  assert.equal(checkHttps(redirect(200), HOST), refused(200));
  assert.equal(checkHttps(redirect(302, "http://page.example.test/"), HOST), refused(302), "http, not https");
  assert.equal(checkHttps(redirect(302, "https://elsewhere.test/"), HOST), refused(302), "another host");
  assert.equal(checkHttps(redirect(301, "https://page.example.test.evil.test/"), HOST), refused(301), "a longer host");
  assert.equal(checkHttps(redirect(301, "https://page.example.test:8443/"), HOST), refused(301), "another port");
  assert.equal(checkHttps(redirect(301, "/"), HOST), refused(301), "a relative Location");
  assert.equal(checkHttps(redirect(301, "https://"), HOST), refused(301), "an unparsable Location");
  assert.equal(checkHttps(redirect(404, `${PAGE}/`), HOST), refused(404), "not a redirect status");
  assert.equal(checkHsts(new Headers(GOOD_HEADERS)), null);
  assert.equal(checkHsts(new Headers({})), "no Strict-Transport-Security header");
});

// A fake fetch over a table of url -> responses (the last one repeats).
const jsonAnswer = (body, status = 200, headers = GOOD_HEADERS) => () => new Response(JSON.stringify(body), { status, headers });
function fakeSites(over = {}) {
  const routes = {
    [`${PAGE}/build.json`]: [jsonAnswer({ commit: "abc", version: "1" })],
    [`${PAGE}/`]: [() => new Response("<!doctype html>", { status: 200, headers: GOOD_HEADERS })],
    [`${API}/health`]: [jsonAnswer({ ok: true, commit: "abc" })],
    [`${API}/sightings?parade=krewe-one`]: [jsonAnswer({ ok: true, count: 0 })],
    "http://page.example.test/": [() => new Response(null, { status: 301, headers: { location: `${PAGE}/` } })],
    "http://api.example.test/health": [() => new Response(null, { status: 301, headers: { location: `${API}/health` } })],
    ...over,
  };
  const calls = [];
  const seen = {};
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    const list = routes[url];
    if (!list) throw new Error(`unexpected fetch ${url}`);
    seen[url] = (seen[url] ?? -1) + 1;
    return list[Math.min(seen[url], list.length - 1)]();
  };
  return { fetch, calls };
}
const smokeOpts = (sites, extra = {}) => {
  const sleeps = [];
  const opts = { page: PAGE, api: API, commit: "abc", parade: "krewe-one", tries: 12, wait: 10, fetch: sites.fetch, sleep: async (ms) => void sleeps.push(ms), log: () => {}, ...extra };
  return { sleeps, opts };
};

test("runSmoke passes when every check passes; the read sends the page's Origin and http is asked not to follow redirects", async () => {
  const sites = fakeSites();
  const { opts, sleeps } = smokeOpts(sites);
  assert.deepEqual(await runSmoke(opts), {
    ok: true,
    lines: [
      "ok   page /build.json commit",
      "ok   page / security headers",
      "ok   backend /health",
      "ok   backend /sightings read",
      "ok   page http:// redirects to https://",
      "ok   page Strict-Transport-Security",
      "ok   backend http:// redirects to https://",
      "ok   backend Strict-Transport-Security",
    ],
  });
  assert.deepEqual(sleeps, []);
  const read = sites.calls.find((c) => c.url.includes("/sightings"));
  assert.equal(new Headers(read.init.headers).get("origin"), PAGE);
  for (const c of sites.calls.filter((x) => x.url.startsWith("http:"))) assert.equal(c.init.redirect, "manual");
});

test("runSmoke retries the commit checks --tries times, --wait seconds apart, until they pass", async () => {
  const sites = fakeSites({
    [`${PAGE}/build.json`]: [jsonAnswer({ commit: "old" }), () => { throw new Error("connection reset"); }, jsonAnswer({ commit: "abc" })],
    [`${API}/health`]: [jsonAnswer({ ok: true, commit: "old" }), jsonAnswer({ ok: true, commit: "abc" })],
  });
  const { opts, sleeps } = smokeOpts(sites);
  const r = await runSmoke(opts);
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.deepEqual(sleeps, [10000, 10000, 10000]);
  assert.equal(sites.calls.filter((c) => c.url === `${PAGE}/build.json`).length, 3);
  assert.equal(sites.calls.filter((c) => c.url === `${API}/health`).length, 2);
});

test("runSmoke fails a commit check that never passes, after exactly --tries tries", async () => {
  const sites = fakeSites({ [`${PAGE}/build.json`]: [jsonAnswer({ commit: "old" })] });
  const { opts, sleeps } = smokeOpts(sites, { tries: 3, wait: 2 });
  const r = await runSmoke(opts);
  assert.equal(r.ok, false);
  assert.equal(r.lines[0], "FAIL page /build.json commit: build.json commit is old, expected abc (after 3 tries)");
  assert.deepEqual(sleeps, [2000, 2000]);
  assert.equal(sites.calls.filter((c) => c.url === `${PAGE}/build.json`).length, 3);
});

test("runSmoke with an empty --commit skips the build.json check and does not compare the health commit", async () => {
  const sites = fakeSites({ [`${API}/health`]: [jsonAnswer({ ok: true, commit: "anything" })] });
  const { opts } = smokeOpts(sites, { commit: "" });
  const r = await runSmoke(opts);
  assert.equal(r.ok, true);
  assert.equal(r.lines[0], "skip page /build.json commit: --commit is empty");
  assert.equal(r.lines[2], "ok   backend /health");
  assert.equal(sites.calls.some((c) => c.url.endsWith("/build.json")), false);
});

test("runSmoke fails on missing headers, a bad health answer and a refused read; headers and read are not retried", async () => {
  const sites = fakeSites({
    [`${PAGE}/`]: [() => new Response("x", { status: 200, headers: { "referrer-policy": "no-referrer" } })],
    [`${API}/health`]: [jsonAnswer({ ok: false }, 503)],
    [`${API}/sightings?parade=krewe-one`]: [() => { throw new Error("getaddrinfo ENOTFOUND"); }],
  });
  const { opts } = smokeOpts(sites, { tries: 2 });
  const r = await runSmoke(opts);
  assert.equal(r.ok, false);
  assert.deepEqual(r.lines.slice(1, 4), [
    "FAIL page / security headers: missing Content-Security-Policy; X-Content-Type-Options is none, expected nosniff; missing Permissions-Policy",
    "FAIL backend /health: /health is not { ok: true }: {\"ok\":false} (after 2 tries)",
    "FAIL backend /sightings read: request failed: getaddrinfo ENOTFOUND",
  ]);
  assert.equal(sites.calls.filter((c) => c.url === `${PAGE}/`).length, 1);
  assert.equal(sites.calls.filter((c) => c.url.includes("/sightings")).length, 1);
});

test("runSmoke: no https redirect and no HSTS are warnings only", async () => {
  const plain = { ...GOOD_HEADERS };
  delete plain["strict-transport-security"];
  const sites = fakeSites({
    [`${PAGE}/`]: [() => new Response("x", { status: 200, headers: plain })],
    "http://page.example.test/": [() => new Response("x", { status: 200 })],
    "http://api.example.test/health": [() => { throw new Error("refused"); }],
  });
  const { opts } = smokeOpts(sites);
  const r = await runSmoke(opts);
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines.slice(4), [
    "warn page http:// redirects to https://: http:// answered 200 without a redirect to https://page.example.test",
    "warn page Strict-Transport-Security: no Strict-Transport-Security header",
    "warn backend http:// redirects to https://: request failed: refused",
    "ok   backend Strict-Transport-Security",
  ]);
});

test("runSmoke warns when the http redirect leaves the host that was asked", async () => {
  const sites = fakeSites({
    "http://page.example.test/": [() => new Response(null, { status: 301, headers: { location: "https://other.example.test/" } })],
    "http://api.example.test/health": [() => new Response(null, { status: 301, headers: { location: `${PAGE}/health` } })],
  });
  const { opts } = smokeOpts(sites);
  const r = await runSmoke(opts);
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines.slice(4), [
    "warn page http:// redirects to https://: http:// answered 301 without a redirect to https://page.example.test",
    "ok   page Strict-Transport-Security",
    "warn backend http:// redirects to https://: http:// answered 301 without a redirect to https://api.example.test",
    "ok   backend Strict-Transport-Security",
  ]);
});

function smokeDir({ regions = { "ms-coast": ["zulu-krewe"], "al-mobile": ["krewe-one", "krewe-two"] } } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "mambo-smoke-"));
  for (const [region, ids] of Object.entries(regions)) {
    mkdirSync(join(cwd, "dist", "data", "r", region), { recursive: true });
    writeFileSync(join(cwd, "dist", "data", "r", region, "events.json"), JSON.stringify({ version: 1, region: { id: region }, events: ids.map((id) => ({ id })) }));
  }
  writeFileSync(join(cwd, "summary.md"), "earlier\n");
  return { cwd, done: () => rmSync(cwd, { recursive: true, force: true }) };
}

test("defaultParade is the first parade of the first region, by folder name, in dist/data/r", () => {
  const { cwd, done } = smokeDir();
  try {
    assert.equal(defaultParade(join(cwd, "dist")), "krewe-one");
    assert.throws(() => defaultParade(join(cwd, "nowhere")), /no parade found under .*; pass --parade/);
  } finally {
    done();
  }
});

test("firstSeries reads the data's own events.json too, for the rollback that has no dist/", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const id = firstSeries(join(root, "data", "regions"));
  const first = readdirSync(join(root, "data", "regions")).sort()[0];
  assert.equal(id, JSON.parse(readFileSync(join(root, "data", "regions", first, "events.json"), "utf8")).events[0].id);
  const yml = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const job = yml.slice(yml.indexOf("\n  rollback:\n"), yml.indexOf("\n  off:\n"));
  assert.ok(job.includes(`import { firstSeries } from "./scripts/deploy/smoke.mjs"; console.log(firstSeries("data/regions"))`));
  assert.doesNotMatch(job, /data\/[\w-]+\.json/);
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { firstSeries } from "./scripts/deploy/smoke.mjs"; console.log(firstSeries("data/regions"))`], { cwd: root, encoding: "utf8" });
  assert.equal(r.stdout.trim(), id);
});

test("smoke CLI writes ci-out/report-smoke.md, appends it to GITHUB_STEP_SUMMARY, and exits 0 or 1", async () => {
  const { cwd, done } = smokeDir();
  try {
    const argv = ["--page", PAGE, "--api", API, "--commit", "abc", "--tries", "2", "--wait", "1"];
    const summary = join(cwd, "summary.md");
    const run = (sites) => smokeMain(argv, { fetch: sites.fetch, sleep: async () => {}, env: { GITHUB_STEP_SUMMARY: summary }, cwd, log: () => {}, error: () => {} });
    assert.equal(await run(fakeSites()), 0);
    const report = readFileSync(join(cwd, "ci-out", "report-smoke.md"), "utf8");
    assert.match(report, /^## Smoke test: passed\n/);
    assert.match(report, /Page https:\/\/page\.example\.test, backend https:\/\/api\.example\.test, commit abc/);
    assert.match(report, /\nok   backend \/sightings read\n/);
    assert.equal(readFileSync(summary, "utf8"), `earlier\n${report}\n`);

    assert.equal(await run(fakeSites({ [`${API}/health`]: [jsonAnswer({ ok: false }, 503)] })), 1);
    assert.match(readFileSync(join(cwd, "ci-out", "report-smoke.md"), "utf8"), /^## Smoke test: FAILED\n[\s\S]*FAIL backend \/health/);
  } finally {
    done();
  }
});

test("smoke CLI: --commit may be empty, --parade overrides the default, and the report says commit checks were skipped", async () => {
  const { cwd, done } = smokeDir();
  try {
    const sites = fakeSites({ [`${API}/sightings?parade=other-one`]: [jsonAnswer({ ok: true, count: 0 })] });
    const argv = ["--page", PAGE, "--api", API, "--commit", "", "--parade", "other-one"];
    assert.equal(await smokeMain(argv, { fetch: sites.fetch, sleep: async () => {}, env: {}, cwd, log: () => {}, error: () => {} }), 0);
    assert.match(readFileSync(join(cwd, "ci-out", "report-smoke.md"), "utf8"), /commit none \(commit checks skipped\)/);
    assert.ok(sites.calls.some((c) => c.url === `${API}/sightings?parade=other-one`));
  } finally {
    done();
  }
});

test("smoke CLI refuses bad arguments before any request", async () => {
  const cases = [
    [["--page", PAGE, "--api", API], /--commit is required \(it may be empty\)/],
    [["--page", `${PAGE}/`, "--api", API, "--commit", "abc"], /--page must be an origin/],
    [["--page", PAGE, "--api", "api.example.test", "--commit", "abc"], /--api must be an origin/],
    [["--page", PAGE, "--api", API, "--commit", "abc", "--tries", "0"], /--tries must be a whole number of at least 1/],
    [["--page", PAGE, "--api", API, "--commit", "abc", "--wait=-1"], /--wait must be a whole number of seconds/],
  ];
  for (const [argv, message] of cases) {
    const sites = fakeSites();
    const { out, log } = capture();
    assert.equal(await smokeMain(argv, { fetch: sites.fetch, sleep: async () => {}, env: {}, cwd: tmpdir(), log, error: log }), 1, argv.join(" "));
    assert.match(out.join("\n"), message, argv.join(" "));
    assert.deepEqual(sites.calls, []);
  }
});
