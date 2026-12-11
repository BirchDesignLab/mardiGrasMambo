import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCheck, checkConfig, migrationNames } from "../scripts/deploy/migrations-check.mjs";
import { expectedSchema } from "../scripts/deploy/schema-diff.mjs";

const migrationsDir = fileURLToPath(new URL("../worker/migrations/", import.meta.url));
const files = readdirSync(migrationsDir);
const sql = (f) => readFileSync(join(migrationsDir, f), "utf8").replace(/--[^\n]*/g, "");

test("migrations are NNNN_<words>.sql, numbered from 0001 with no gap", () => {
  assert.ok(files.length >= 1);
  for (const f of files) assert.match(f, /^\d{4}_[a-z0-9]+(_[a-z0-9]+)*\.sql$/, f);
  assert.deepEqual(files.map((f) => Number(f.slice(0, 4))), files.map((_, i) => i + 1));
  assert.equal(files[0], "0001_init.sql");
});

test("every CREATE TABLE and CREATE INDEX says IF NOT EXISTS, so a migration applies over tables made by hand", () => {
  for (const f of files) {
    const creates = sql(f).match(/\bCREATE\s+(UNIQUE\s+)?(TABLE|INDEX)\b[^(]*/gi) ?? [];
    for (const c of creates) assert.match(c, /\b(TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s/i, `${f}: ${c.trim()}`);
  }
});

test("migrations only add: no DROP anywhere, so a rollback never has data to undo", () => {
  for (const f of files) assert.doesNotMatch(sql(f), /\bDROP\b/i, f);
});

test("the worker config points the DB binding at the migrations folder", () => {
  const text = readFileSync(new URL("../worker/wrangler.jsonc", import.meta.url), "utf8");
  const json = JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  const db = json.d1_databases.find((d) => d.binding === "DB");
  assert.equal(db.migrations_dir, "migrations");
  assert.equal(db.database_name, "mardi-gras-mambo");
  assert.match(db.database_id, /^REPLACE-WITH-/, "the id stays a placeholder");
});

test("migrationNames keeps numbered .sql files in order", () => {
  assert.deepEqual(migrationNames(["0002_b.sql", "README.md", "0001_a.sql", "x.sql"]), ["0001_a.sql", "0002_b.sql"]);
});

test("checkConfig is a local-only config: fake id, binding DB, the absolute migrations folder", () => {
  assert.deepEqual(checkConfig("/abs/migrations"), {
    name: "mambo-migrations-check",
    d1_databases: [{ binding: "DB", database_name: "check", database_id: "00000000-0000-0000-0000-000000000000", migrations_dir: "/abs/migrations" }],
  });
});

// A fake wrangler that behaves like local D1: one database per --persist-to folder.
function fakeD1({ names = migrationNames(files), schema = expectedSchema(names.map((f) => readFileSync(join(migrationsDir, f), "utf8"))), on = {} } = {}) {
  const dbs = new Map();
  const calls = [];
  const json = (results) => ({ status: 0, stdout: JSON.stringify([{ results, success: true }]) });
  const run = (args, opts) => {
    const persist = args[args.indexOf("--persist-to") + 1];
    const config = JSON.parse(readFileSync(args[args.indexOf("--config") + 1], "utf8"));
    calls.push({ args, opts, config });
    if (!dbs.has(persist)) dbs.set(persist, { applied: [], rows: 0 });
    const db = dbs.get(persist);
    const command = args.includes("--command") ? args[args.indexOf("--command") + 1] : "";
    const step = args[1] === "migrations" ? "apply" : args.includes("--file") ? "file" : command.startsWith("INSERT") ? "insert" : "query";
    const hook = on[step]?.(db, command, calls);
    if (hook) return hook;
    if (step === "apply") {
      const todo = names.filter((n) => !db.applied.includes(n));
      db.applied.push(...todo);
      return { status: 0, stdout: todo.length ? `applied ${todo.join(" ")}` : "No migrations to apply!" };
    }
    if (step === "insert") db.rows = 1;
    if (step !== "query") return { status: 0, stdout: "" };
    if (command.includes("d1_migrations")) return json(db.applied.map((name) => ({ name })));
    if (command.includes("count(*)")) return json([{ sightings: db.rows, parking: db.rows, admin_keys: db.rows, notes: db.rows }]);
    if (command.includes("sqlite_master")) {
      return json([
        ...Object.keys(schema.tables).map((name) => ({ type: "table", name, tbl_name: name })),
        ...Object.entries(schema.indexes).map(([name, { table }]) => ({ type: "index", name, tbl_name: table })),
        { type: "index", name: "sqlite_autoindex_notes_1", tbl_name: "notes" },
        { type: "table", name: "d1_migrations", tbl_name: "d1_migrations" },
      ]);
    }
    throw new Error(`unexpected command: ${command}`);
  };
  return { run, calls };
}

function scratch() {
  const base = mkdtempSync(join(tmpdir(), "mambo-mig-"));
  return { base, dir: join(base, "check"), done: () => rmSync(base, { recursive: true, force: true }) };
}

test("runCheck passes on the real migrations, one line per check, local only with stdin closed, and cleans up", () => {
  const { base, dir, done } = scratch();
  try {
    const d1 = fakeD1();
    const lines = [];
    assert.equal(runCheck({ persistTo: dir, migrationsDir, wrangler: d1.run, log: (l) => lines.push(l) }), 0);
    assert.deepEqual(lines, [
      "ok   adopt: the hand-made schema (0001_init.sql) applies",
      "ok   adopt: one row in each of sightings, parking, admin_keys, notes",
      "ok   adopt: migrations apply over the hand-made tables",
      "ok   adopt: d1_migrations lists every migration in order, 0001_init.sql first",
      "ok   adopt: the four rows are still there",
      "ok   adopt: a second apply applies nothing",
      "ok   fresh: migrations apply on an empty database",
      "ok   fresh: every table and index the migrations create exists",
    ]);
    for (const { args, opts, config } of d1.calls) {
      assert.equal(args[0], "d1");
      assert.ok(args.includes("--local") && !args.includes("--remote"), args.join(" "));
      assert.match(args[args.indexOf("--persist-to") + 1], /[\\/]check[\\/](adopt|fresh)$/);
      assert.deepEqual(config, checkConfig(migrationsDir));
      assert.equal(opts.stdin, "ignore");
      assert.equal(opts.capture, true);
    }
    assert.deepEqual(d1.calls[0].args.slice(0, 5), ["d1", "execute", "DB", "--file", join(migrationsDir, "0001_init.sql")]);
    assert.deepEqual(d1.calls.filter((c) => c.args[1] === "migrations").map((c) => c.args.slice(0, 4)), [
      ["d1", "migrations", "apply", "DB"], ["d1", "migrations", "apply", "DB"], ["d1", "migrations", "apply", "DB"],
    ]);
    assert.equal(existsSync(dir), false, "the folder is deleted at the end");
    assert.deepEqual(readdirSync(base), []);
  } finally {
    done();
  }
});

test("runCheck stops at the first failure, shows wrangler's output, exits 1 and still cleans up", () => {
  const { dir, done } = scratch();
  try {
    const d1 = fakeD1({ on: { apply: () => ({ status: 1, stdout: "table sightings already exists" }) } });
    const lines = [];
    assert.equal(runCheck({ persistTo: dir, migrationsDir, wrangler: d1.run, log: (l) => lines.push(l) }), 1);
    assert.deepEqual(lines.slice(0, 3), [
      "ok   adopt: the hand-made schema (0001_init.sql) applies",
      "ok   adopt: one row in each of sightings, parking, admin_keys, notes",
      "FAIL adopt: migrations apply over the hand-made tables: wrangler exited 1",
    ]);
    assert.match(lines.slice(3).join("\n"), /table sightings already exists/);
    assert.equal(d1.calls.at(-1).args[1], "migrations", "nothing runs after the failure");
    assert.equal(existsSync(dir), false);
  } finally {
    done();
  }
});

test("runCheck fails when the adopted rows are lost", () => {
  const { dir, done } = scratch();
  try {
    const d1 = fakeD1({ on: { apply: (db) => void (db.rows = 0) } });
    const lines = [];
    assert.equal(runCheck({ persistTo: dir, migrationsDir, wrangler: d1.run, log: (l) => lines.push(l) }), 1);
    assert.match(lines.at(-1), /^FAIL adopt: the four rows are still there: .*sightings 0/);
  } finally {
    done();
  }
});

test("runCheck fails when a second apply applies something again", () => {
  const { dir, done } = scratch();
  try {
    let applies = 0;
    const d1 = fakeD1({ on: { apply: (db) => (++applies === 2 ? (db.applied.push("0001_init.sql"), { status: 0, stdout: "" }) : undefined) } });
    const lines = [];
    assert.equal(runCheck({ persistTo: dir, migrationsDir, wrangler: d1.run, log: (l) => lines.push(l) }), 1);
    assert.match(lines.at(-1), /^FAIL adopt: a second apply applies nothing: /);
  } finally {
    done();
  }
});

test("runCheck fails naming a table or index the fresh database lacks", () => {
  const { dir, done } = scratch();
  try {
    const schema = expectedSchema([readFileSync(join(migrationsDir, "0001_init.sql"), "utf8")]);
    delete schema.indexes.notes_received;
    delete schema.tables.note_photos;
    const d1 = fakeD1({ schema });
    const lines = [];
    assert.equal(runCheck({ persistTo: dir, migrationsDir, wrangler: d1.run, log: (l) => lines.push(l) }), 1);
    assert.match(lines.at(-1), /^FAIL fresh: every table and index the migrations create exists: missing table note_photos, index notes_received$/);
  } finally {
    done();
  }
});

test("runCheck cleans up when wrangler cannot run at all", () => {
  const { dir, done } = scratch();
  try {
    const wrangler = () => { throw new Error("run: npm ci --prefix tools/deploy"); };
    assert.throws(() => runCheck({ persistTo: dir, migrationsDir, wrangler, log: () => {} }), /npm ci/);
    assert.equal(existsSync(dir), false);
  } finally {
    done();
  }
});

test("runCheck turns wrangler output that is not a JSON result list into a FAIL line with that output", () => {
  for (const stdout of ["🌀 Executing on local database DB\nnot json at all", JSON.stringify({ error: { text: "no such table" } })]) {
    const { dir, done } = scratch();
    try {
      const d1 = fakeD1({ on: { query: () => ({ status: 0, stdout }) } });
      const lines = [];
      assert.equal(runCheck({ persistTo: dir, migrationsDir, wrangler: d1.run, log: (l) => lines.push(l) }), 1);
      const fail = lines.findIndex((l) => l.startsWith("FAIL"));
      assert.match(lines[fail], /^FAIL adopt: d1_migrations lists every migration in order, 0001_init\.sql first: wrangler did not print a JSON result list$/);
      assert.equal(lines.slice(fail + 1).join("\n"), stdout.replace(/^/gm, "     "));
      assert.equal(existsSync(dir), false);
    } finally {
      done();
    }
  }
});
