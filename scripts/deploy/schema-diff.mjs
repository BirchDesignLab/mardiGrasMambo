// Compares the live database's tables, columns, UNIQUE constraints and indexes (UNIQUE, column order and direction) with what the migration files create.
// Usage: node scripts/deploy/schema-diff.mjs --live <file> [--migrations worker/migrations]
//   <file>: the output of `wrangler d1 execute DB --remote --json --command "SELECT type, name, tbl_name, sql FROM sqlite_master"`.
// Exit 1 on any difference. The migration files are read from their text (no SQLite needed: they are
// only CREATE ... IF NOT EXISTS and ALTER TABLE ... ADD statements).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const CONSTRAINT = /^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i;
const CLOSE = { "'": "'", '"': '"', "`": "`", "[": "]" };

const unquote = (name) => {
  const close = CLOSE[name[0]];
  if (!close || name.at(-1) !== close || name.length < 2) return name;
  const inner = name.slice(1, -1);
  return close === "]" ? inner : inner.replaceAll(close + close, close);
};
const NAME_TOKEN = /^("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|\S+)/;
const leadingName = (text) => unquote(NAME_TOKEN.exec(text.trim())[1]);
// What follows the name in a column definition or an index column, with quoted text blanked out
// (a DEFAULT 'unique' is not a constraint) and any COLLATE name dropped.
const afterName = (text) => text.trim().slice(NAME_TOKEN.exec(text.trim())[1].length)
  .replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]/g, "_")
  .replace(/\bCOLLATE\s+\S+/gi, " ");

// Splits SQL into statements on semicolons, dropping -- and /* */ comments; both only outside quotes.
function statementsOf(text) {
  const out = [];
  let quote = null, current = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      current += c;
    } else if (c === "-" && text[i + 1] === "-") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end - 1;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 1;
      current += " ";
    } else if (c === ";") {
      out.push(current);
      current = "";
    } else {
      if (CLOSE[c]) quote = CLOSE[c];
      current += c;
    }
  }
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

// Splits on commas outside parentheses and quotes.
function topLevelParts(body) {
  const parts = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (CLOSE[c]) quote = CLOSE[c];
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) { parts.push(body.slice(start, i)); start = i + 1; }
  }
  parts.push(body.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const NAME = String.raw`("(?:[^"]|"")+"|\x60(?:[^\x60]|\x60\x60)+\x60|\[[^\]]+\]|\w+)`;
const TABLE = new RegExp(String.raw`^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}\s*\(([\s\S]*)\)$`, "i");
const INDEX = new RegExp(String.raw`^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}\s+ON\s+${NAME}\s*\(([\s\S]*)\)$`, "i");
const UNIQUE_PART = new RegExp(String.raw`^(?:CONSTRAINT\s+${NAME}\s+)?UNIQUE\s*\(([\s\S]*)\)`, "i");
const ADD = new RegExp(String.raw`^ALTER\s+TABLE\s+${NAME}\s+ADD\s+(?:COLUMN\s+)?${NAME}`, "i");

export const migrationNames = (entries) => entries.filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();

// sqlTexts: the migration files' text, in order. Returns
//   { tables: { name: [columns] },
//     uniques: { table: [[columns], ...] },   only tables with UNIQUE columns or constraints; the lists sorted, without repeats
//     indexes: { name: { table, unique, columns, directions } } }   directions: "ASC" or "DESC", one per column
export function expectedSchema(sqlTexts) {
  const tables = {};
  const uniques = {};
  const indexes = {};
  for (const s of sqlTexts.flatMap(statementsOf)) {
    let m;
    if ((m = TABLE.exec(s))) {
      const name = unquote(m[1]);
      const parts = topLevelParts(m[2]);
      tables[name] = parts.filter((p) => !CONSTRAINT.test(p)).map(leadingName);
      const lists = parts.map((p) => {
        if (!CONSTRAINT.test(p)) return /\bUNIQUE\b/i.test(afterName(p)) ? [leadingName(p)] : null;
        const u = UNIQUE_PART.exec(p);
        return u ? topLevelParts(u[2]).map(leadingName) : null;
      }).filter(Boolean);
      const byKey = new Map(lists.map((l) => [l.join(", "), l]));
      if (byKey.size) uniques[name] = [...byKey.keys()].sort().map((k) => byKey.get(k));
    } else if ((m = INDEX.exec(s))) {
      const parts = topLevelParts(m[4]);
      indexes[unquote(m[2])] = {
        table: unquote(m[3]),
        unique: Boolean(m[1]),
        columns: parts.map(leadingName),
        directions: parts.map((p) => (/\bDESC\b/i.test(afterName(p)) ? "DESC" : "ASC")),
      };
    } else if ((m = ADD.exec(s)) && tables[unquote(m[1])]) {
      tables[unquote(m[1])].push(unquote(m[2]));
    } else if (/^(CREATE|ALTER|DROP)\b/i.test(s)) {
      throw new Error(`cannot read: ${s.split("\n")[0]}`);
    }
  }
  return { tables, uniques, indexes };
}

// Tables and indexes made by SQLite, by Cloudflare, or by wrangler's migration bookkeeping.
const IGNORED = /^(sqlite_|_cf_)|^d1_migrations$/i;

// json: what `d1 execute --json` printed for the one sqlite_master SELECT: [{ results: [rows], success: true, meta }]
// (shape read from wrangler-dist/cli.js, src/d1/execute.ts). Returns the expectedSchema shape.
export function liveSchema(json) {
  if (json && !Array.isArray(json) && json.error) throw new Error(`wrangler reported an error: ${json.error.text ?? json.error.message ?? JSON.stringify(json.error)}`);
  if (!Array.isArray(json) || json.length !== 1 || json[0]?.success !== true || !Array.isArray(json[0].results)) {
    throw new Error("not the output of one d1 execute --json SELECT: expected [{ results: [...], success: true }]");
  }
  const live = { tables: {}, uniques: {}, indexes: {} };
  for (const row of json[0].results) {
    const { type, name, tbl_name: table, sql } = row ?? {};
    if (typeof type !== "string" || typeof name !== "string" || typeof table !== "string") throw new Error(`a row lacks type, name or tbl_name: ${JSON.stringify(row)}`);
    if (IGNORED.test(name) || IGNORED.test(table)) continue;
    if (type !== "table" && type !== "index") throw new Error(`cannot read: ${type} ${name}`);
    if (typeof sql !== "string") throw new Error(`no sql for ${type} ${name}`);
    const one = expectedSchema([sql]);
    Object.assign(live.tables, one.tables);
    Object.assign(live.uniques, one.uniques);
    Object.assign(live.indexes, one.indexes);
  }
  return live;
}

const indexText = ({ table, unique, columns, directions }) => `${unique ? "UNIQUE " : ""}ON ${table} (${columns.map((c, i) => (directions[i] === "DESC" ? `${c} DESC` : c)).join(", ")})`;
const uniquesText = (lists = []) => lists.map((l) => `UNIQUE (${l.join(", ")})`).join(", ") || "none";

// want: from the migrations; live: from the database. "missing" is in the migrations only, "extra" in the database only.
export function diffSchemas(want, live) {
  const tables = [], columns = [], constraints = [], indexes = [];
  const only = (a, b) => Object.keys(a).filter((k) => !Object.hasOwn(b, k));
  tables.push(...only(want.tables, live.tables).map((t) => `missing table ${t}`), ...only(live.tables, want.tables).map((t) => `extra table ${t}`));
  for (const t of Object.keys(want.tables).filter((k) => Object.hasOwn(live.tables, k))) {
    const [a, b] = [want.tables[t], live.tables[t]];
    columns.push(...a.filter((c) => !b.includes(c)).map((c) => `missing column ${t}.${c}`), ...b.filter((c) => !a.includes(c)).map((c) => `extra column ${t}.${c}`));
    const [ua, ub] = [uniquesText(want.uniques[t]), uniquesText(live.uniques[t])];
    if (ua !== ub) constraints.push(`table ${t} unique constraints differ: migrations ${ua}, live ${ub}`);
  }
  indexes.push(...only(want.indexes, live.indexes).map((i) => `missing index ${i}`), ...only(live.indexes, want.indexes).map((i) => `extra index ${i}`));
  for (const i of Object.keys(want.indexes).filter((k) => Object.hasOwn(live.indexes, k))) {
    const [a, b] = [indexText(want.indexes[i]), indexText(live.indexes[i])];
    if (a !== b) indexes.push(`index ${i} differs: migrations ${a}, live ${b}`);
  }
  return [...tables, ...columns, ...constraints, ...indexes];
}

const USAGE = "usage: node scripts/deploy/schema-diff.mjs --live <file> [--migrations worker/migrations]";

// Returns the exit code.
export function main(argv, { log = console.log, error = console.error } = {}) {
  try {
    const { values } = parseArgs({ args: argv, options: { live: { type: "string" }, migrations: { type: "string", default: "worker/migrations" } } });
    if (!values.live) throw new Error(USAGE);
    let json;
    try {
      json = JSON.parse(readFileSync(values.live, "utf8"));
    } catch (e) {
      if (e instanceof SyntaxError) throw new Error(`--live ${values.live} is not JSON: ${e.message}`);
      throw e;
    }
    const live = liveSchema(json);
    const want = expectedSchema(migrationNames(readdirSync(values.migrations)).map((f) => readFileSync(join(values.migrations, f), "utf8")));
    const differences = diffSchemas(want, live);
    if (differences.length) {
      log("FAIL the live schema differs from the migrations:");
      for (const d of differences) log(`     ${d}`);
      return 1;
    }
    log(`ok   the live schema matches the migrations (${Object.keys(want.tables).length} tables, ${Object.keys(want.indexes).length} indexes)`);
    return 0;
  } catch (e) {
    error(e.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
