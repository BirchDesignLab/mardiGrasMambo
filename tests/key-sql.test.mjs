import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PRESETS, keyHash, validExpires } from "../lib/admin.mjs";
import { keySql, sqlText } from "../scripts/admin/key-sql.mjs";
import { planKey } from "../scripts/admin/new-key.mjs";

const script = fileURLToPath(new URL("../scripts/admin/key-sql.mjs", import.meta.url));
const migrations = (f) => readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), "utf8");
const base = mkdtempSync(join(tmpdir(), "key-sql-"));
after(() => rmSync(base, { recursive: true, force: true }));

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2027, 0, 2, 15, 0, 0);
const dayAfter = (n, from = NOW) => new Date(from + n * DAY_MS).toISOString().slice(0, 10);
// The shape lib/admin.mjs newId makes and the v1 revoke route accepts.
const ID_OK = "0123456789abcdef".repeat(2);
const FIELDS = ["KEY_HASH", "KEY_ID", "KEY_NAME", "KEY_LABEL", "KEY_CAPABILITIES", "KEY_SCOPE", "KEY_EXPIRES"];

const good = (from = NOW) => ({
  KEY_HASH: "ab".repeat(32),
  KEY_ID: ID_OK,
  KEY_NAME: "Float 12 phone",
  KEY_LABEL: "organiser",
  KEY_CAPABILITIES: "live:status,live:hide,reports:read",
  KEY_SCOPE: '{"regions":["ms-coast"]}',
  KEY_EXPIRES: dayAfter(30, from),
});

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch {
  console.log(`skipped: node:sqlite does not load on Node ${process.versions.node}; the insert is not run here`);
}
const noSqlite = !DatabaseSync && "node:sqlite does not load here";

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(migrations("0001_init.sql"));
  db.exec(migrations("0002_live_v1.sql"));
  return db;
}
const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
const rowCounts = (db) => Object.fromEntries(tables(db).map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n]));

// Runs the script in a folder of its own, with only the given KEY_ inputs set.
function run(vars) {
  const cwd = mkdtempSync(join(base, "run-"));
  const env = { ...process.env };
  for (const f of FIELDS) delete env[f];
  const r = spawnSync(process.execPath, [script], { cwd, env: { ...env, ...vars }, encoding: "utf8" });
  return { ...r, out: join(cwd, "ci-out", "add-key.sql") };
}

test("a good set of inputs makes one insert into keys, with made set to now", () => {
  const r = keySql(good(), NOW);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.id, ID_OK);
  assert.match(r.sql, /^INSERT INTO keys \(id, hash, name, label, capabilities, scope, expires, made\) VALUES \(.*\);\n$/s);
  assert.equal(r.sql.split(";").length - 1, 1, "one ; and it ends the insert");
  assert.equal(r.sql.match(/\bkeys\b/g).length, 1);
  assert.doesNotMatch(r.sql, /\b(SELECT|UPDATE|DELETE|DROP|CREATE|ALTER|ATTACH|PRAGMA|REPLACE)\b/i);
  assert.ok(r.sql.includes(`, ${validExpires(good().KEY_EXPIRES, NOW)}, ${NOW});`));
});

test("the insert runs on the migrated schema and adds one key row, touching no other table", { skip: noSqlite }, () => {
  const db = freshDb();
  const before = rowCounts(db);
  db.exec(keySql(good(), NOW).sql);
  assert.deepEqual(rowCounts(db), { ...before, keys: before.keys + 1 });
  const row = db.prepare("SELECT * FROM keys WHERE id = ?").get(ID_OK);
  assert.deepEqual({ ...row }, {
    id: ID_OK,
    hash: "ab".repeat(32),
    name: "Float 12 phone",
    label: "organiser",
    capabilities: '["live:status","live:hide","reports:read"]',
    scope: '{"regions":["ms-coast"]}',
    expires: validExpires(good().KEY_EXPIRES, NOW),
    made: NOW,
    made_by: null,
    revoked: null,
  });
});

test("sqlText doubles every single quote and wraps the value in quotes", () => {
  assert.equal(sqlText("it's"), "'it''s'");
  assert.equal(sqlText("''"), "''''''");
  assert.equal(sqlText("'); DROP TABLE keys; --"), "'''); DROP TABLE keys; --'");
  assert.equal(sqlText("plain"), "'plain'");
});

test("every text value is single-quote escaped, and comes back as it went in", { skip: noSqlite }, () => {
  const db = new DatabaseSync(":memory:");
  for (const v of ["it's", "''", "'); DROP TABLE keys; --", "a\nb", "plain"]) {
    assert.equal(db.prepare(`SELECT ${sqlText(v)} AS v`).get().v, v);
  }
});

test("a name holding a quote is refused, so the escape is only a second guard", () => {
  const r = keySql({ ...good(), KEY_NAME: "Float's phone" }, NOW);
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors), ["KEY_NAME"]);
});

const BAD = [
  ["KEY_HASH", "ab".repeat(31) + "a", "63 characters"],
  ["KEY_HASH", "AB".repeat(32), "upper case"],
  ["KEY_HASH", "", "empty"],
  ["KEY_ID", "short", "under 8"],
  ["KEY_ID", "a".repeat(31), "31 characters"],
  ["KEY_ID", "a".repeat(33), "33 characters"],
  ["KEY_ID", "testkey01", "not 32 hex"],
  ["KEY_ID", ID_OK.slice(0, 31) + "g", "a letter that is not hex"],
  ["KEY_ID", ID_OK.toUpperCase(), "upper case"],
  ["KEY_NAME", "", "empty"],
  ["KEY_NAME", "x".repeat(41), "over 40"],
  ["KEY_LABEL", "mayor", "not a label"],
  ["KEY_CAPABILITIES", "notes:write,flags:set", "a capability not in the list"],
  ["KEY_CAPABILITIES", "", "none"],
  ["KEY_CAPABILITIES", "notes:write,", "an empty piece"],
  ["KEY_SCOPE", "{regions:[ms-coast]}", "not JSON"],
  ["KEY_SCOPE", '["ms-coast"]', "an array"],
  ["KEY_SCOPE", '{"everything":["x"]}', "an unknown list"],
  ["KEY_SCOPE", '{"regions":"ms-coast"}', "a list that is not a list"],
  ["KEY_SCOPE", JSON.stringify({ regions: Array.from({ length: 101 }, (_, i) => `r${i}`) }), "over 100 ids"],
  ["KEY_SCOPE", "", "empty"],
  ["KEY_EXPIRES", dayAfter(401), "401 days out"],
  ["KEY_EXPIRES", dayAfter(-1), "yesterday"],
  ["KEY_EXPIRES", "2027-02-30", "no such day"],
  ["KEY_EXPIRES", "null", "not a date"],
];

test("each bad field is refused by name, and only that field", () => {
  for (const [field, value, why] of BAD) {
    const r = keySql({ ...good(), [field]: value }, NOW);
    assert.equal(r.ok, false, `${field}: ${why}`);
    assert.deepEqual(Object.keys(r.errors), [field], `${field}: ${why}`);
    assert.equal(r.sql, undefined);
  }
});

test("a scope of null or {} is every parade, written as {}", () => {
  for (const scope of ["null", "{}", '{"regions":[]}']) {
    const r = keySql({ ...good(), KEY_SCOPE: scope }, NOW);
    assert.equal(r.ok, true, scope);
    assert.match(r.sql, /, '\{\}', /);
  }
});

test("the script writes ci-out/add-key.sql and prints the id and the count, never the SQL", () => {
  const r = run(good(Date.now()));
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(r.out, "utf8"), /^INSERT INTO keys /);
  assert.match(r.stdout, new RegExp(ID_OK));
  assert.match(r.stdout, /1 key to add/);
  assert.doesNotMatch(r.stdout + r.stderr, /INSERT|VALUES/);
});

test("the script exits 1 naming the field for each bad input, and writes nothing", () => {
  const now = Date.now();
  const once = { KEY_HASH: "ab".repeat(31), KEY_ID: "short", KEY_NAME: "", KEY_LABEL: "mayor", KEY_CAPABILITIES: "flags:set", KEY_SCOPE: "[]", KEY_EXPIRES: dayAfter(401, now) };
  for (const field of FIELDS) {
    const r = run({ ...good(now), [field]: once[field] });
    assert.equal(r.status, 1, field);
    assert.match(r.stderr, new RegExp(`\\b${field}\\b`), field);
    assert.equal(existsSync(r.out), false, field);
  }
  // An id the revoke route would not accept: 31 or 33 characters, or a letter that is not hex.
  for (const id of [ID_OK.slice(1), ID_OK + "a", ID_OK.slice(0, 31) + "z"]) {
    const r = run({ ...good(now), KEY_ID: id });
    assert.equal(r.status, 1, id);
    assert.match(r.stderr, /\bKEY_ID\b/, id);
    assert.equal(existsSync(r.out), false, id);
  }
  const none = run({});
  assert.equal(none.status, 1);
  for (const field of FIELDS) assert.match(none.stderr, new RegExp(`\\b${field}\\b`));
  assert.equal(existsSync(none.out), false);
});

// new-key.mjs writes add-key.txt; the workflow maps its inputs onto key-sql's env. Keep the three in step.
test("add-key.txt from new-key goes through the workflow's env into one insert with the same values", { skip: noSqlite }, async () => {
  const flow = readFileSync(new URL("../.github/workflows/add-admin-key.yml", import.meta.url), "utf8");
  const mapping = Object.fromEntries([...flow.matchAll(/^\s+(KEY_[A-Z]+): \$\{\{ inputs\.([a-z]+) \}\}\s*$/gm)].map((m) => [m[1], m[2]]));
  assert.deepEqual(Object.keys(mapping).sort(), [...FIELDS].sort());

  const expires = dayAfter(90);
  const plan = await planKey({ name: "Float 12 phone", preset: "status", label: "city", expires }, { now: NOW, origin: "https://parade.example.test" });
  assert.equal(plan.ok, true, JSON.stringify(plan.errors));
  const lines = Object.fromEntries(plan.files["add-key.txt"].trim().split("\n").map((l) => [l.slice(0, l.indexOf(": ")), l.slice(l.indexOf(": ") + 2)]));
  assert.deepEqual(Object.keys(lines).sort(), Object.values(mapping).sort());
  const env = Object.fromEntries(Object.entries(mapping).map(([k, input]) => [k, lines[input]]));

  const r = keySql(env, NOW);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.id, plan.id);
  const db = freshDb();
  db.exec(r.sql);
  const row = db.prepare("SELECT * FROM keys WHERE id = ?").get(plan.id);
  assert.deepEqual({ ...row }, {
    id: plan.id,
    hash: await keyHash(plan.files["key.txt"].trim()),
    name: "Float 12 phone",
    label: "city",
    capabilities: JSON.stringify(PRESETS.status),
    scope: "{}",
    expires: validExpires(expires, NOW),
    made: NOW,
    made_by: null,
    revoked: null,
  });
});
