// Renders the backend's deploy config from worker/wrangler.jsonc with the real ids, which live only in
// secrets. Never prints an id.
// Usage: node scripts/deploy/worker-config.mjs [--out worker/wrangler.local.jsonc] [--force]
//          [--rehearsal <run id> --page-origin <https origin>]
// Production reads CLOUDFLARE_D1_DATABASE_ID, and CLOUDFLARE_KV_NAMESPACE_ID while the tracked config still names a
// key-value namespace; a rehearsal reads MAMBO_REHEARSAL_D1_ID.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const REHEARSAL_RATE_LIMIT_IDS = 2001;

function placeholders(value, path = "") {
  if (typeof value === "string") return value.includes("REPLACE-WITH-") ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => placeholders(v, `${path}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => placeholders(v, path ? `${path}.${k}` : k));
  return [];
}

// text: worker/wrangler.jsonc. Production: { d1Id, kvId } (kvId is used only if the config names a namespace). Rehearsal: { rehearsal: { suffix, d1Id, pageOrigin } }.
export function renderWorkerConfig(text, { d1Id, kvId, rehearsal } = {}) {
  const c = JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  const db = c.d1_databases[0];
  if (rehearsal) {
    const { suffix, pageOrigin } = rehearsal;
    if (!/^[a-z0-9]+$/.test(suffix ?? "")) throw new Error("the rehearsal suffix must be a run id (lowercase letters and digits)");
    let url;
    try { url = new URL(pageOrigin); } catch { /* checked below */ }
    if (url?.protocol !== "https:" || url.origin !== pageOrigin) throw new Error("the rehearsal page origin must be a bare https origin, like https://name.example.dev");
    c.name = `mambo-rehearsal-backend-${suffix}`;
    db.database_name = `mambo-rehearsal-${suffix}`;
    if (rehearsal.d1Id) db.database_id = rehearsal.d1Id;
    delete c.kv_namespaces;
    delete c.triggers;
    delete c.routes;
    c.workers_dev = true;
    c.vars.ALLOWED_ORIGIN = pageOrigin;
    c.vars.TURNSTILE_HOSTNAMES = url.hostname;
    c.ratelimits = c.ratelimits.map((r, i) => ({ ...r, namespace_id: String(REHEARSAL_RATE_LIMIT_IDS + i) }));
  } else {
    if (d1Id) db.database_id = d1Id;
    if (kvId && c.kv_namespaces?.[0]) c.kv_namespaces[0].id = kvId;
  }
  const left = placeholders(c);
  if (left.length) throw new Error(`placeholder left: ${left.join(", ")}`);
  return c;
}

// The config's own paths are relative to the file; keep them pointing at worker/ wherever --out is.
function rebase(c, fromDir, toDir) {
  if (resolve(fromDir) === resolve(toDir)) return c;
  const move = (p) => (isAbsolute(p) ? p : relative(toDir, resolve(fromDir, p)).split(sep).join("/"));
  c.main = move(c.main);
  for (const db of c.d1_databases ?? []) if (db.migrations_dir) db.migrations_dir = move(db.migrations_dir);
  return c;
}

// Returns the exit code.
export function main(argv, { env = process.env, root = REPO_ROOT, cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        out: { type: "string", default: join("worker", "wrangler.local.jsonc") },
        force: { type: "boolean", default: false },
        rehearsal: { type: "string" },
        "page-origin": { type: "string" },
      },
    });
    if (values.rehearsal !== undefined && values["page-origin"] === undefined) throw new Error("--rehearsal needs --page-origin");
    if (values["page-origin"] !== undefined && values.rehearsal === undefined) throw new Error("--page-origin needs --rehearsal");
    const workerDir = join(root, "worker");
    const text = readFileSync(join(workerDir, "wrangler.jsonc"), "utf8");
    const c = values.rehearsal !== undefined
      ? renderWorkerConfig(text, { rehearsal: { suffix: values.rehearsal, d1Id: env.MAMBO_REHEARSAL_D1_ID, pageOrigin: values["page-origin"] } })
      : renderWorkerConfig(text, { d1Id: env.CLOUDFLARE_D1_DATABASE_ID, kvId: env.CLOUDFLARE_KV_NAMESPACE_ID });
    const out = resolve(cwd, values.out);
    mkdirSync(dirname(out), { recursive: true });
    try {
      writeFileSync(out, JSON.stringify(rebase(c, workerDir, dirname(out)), null, 2) + "\n", { flag: values.force ? "w" : "wx" });
    } catch (e) {
      if (e.code === "EEXIST") throw new Error(`${values.out} exists; pass --force to overwrite it`);
      throw e;
    }
    log(`wrote ${relative(cwd, out)} (${values.rehearsal !== undefined ? `rehearsal ${values.rehearsal}` : "production"})`);
    return 0;
  } catch (e) {
    error(e.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
