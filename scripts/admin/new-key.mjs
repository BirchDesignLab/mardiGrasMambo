// Makes a device key for the admin screen on this machine, for the first key (later keys can be
// made on the screen by an owner). Prints the key once, and the one database command that stores
// only its hash. Nothing is sent anywhere by this script.
//
// Usage: node scripts/admin/new-key.mjs "<device name>" [owner|qa]
//   Then run the printed command from the repo root, signed in to the account
//   (node scripts/deploy/wrangler.mjs login). That wrapper runs the pinned Wrangler; install it first
//   with: npm ci --prefix tools/deploy
//   Paste the key at #/admin on that device. Keep it out of chats, notes and commits.
import { existsSync, readFileSync } from "node:fs";
import { keyHash, newId, newKey, validateRoleKey as validateNewKey } from "../../lib/admin.mjs";

const [name, role = "owner"] = process.argv.slice(2);
const v = validateNewKey({ name, role });
if (!v.ok) {
  console.error(`usage: node scripts/admin/new-key.mjs "<device name>" [owner|qa]\n${Object.values(v.errors).join("\n")}`);
  process.exit(1);
}
// The deploy copy (ids filled in, not tracked) when this machine has one, else the tracked file.
const local = new URL("../../worker/wrangler.local.jsonc", import.meta.url);
const configName = existsSync(local) ? "worker/wrangler.local.jsonc" : "worker/wrangler.jsonc";
const config = readFileSync(new URL(`../../${configName}`, import.meta.url), "utf8");
const database = /"database_name":\s*"([^"]+)"/.exec(config)?.[1] ?? "<database name>";
const key = newKey();
const quote = (s) => `'${String(s).replaceAll("'", "''")}'`;
const sql = `INSERT INTO admin_keys (id, hash, name, role, made) VALUES (${[newId(), await keyHash(key), v.value.name, v.value.role].map(quote).join(", ")}, ${Date.now()})`;
console.log(`Key for "${v.value.name}" (${v.value.role}), shown this once:\n\n  ${key}\n`);
console.log(`Store its hash:\n\n  node scripts/deploy/wrangler.mjs d1 execute ${database} --remote --config ${configName} --command "${sql}"\n`);
