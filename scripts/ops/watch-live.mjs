// Ops: the scheduled checks on the live site. Plain GETs only.
//   node scripts/ops/watch-live.mjs uptime|drift
// uptime: the page, its build.json and the backend's /v1/health answer. drift: live runs the commit at the
// head of main (a Deploy run under way, or just finished, is not drift). Writes the result lines to
// ci-out/watch-<mode>.md for keep-issue --body-file, appends them to GITHUB_STEP_SUMMARY, exits 1 on failure.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RETRY_AFTER_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;
const SETTLE_MS = 20 * 60_000;
const RUNNING = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);
const short = (sha) => String(sha).slice(0, 7);
// A site that accepts the connection and never answers must fail the line, not hang the job.
const withTimeout = (fetch, ms) => (url) => fetch(url, { signal: AbortSignal.timeout(ms) });
const join = (origin, path) => new URL(path, origin.endsWith("/") ? origin : `${origin}/`).href;

async function getJson(fetch, url) {
  const res = await fetch(url);
  if (res.status !== 200) throw new Error(`answered ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new Error("did not answer with JSON");
  }
}

function uptimeChecks(site) {
  return [
    {
      url: join(site.origin, "/"),
      what: "page",
      async run(fetch, url) {
        const res = await fetch(url);
        if (res.status !== 200) throw new Error(`answered ${res.status}`);
        if (!(await res.text()).includes(site.name)) throw new Error(`did not carry the name ${site.name}`);
      },
    },
    {
      url: join(site.origin, "/build.json"),
      what: "build.json",
      async run(fetch, url) {
        const build = await getJson(fetch, url);
        if (!build || typeof build.version !== "string" && typeof build.version !== "number") throw new Error("has no version");
      },
    },
    {
      url: join(site.live, "/v1/health"),
      what: "backend health",
      async run(fetch, url) {
        const health = await getJson(fetch, url);
        if (health?.ok !== true) throw new Error("did not say ok: true");
      },
    },
  ];
}

async function attempt(check, fetch) {
  try {
    await check.run(fetch, check.url);
    return null;
  } catch (err) {
    return err.message;
  }
}

// A failure is asked again once, after a minute, before it counts.
export async function checkUptime({ fetch: rawFetch, sleep, site, retryAfterMs = RETRY_AFTER_MS, timeoutMs = FETCH_TIMEOUT_MS }) {
  const fetch = withTimeout(rawFetch, timeoutMs);
  const checks = uptimeChecks(site);
  const problems = await Promise.all(checks.map((c) => attempt(c, fetch)));
  if (problems.some(Boolean)) {
    await sleep(retryAfterMs);
    for (let i = 0; i < checks.length; i++) if (problems[i]) problems[i] = await attempt(checks[i], fetch);
  }
  const lines = checks.map((c, i) => (problems[i] ? `- FAIL ${c.what} ${c.url}: ${problems[i]}` : `- ok ${c.what} ${c.url}`));
  return { ok: !problems.some(Boolean), lines };
}

async function liveCommit(fetch, url) {
  try {
    const body = await getJson(fetch, url);
    return { commit: typeof body?.commit === "string" && body.commit ? body.commit : null };
  } catch (err) {
    return { error: err.message };
  }
}

function deployUnderWay(runs, now) {
  const run = runs[0];
  if (!run) return null;
  if (RUNNING.has(run.status)) return `a Deploy run on main is ${run.status.replace("_", " ")}`;
  const age = now - Date.parse(run.updatedAt);
  if (age >= 0 && age < SETTLE_MS) return `a Deploy run on main finished ${Math.max(1, Math.round(age / 60_000))} minutes ago`;
  return null;
}

function ciUnderWay(runs, head) {
  const run = runs[0];
  if (!run || run.headSha !== head || !RUNNING.has(run.status)) return null;
  return `CI on main is ${run.status.replace("_", " ")} for ${short(head)}, so its deploy has not started`;
}

export async function checkDrift({ fetch: rawFetch, site, now, git, gh, env = process.env, timeoutMs = FETCH_TIMEOUT_MS }) {
  const fetch = withTimeout(rawFetch, timeoutMs);
  const head = git(["rev-parse", "HEAD"]).trim();
  const targets = [
    { what: "page", url: join(site.origin, "/build.json") },
    { what: "backend", url: join(site.live, "/v1/health") },
  ];
  const lines = [];
  const drifted = [];
  for (const t of targets) {
    const found = await liveCommit(fetch, t.url);
    if (found.error) lines.push(`- not checked: ${t.what} ${t.url} ${found.error} (the uptime check covers this)`);
    else if (!found.commit) drifted.push(`- ${t.what} has no commit: live was deployed by hand before the pipeline`);
    else if (found.commit !== head) drifted.push(`- ${t.what} runs ${short(found.commit)} but main is at ${short(head)}`);
    else lines.push(`- ok ${t.what} runs ${short(head)}`);
  }
  if (!drifted.length) return { ok: true, lines };

  const runs = JSON.parse(gh(["run", "list", "--workflow", "deploy.yml", "--branch", "main", "--limit", "1", "--json", "status,updatedAt,headSha"]) || "[]");
  let reason = deployUnderWay(runs, now());
  if (!reason) {
    const ci = JSON.parse(gh(["run", "list", "--workflow", "ci.yml", "--branch", "main", "--limit", "1", "--json", "status,headSha"]) || "[]");
    reason = ciUnderWay(ci, head);
  }
  if (reason) return { ok: true, lines: [...lines, ...drifted.map((l) => `${l} (not drift yet: ${reason})`)] };

  const out = [...drifted, ...lines];
  if (env.DEPLOY_ENABLED !== "true") out.push("- Deploys are off (DEPLOY_ENABLED is not true), so live does not follow main until they are turned on.");
  return { ok: false, lines: out };
}

const MODES = ["uptime", "drift"];

// The page's name, address and backend, from the edition in the checkout at `root`.
export const readSite = (root = ROOT) => JSON.parse(readFileSync(pathJoin(root, "data", "edition.json"), "utf8"));

export async function runWatch(
  mode,
  { fetch, sleep, now = Date.now, git, gh, site, env = process.env, mkdir = mkdirSync, writeFile = writeFileSync, appendFile = appendFileSync, log = console.log },
) {
  if (!MODES.includes(mode)) throw new Error(`mode must be uptime or drift, not ${mode}`);
  const result = mode === "uptime" ? await checkUptime({ fetch, sleep, site }) : await checkDrift({ fetch, site, now, git, gh, env });
  const text = `${result.lines.join("\n")}\n`;
  mkdir("ci-out", { recursive: true });
  writeFile(`ci-out/watch-${mode}.md`, text);
  if (env.GITHUB_STEP_SUMMARY) appendFile(env.GITHUB_STEP_SUMMARY, `## Live ${mode}\n\n${text}`);
  log(text);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const run = (cmd) => (args) => execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8" });
    const site = readSite();
    const argv = process.argv.slice(2);
    if (argv.length !== 1) throw new Error("usage: watch-live.mjs uptime|drift");
    process.exit(
      await runWatch(argv[0], {
        fetch: globalThis.fetch,
        sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
        git: run("git"),
        gh: run("gh"),
        site,
      }),
    );
  } catch (err) {
    console.error(`watch-live: ${err.message}`);
    process.exit(1);
  }
}
