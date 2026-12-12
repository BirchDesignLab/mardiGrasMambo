// Turns the "Add admin key" workflow's inputs into one insert for the keys table, checked with the
// same rules the backend uses for a key made on the screen. The inputs are the lines new-key.mjs
// wrote to add-key.txt; they come from the environment only, never from a command line.
// Usage: KEY_HASH=... KEY_ID=... KEY_NAME=... KEY_LABEL=... KEY_CAPABILITIES=... KEY_SCOPE=...
//          KEY_EXPIRES=... node scripts/admin/key-sql.mjs
// Writes ci-out/add-key.sql under the current folder; prints the key id, never the SQL.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LABELS, validCapabilities, validExpires, validName, validScope } from "../../lib/admin.mjs";

const HASH = /^[0-9a-f]{64}$/;
// The shape lib/admin.mjs newId makes, and the only one the v1 revoke route accepts.
const ID = /^[a-f0-9]{32}$/;

// A text value for SQL: single quotes doubled, so nothing inside can end the string.
export const sqlText = (v) => `'${String(v).replaceAll("'", "''")}'`;

const parseJson = (text) => {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
};

// `env` holds the seven KEY_ inputs. Answers { ok, id, sql } or { ok: false, errors } keyed by input.
export function keySql(env, now) {
  const get = (k) => (typeof env[k] === "string" ? env[k] : "");
  const errors = {};
  const hash = HASH.test(get("KEY_HASH")) ? get("KEY_HASH") : null;
  if (hash === null) errors.KEY_HASH = "64 lowercase hex characters.";
  const id = ID.test(get("KEY_ID")) ? get("KEY_ID") : null;
  if (id === null) errors.KEY_ID = "32 lowercase hex characters.";
  const name = validName(get("KEY_NAME"));
  if (name === null) errors.KEY_NAME = "A device name: letters, numbers, spaces, dots, dashes; up to 40.";
  const label = Object.hasOwn(LABELS, get("KEY_LABEL")) ? get("KEY_LABEL") : null;
  if (label === null) errors.KEY_LABEL = `One of: ${Object.keys(LABELS).join(", ")}.`;
  const capabilities = validCapabilities(get("KEY_CAPABILITIES").split(",").map((c) => c.trim()));
  if (capabilities === null) errors.KEY_CAPABILITIES = "A comma list of known capabilities.";
  const parsed = parseJson(get("KEY_SCOPE"));
  // The developer running this workflow has no maker key, so no maker scope limits it.
  const scope = parsed ? validScope(parsed.value, {}) : null;
  if (scope === null) errors.KEY_SCOPE = "JSON: null or {} for every parade, or regions, events and organisers lists.";
  const expires = validExpires(get("KEY_EXPIRES"), now);
  if (expires === null) errors.KEY_EXPIRES = "A date, YYYY-MM-DD, from today to 400 days ahead.";
  if (Object.keys(errors).length) return { ok: false, errors };

  const values = [sqlText(id), sqlText(hash), sqlText(name), sqlText(label), sqlText(JSON.stringify(capabilities)), sqlText(JSON.stringify(scope)), expires, now];
  const sql = `INSERT INTO keys (id, hash, name, label, capabilities, scope, expires, made) VALUES (${values.join(", ")});\n`;
  return { ok: true, id, sql };
}

function main() {
  const r = keySql(process.env, Date.now());
  if (!r.ok) {
    for (const [field, words] of Object.entries(r.errors)) console.error(`${field}: refused. ${words}`);
    console.error("Nothing was written.");
    process.exit(1);
  }
  const dir = join(process.cwd(), "ci-out");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "add-key.sql"), r.sql);
  console.log(`Key id: ${r.id}\n1 key to add`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
