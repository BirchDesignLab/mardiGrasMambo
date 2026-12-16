// Proves the numbered migrations on local D1 only (no login, no account):
//   adopt: the schema applied by hand first, with data, then `d1 migrations apply`, twice;
//   fresh: `d1 migrations apply` on an empty database.
// Usage: node scripts/deploy/migrations-check.mjs [--persist-to .wrangler/migrations-check]
import { mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { runWrangler } from "./wrangler.mjs";
import { expectedSchema, migrationNames } from "./schema-diff.mjs";
import { publish } from "../ci/publish.mjs";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const HAND_SCHEMA = "0001_init.sql";
const ROW_TABLES = ["sightings", "parking", "admin_keys", "notes"];
const INSERTS = [
  "INSERT INTO sightings (parade, kind, miles, at) VALUES ('check', 'end', 1, 1)",
  "INSERT INTO parking (lat, lon, state, at) VALUES (30.4, -88.9, 'full', 1)",
  "INSERT INTO admin_keys (id, hash, name, role, made) VALUES ('check', 'check', 'check', 'owner', 1)",
  "INSERT INTO notes (id, key_id, kind, at, received, text, fields) VALUES ('check', 'check', 'other', 1, 1, 'check', '{}')",
].join("; ");

export { migrationNames };

export function checkConfig(migrationsDir) {
  return {
    name: "mambo-migrations-check",
    d1_databases: [{ binding: "DB", database_name: "check", database_id: "00000000-0000-0000-0000-000000000000", migrations_dir: migrationsDir }],
  };
}

class Failed extends Error {}

// Returns 0 when every check passes, 1 at the first failure. Deletes what it made, either way.
export function runCheck({ persistTo, root = REPO_ROOT, migrationsDir = join(root, "worker", "migrations"), wrangler = runWrangler, log = console.log }) {
  const dir = resolve(root, persistTo);
  const config = join(dir, "wrangler.json");
  const cases = ["adopt", "fresh"].map((c) => join(dir, c));
  const clean = () => { for (const p of [...cases, config]) rmSync(p, { recursive: true, force: true }); };
  const names = migrationNames(readdirSync(migrationsDir));
  const schema = expectedSchema(names.map((f) => readFileSync(join(migrationsDir, f), "utf8")));

  const d1 = (c, sub, ...rest) =>
    wrangler(["d1", ...sub, "DB", ...rest, "--local", "--persist-to", join(dir, c), "--config", config], { capture: true, stdin: "ignore", root });
  const ran = (r) => {
    if (r.status !== 0) throw new Failed(`wrangler exited ${r.status}`, { cause: r.stdout });
    return r;
  };
  const query = (c, sql) => {
    const { stdout } = ran(d1(c, ["execute"], "--json", "--command", sql));
    let results;
    try { results = JSON.parse(stdout)[0].results; } catch { /* reported below, with the output */ }
    if (!Array.isArray(results)) throw new Failed("wrangler did not print a JSON result list", { cause: stdout });
    return results;
  };
  const applied = (c) => query(c, "SELECT name FROM d1_migrations ORDER BY id").map((r) => r.name);
  const check = (label, fn) => {
    try {
      const problem = fn();
      if (problem) throw new Failed(problem);
      log(`ok   ${label}`);
    } catch (e) {
      if (!(e instanceof Failed)) throw e;
      log(`FAIL ${label}: ${e.message}`);
      if (e.cause) log(String(e.cause).trimEnd().replace(/^/gm, "     "));
      throw e;
    }
  };

  clean();
  mkdirSync(dir, { recursive: true });
  writeFileSync(config, JSON.stringify(checkConfig(migrationsDir), null, 2));
  try {
    check(`adopt: the hand-made schema (${HAND_SCHEMA}) applies`, () => void ran(d1("adopt", ["execute"], "--file", join(migrationsDir, HAND_SCHEMA))));
    check(`adopt: one row in each of ${ROW_TABLES.join(", ")}`, () => void ran(d1("adopt", ["execute"], "--command", INSERTS)));
    check("adopt: migrations apply over the hand-made tables", () => void ran(d1("adopt", ["migrations", "apply"])));
    let recorded;
    check(`adopt: d1_migrations lists every migration in order, ${HAND_SCHEMA} first`, () => {
      recorded = applied("adopt");
      if (recorded.join() !== names.join()) return `recorded ${recorded.join(", ") || "nothing"}; files ${names.join(", ")}`;
    });
    check("adopt: the four rows are still there", () => {
      const counts = query("adopt", `SELECT ${ROW_TABLES.map((t) => `(SELECT count(*) FROM ${t}) AS ${t}`).join(", ")}`)[0];
      if (ROW_TABLES.some((t) => counts[t] !== 1)) return ROW_TABLES.map((t) => `${t} ${counts[t]}`).join(", ");
    });
    check("adopt: a second apply applies nothing", () => {
      ran(d1("adopt", ["migrations", "apply"]));
      const again = applied("adopt");
      if (again.join() !== recorded.join()) return `d1_migrations went from ${recorded.join(", ")} to ${again.join(", ")}`;
    });
    check("fresh: migrations apply on an empty database", () => void ran(d1("fresh", ["migrations", "apply"])));
    check("fresh: every table and index the migrations create exists", () => {
      const live = query("fresh", "SELECT type, name, tbl_name FROM sqlite_master");
      const has = (type, name, table) => live.some((r) => r.type === type && r.name === name && r.tbl_name === table);
      const missing = [
        ...Object.keys(schema.tables).filter((t) => !has("table", t, t)).map((t) => `table ${t}`),
        ...Object.entries(schema.indexes).filter(([i, { table }]) => !has("index", i, table)).map(([i]) => `index ${i}`),
      ];
      if (missing.length) return `missing ${missing.join(", ")}`;
    });
    return 0;
  } catch (e) {
    if (e instanceof Failed) return 1;
    throw e;
  } finally {
    clean();
    try { rmdirSync(dir); } catch { /* not empty: leave what someone else put there */ }
  }
}

// The CI report: one headline, then each check as runCheck logged it.
export function migrationsReport(code, lines) {
  const checks = lines.filter((l) => /^(ok|FAIL) /.test(l));
  return [
    "## Database migrations",
    "",
    code === 0
      ? `Every migration applied in order, over the hand-made schema and on an empty database: ${checks.length} checks passed.`
      : `**A migration check failed**: ${checks.find((l) => l.startsWith("FAIL")) ?? "see the log"}`,
    "",
    "```",
    ...lines,
    "```",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { "persist-to": { type: "string", default: ".wrangler/migrations-check" } } });
    process.env.WRANGLER_HIDE_BANNER ??= "true";
    const lines = [];
    const code = runCheck({ persistTo: values["persist-to"], log: (line) => { console.log(line); lines.push(line); } });
    publish("migrations", migrationsReport(code, lines));
    process.exit(code);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
