// Deploy: the rehearsal. Before production is touched, proves on scratch names that the deploy token
// works, that migrations adopt a database made by hand and run with no prompt, that rollback restores
// both Workers, that preview aliases answer with the no-index header, that Time Travel restores a
// database, and (read only) that the production schema equals the first migration. Cleans up after
// itself, also after a failure.
//   node scripts/deploy/rehearse.mjs [--keep]     (names from GITHUB_RUN_ID; --keep leaves them)
//   node scripts/deploy/rehearse.mjs --cleanup-only   (deletes the scratch names, whatever was made)
// Writes ci-out/report-rehearsal.md and appends it to GITHUB_STEP_SUMMARY; exit 1 on any failure.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findPreviewUrl } from "../ci/preview-comment.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const PRODUCTION_CONFIG = "worker/wrangler.local.jsonc";
export const REHEARSAL_CONFIG = "worker/wrangler.rehearsal.jsonc";
export const LIVE_SCHEMA = "ci-out/live-schema.json";
export const REPORT = "ci-out/report-rehearsal.md";
export const CLEANUP_REPORT = "ci-out/report-rehearsal-cleanup.md";
const PAGE_CONFIG = "wrangler.preview.jsonc";
const COMMAND_TIMEOUT_MS = 5 * 60_000;
const CLEANUP_TIMEOUT_MS = 2 * 60_000;
// A delete of a name already gone. The wording is not verified against a real account; see the run log.
const GONE = /not found|does not exist|could(?:n't| not) find/i;
const ALIAS_TRIES = 6;
const ALIAS_WAIT_MS = 10_000;
const DRILL_WAIT_MS = 10_000;
const COUNT_TRIES = 8; // the restore returns before it applies: poll about 30 s
const COUNT_WAIT_MS = 4_000;

export function names(suffix) {
  return { page: `mambo-rehearsal-page-${suffix}`, backend: `mambo-rehearsal-backend-${suffix}`, db: `mambo-rehearsal-${suffix}` };
}

// The first JSON value in a command's output, or null.
export function parseJsonOutput(stdout) {
  const text = String(stdout ?? "").trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.search(/[[{]/);
    if (start < 0) return null;
    const end = text.lastIndexOf(text[start] === "[" ? "]" : "}");
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

// `deploy` prints the workers.dev address indented under "Deployed <name> triggers".
export function findWorkersDevUrl(stdout, name) {
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const m = /^\s+(https:\/\/\S+)\s*$/.exec(line);
    if (!m) continue;
    try {
      const url = new URL(m[1]);
      if (url.hostname.startsWith(`${name}.`) && url.hostname.endsWith(".workers.dev")) return url.origin;
    } catch {}
  }
  return null;
}

// The report is public (the job summary): resource ids and bookmarks become <id>.
export function maskIds(text) {
  return String(text)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi, "<id>");
}

// The rows of the first statement in `d1 execute --json` output: an array of { results, success, meta }
// (wrangler 4.173.1, the d1 execute handler printing executeRemotely's query result).
function firstRows(stdout) {
  const j = parseJsonOutput(stdout);
  const rows = (Array.isArray(j) ? j[0] : j)?.results;
  if (!Array.isArray(rows)) throw new Error("no results in the d1 execute output");
  return rows;
}

function expectCount(stdout, want, what) {
  const n = Number(firstRows(stdout)[0]?.n);
  if (n !== want) throw new Error(`${what}: found ${n}, expected ${want}`);
}

const NOTE = "'rehearsal', 'rehearsal', 0, 0, 'rehearsal', '{}'";
const insertNotes = (ids) => `INSERT INTO notes (id, key_id, kind, at, received, text, fields) VALUES ${ids.map((id) => `('${id}', ${NOTE})`).join(", ")}`;
const MARKS = ["rehearsal-mark-1", "rehearsal-mark-2", "rehearsal-mark-3"];

function checkSuffix(suffix) {
  if (!/^[0-9a-z]+$/.test(String(suffix ?? ""))) throw new Error(`the suffix must be lowercase letters and digits, not "${suffix}"`);
}

// The cleanup step. byName: delete every scratch name, whether or not this process made it.
function cleanupStep(suffix, byName) {
  const n = names(suffix);
  const only = (what) => (byName ? {} : { when: what });
  return {
    id: "cleanup",
    what: `9. Cleanup: ${n.backend}, ${n.page}, ${n.db} and ${REHEARSAL_CONFIG} deleted`,
    cleanup: true,
    commands: [
      { kind: "wrangler", args: ["delete", "--name", n.backend, "--config", PAGE_CONFIG], goneOk: true, ...only("backend") },
      { kind: "wrangler", args: ["delete", "--name", n.page, "--config", PAGE_CONFIG], goneOk: true, ...only("page") },
      { kind: "wrangler", args: ["d1", "delete", n.db, "-y", "--config", PAGE_CONFIG], goneOk: true, ...only("db") },
      { kind: "remove", path: REHEARSAL_CONFIG, ...only("config") },
    ],
  };
}

// For the workflow's last step, after a cancel, a timeout or a crash killed the rehearsal.
export function cleanupOnlyPlan(suffix) {
  checkSuffix(suffix);
  return [cleanupStep(suffix, true)];
}

// Commands: { kind: wrangler|node|fetch|sleep|mark|remove, args (or (ctx) => args), env, makes, when,
// goneOk, record: label, save: path, check(stdout, ctx) }. Nothing runs here: plan is pure.
export function plan(suffix) {
  checkSuffix(suffix);
  const n = names(suffix);
  const first = `first-${suffix}`;
  const second = `second-${suffix}`;
  const w = (args, more = {}) => ({ kind: "wrangler", args, ...more });
  const node = (args, more = {}) => ({ kind: "node", args, ...more });
  const sql = (command, more = {}) => w(["d1", "execute", "DB", "--remote", ...(more.json ? ["--json"] : []), "--config", REHEARSAL_CONFIG, "--command", command], more);
  const smoke = (commit) => node((ctx) => ["scripts/deploy/smoke.mjs", "--page", ctx.page, "--api", ctx.backend, "--commit", commit]);
  const pageDeploy = () => w(["deploy", "--config", PAGE_CONFIG, "--name", n.page], { makes: "page" });
  const backendDeploy = (commit) => w(["deploy", "--config", REHEARSAL_CONFIG, "--var", `COMMIT:${commit}`], { makes: "backend" });
  const build = (commit, more = []) => node(["scripts/build-site.mjs", ...more], { env: { MAMBO_COMMIT: commit } });
  const rollback = (which) =>
    node((ctx) => ["scripts/deploy/versions.mjs", "rollback", "--name", n[which], "--to", ctx.versions[which], "--message", "rehearsal rollback"]);
  const current = (which) =>
    node(["scripts/deploy/versions.mjs", "current", "--name", n[which]], {
      check(out, ctx) {
        const id = out.trim();
        if (!id) throw new Error(`no current version of ${n[which]}`);
        ctx.versions[which] = id;
      },
    });

  return [
    {
      id: "schema",
      what: "1. Production schema equals 0001_init.sql (read only)",
      commands: [
        node(["scripts/deploy/worker-config.mjs", "--out", PRODUCTION_CONFIG, "--force"]),
        w(["d1", "execute", "DB", "--remote", "--json", "--config", PRODUCTION_CONFIG, "--command", "SELECT type, name, tbl_name, sql FROM sqlite_master"], {
          save: LIVE_SCHEMA,
          record: "Production sqlite_master (d1 execute --json)",
        }),
        node(["scripts/deploy/schema-diff.mjs", "--live", LIVE_SCHEMA, "--migrations", "worker/migrations"]),
      ],
    },
    {
      id: "database",
      what: `2. Scratch database ${n.db} made and its id read`,
      commands: [
        w(["d1", "create", n.db, "--config", PAGE_CONFIG], { makes: "db" }),
        w(["d1", "info", n.db, "--json", "--config", PAGE_CONFIG], {
          record: "d1 info --json",
          check(out, ctx) {
            const id = parseJsonOutput(out)?.uuid;
            if (typeof id !== "string" || !/^[0-9a-f-]{32,36}$/i.test(id)) throw new Error("no uuid in the d1 info output");
            ctx.d1Id = id;
          },
        }),
      ],
    },
    {
      id: "page",
      what: `3. Scratch page Worker ${n.page} deployed, its workers.dev address read`,
      commands: [
        build(first),
        {
          ...pageDeploy(),
          check(out, ctx) {
            ctx.page = findWorkersDevUrl(out, n.page);
            if (!ctx.page) throw new Error("no workers.dev address in the deploy output");
          },
        },
      ],
    },
    {
      id: "migrations",
      what: "4. Migrations adopt a database made by hand, with no prompt; a second apply does nothing",
      commands: [
        node((ctx) => ["scripts/deploy/worker-config.mjs", "--rehearsal", suffix, "--page-origin", ctx.page, "--out", REHEARSAL_CONFIG, "--force"], {
          env: (ctx) => ({ MAMBO_REHEARSAL_D1_ID: ctx.d1Id }),
          makes: "config",
        }),
        w(["d1", "execute", "DB", "--remote", "--yes", "--config", REHEARSAL_CONFIG, "--file", "worker/migrations/0001_init.sql"]),
        sql(insertNotes(["rehearsal-adopt"])),
        w(["d1", "migrations", "apply", "DB", "--remote", "--config", REHEARSAL_CONFIG, "--force"]),
        sql("SELECT name FROM d1_migrations", {
          json: true,
          record: "d1_migrations after the first apply (d1 execute --json)",
          check(out) {
            if (!firstRows(out).some((r) => r.name === "0001_init.sql")) throw new Error("d1_migrations does not hold 0001_init.sql");
          },
        }),
        sql("SELECT COUNT(*) AS n FROM notes WHERE id = 'rehearsal-adopt'", {
          json: true,
          record: "The hand-made row after the apply (d1 execute --json)",
          check: (out) => expectCount(out, 1, "the row inserted before the migration"),
        }),
        w(["d1", "migrations", "apply", "DB", "--remote", "--config", REHEARSAL_CONFIG, "--force"], {
          check(out) {
            if (!/No migrations to apply/.test(out)) throw new Error("the second apply did not say No migrations to apply");
          },
        }),
      ],
    },
    {
      id: "backend",
      what: `5. Scratch backend ${n.backend} deployed; the smoke test passes`,
      commands: [
        {
          ...backendDeploy(first),
          check(out, ctx) {
            ctx.backend = findWorkersDevUrl(out, n.backend);
            if (!ctx.backend) throw new Error("no workers.dev address in the deploy output");
          },
        },
        smoke(first),
      ],
    },
    {
      id: "rollback",
      what: "6. Rollback puts both Workers back on the first version, once the second is seen serving",
      commands: [
        current("page"),
        current("backend"),
        build(second),
        pageDeploy(),
        backendDeploy(second),
        smoke(second),
        rollback("page"),
        rollback("backend"),
        smoke(first),
      ],
    },
    {
      id: "alias",
      what: "7. A preview build on alias pr-0 answers /build.json 200 with preview set, and / carries X-Robots-Tag: noindex",
      commands: [
        // build-site takes only a positive pull request number; it shows in the preview note only.
        build(`preview-${suffix}`, ["--preview", "1"]),
        w(["versions", "upload", "--config", PAGE_CONFIG, "--name", n.page, "--preview-alias", "pr-0"], {
          check(out, ctx) {
            ctx.alias = findPreviewUrl(out);
            if (!ctx.alias) throw new Error("no Version Preview Alias URL in the upload output (previews may be off on the workers.dev subdomain)");
          },
        }),
        {
          kind: "fetch",
          url: (ctx) => `${ctx.alias}/build.json`,
          tries: ALIAS_TRIES,
          waitMs: ALIAS_WAIT_MS,
          async check(res) {
            if (!(await res.json())?.preview) throw new Error("build.json has no preview");
          },
        },
        {
          kind: "fetch",
          url: (ctx) => `${ctx.alias}/`,
          tries: ALIAS_TRIES,
          waitMs: ALIAS_WAIT_MS,
          check(res) {
            // workers.dev applying _headers is what this proves.
            if (!/\bnoindex\b/i.test(res.headers.get("x-robots-tag") ?? "")) throw new Error("/ has no X-Robots-Tag: noindex");
          },
        },
      ],
    },
    {
      id: "restore",
      what: "8. Time Travel restores three deleted rows",
      commands: [
        sql(insertNotes(MARKS), { record: "Restore drill: insert three rows" }),
        { kind: "sleep", ms: DRILL_WAIT_MS },
        { kind: "mark", key: "T", record: "Restore drill: the time to restore to" },
        { kind: "sleep", ms: DRILL_WAIT_MS },
        sql("DELETE FROM notes WHERE id LIKE 'rehearsal-mark-%'", { record: "Restore drill: delete them" }),
        w((ctx) => ["d1", "time-travel", "info", "DB", `--timestamp=${ctx.T}`, "--json", "--config", REHEARSAL_CONFIG], {
          record: "Restore drill: d1 time-travel info --json (the bookmark T maps to)",
        }),
        w((ctx) => ["d1", "time-travel", "restore", "DB", `--timestamp=${ctx.T}`, "--json", "--config", REHEARSAL_CONFIG], {
          record: "Restore drill: d1 time-travel restore --json",
        }),
        sql("SELECT COUNT(*) AS n FROM notes WHERE id LIKE 'rehearsal-mark-%'", {
          json: true,
          tries: COUNT_TRIES,
          waitMs: COUNT_WAIT_MS,
          record: "Restore drill: count them (d1 execute --json)",
          check: (out) => expectCount(out, 3, "rows back after the restore"),
        }),
      ],
    },
    cleanupStep(suffix, false),
  ];
}

const resolve = (v, ctx) => (typeof v === "function" ? v(ctx) : v);
const tail = (text, lines = 15) => String(text ?? "").trimEnd().split(/\r?\n/).slice(-lines).join("\n");
const shown = (call) => (call.kind === "wrangler" ? `node scripts/deploy/wrangler.mjs ${call.args.join(" ")}` : `node ${call.args.join(" ")}`);

// Runs one command; returns null or what went wrong. Every call lands in calls, in order.
async function runCommand(cmd, ctx, deps, calls, raw, step) {
  if (cmd.makes) ctx.made.add(cmd.makes);
  const call = { step: step.id, kind: cmd.kind };
  calls.push(call);
  if (cmd.kind === "sleep") {
    call.ms = cmd.ms;
    await deps.sleep(cmd.ms);
    return null;
  }
  if (cmd.kind === "mark") {
    ctx[cmd.key] = new Date(deps.now()).toISOString();
    call.value = ctx[cmd.key];
    if (cmd.record) raw.push({ label: cmd.record, command: `${cmd.key} = now (UTC)`, output: ctx[cmd.key] });
    return null;
  }
  if (cmd.kind === "remove") {
    call.path = cmd.path;
    deps.removeFile(cmd.path);
    return null;
  }
  if (cmd.kind === "fetch") {
    call.url = resolve(cmd.url, ctx);
    let problem;
    for (let i = 1; i <= cmd.tries; i++) {
      try {
        const res = await deps.fetch(call.url);
        problem = res.status === 200 ? null : `answered ${res.status}`;
        if (!problem) await cmd.check?.(res);
      } catch (err) {
        problem = err.message;
      }
      if (!problem) return null;
      if (i < cmd.tries) await deps.sleep(cmd.waitMs);
    }
    return `GET ${call.url}: ${problem} after ${cmd.tries} tries`;
  }
  call.args = resolve(cmd.args, ctx);
  const env = resolve(cmd.env, ctx);
  if (env) call.env = env;
  let res;
  let problem = null;
  for (let i = 1; i <= (cmd.tries ?? 1); i++) {
    res = await deps[cmd.kind](call.args, env ? { env } : {});
    call.code = res.code;
    call.stdout = res.stdout;
    problem = null;
    if (res.code !== 0 && cmd.goneOk && GONE.test(`${res.stderr}\n${res.stdout}`)) break;
    if (res.code !== 0) problem = `${shown(call)} exited ${res.code}\n${tail(res.stderr)}\n${tail(res.stdout)}`.trimEnd();
    else {
      try {
        cmd.check?.(res.stdout, ctx);
      } catch (err) {
        problem = `${shown(call)}: ${err.message}`;
      }
    }
    if (!problem) break;
    if (i < (cmd.tries ?? 1)) await deps.sleep(cmd.waitMs);
  }
  if (cmd.record) raw.push({ label: cmd.record, command: shown(call), output: res.stdout });
  if (cmd.save && res.code === 0) deps.writeFile(cmd.save, res.stdout);
  return problem;
}

export function renderReport(results, raw, keep) {
  const lines = ["## Rehearsal", "", "| Step | Result |", "|---|---|"];
  for (const r of results) lines.push(`| ${r.what} | ${r.status} |`);
  const failed = results.filter((r) => r.detail);
  if (failed.length) {
    lines.push("", "### What went wrong");
    for (const r of failed) lines.push("", `${r.what}:`, "", "```", r.detail, "```");
  }
  if (keep) lines.push("", "Run with --keep: the scratch Workers and database are left for a look; delete them by hand.");
  if (raw.length) {
    lines.push("", "### Raw outputs (shapes not verified before this run)");
    for (const r of raw) lines.push("", `#### ${r.label}`, "", `\`${r.command}\``, "", "```", String(r.output ?? "").trimEnd(), "```");
  }
  return `${maskIds(lines.join("\n"))}\n`;
}

// Runs the steps in order and stops at the first failure; cleanup always runs (unless keep), and keeps
// going past a failed delete. Returns { ok, results, calls, report }.
export async function run(steps, deps) {
  const ctx = { made: new Set(), versions: {} };
  const calls = [];
  const raw = [];
  const results = [];
  let stopped = false;
  for (const step of steps) {
    if (step.cleanup) {
      if (deps.keep) {
        results.push({ id: step.id, what: step.what, status: "skipped (--keep)" });
        continue;
      }
      const problems = [];
      for (const cmd of step.commands) {
        if (cmd.when && !ctx.made.has(cmd.when)) continue;
        let problem;
        try {
          problem = await runCommand(cmd, ctx, deps, calls, raw, step);
        } catch (err) {
          problem = err.message;
        }
        if (problem) problems.push(problem);
      }
      results.push({ id: step.id, what: step.what, status: problems.length ? "FAIL" : "ok", ...(problems.length && { detail: problems.join("\n\n") }) });
      continue;
    }
    if (stopped) {
      results.push({ id: step.id, what: step.what, status: "not run" });
      continue;
    }
    let problem = null;
    for (const cmd of step.commands) {
      try {
        problem = await runCommand(cmd, ctx, deps, calls, raw, step);
      } catch (err) {
        problem = err.message;
      }
      if (problem) break;
    }
    results.push({ id: step.id, what: step.what, status: problem ? "FAIL" : "ok", ...(problem && { detail: problem }) });
    if (problem) stopped = true;
  }
  const report = renderReport(results, raw, deps.keep);
  deps.writeReport(report);
  return { ok: results.every((r) => r.status === "ok" || r.status.startsWith("skipped")), results, calls, report };
}

// The job log is public too: env values are not shown, and ids in commands and outputs are masked.
export function spawnTool(prefix, { spawn = spawnSync, log = console.log, write = (t) => process.stdout.write(t), timeout = COMMAND_TIMEOUT_MS } = {}) {
  return (args, { env } = {}) => {
    const shownEnv = env ? `(env ${Object.keys(env).join(" ")}) ` : "";
    log(maskIds(`$ ${shownEnv}node ${[...prefix, ...args].join(" ")}`));
    const r = spawn(process.execPath, [...prefix, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, ...env },
      timeout,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.stdout) write(maskIds(r.stdout));
    if (r.stderr) write(maskIds(r.stderr));
    return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: `${r.stderr ?? ""}${r.error ? r.error.message : ""}` };
  };
}

function writeReport(path, text, env = process.env) {
  mkdirSync(join(ROOT, "ci-out"), { recursive: true });
  writeFileSync(join(ROOT, path), text);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const argv = process.argv.slice(2);
    const cleanupOnly = argv.includes("--cleanup-only");
    if (argv.some((a) => a !== "--keep" && a !== "--cleanup-only") || (cleanupOnly && argv.length > 1)) throw new Error("usage: rehearse.mjs [--keep | --cleanup-only]");
    if (!process.env.GITHUB_RUN_ID) throw new Error("GITHUB_RUN_ID is not set (the scratch names end with it)");
    const suffix = process.env.GITHUB_RUN_ID;
    const timeout = cleanupOnly ? CLEANUP_TIMEOUT_MS : COMMAND_TIMEOUT_MS;
    const res = await run(cleanupOnly ? cleanupOnlyPlan(suffix) : plan(suffix), {
      wrangler: spawnTool(["scripts/deploy/wrangler.mjs"], { timeout }),
      node: spawnTool([], { timeout }),
      fetch: (url) => fetch(url, { signal: AbortSignal.timeout(20_000) }),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: Date.now,
      keep: argv.includes("--keep"),
      writeFile: (path, text) => {
        mkdirSync(dirname(join(ROOT, path)), { recursive: true });
        writeFileSync(join(ROOT, path), text);
      },
      removeFile: (path) => rmSync(join(ROOT, path), { force: true }),
      writeReport: (text) => writeReport(cleanupOnly ? CLEANUP_REPORT : REPORT, text),
    });
    process.exit(res.ok ? 0 : 1);
  } catch (err) {
    console.error(`rehearse: ${err.message}`);
    process.exit(1);
  }
}
