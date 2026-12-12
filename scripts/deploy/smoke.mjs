// Smoke-tests the live page and backend after a deploy or a rollback.
// Usage: node scripts/deploy/smoke.mjs --page <origin> --api <origin> --commit <sha or empty>
//          [--parade <series id>] [--tries 12] [--wait 10]
// Failures exit 1; warnings do not. The commit checks are retried, since a new version takes a moment
// to reach every edge. The live read asks for the parade's occurrence today or the next one, found in
// worker/src/rules.json. Writes ci-out/report-smoke.md and appends it to GITHUB_STEP_SUMMARY when set.
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { nextRun } from "../../lib/occurrences.mjs";

const TIMEOUT_MS = 15000;
const NO_CACHE = { "cache-control": "no-cache" };
const CACHE_GAP_MS = 2000;
const CACHE_TRIES = 3;
const OLDER = "an older backend, without /v1";

export function checkBuild(json, commit) {
  if (!commit || json?.commit === commit) return null;
  return `build.json commit is ${json?.commit ?? "none"}, expected ${commit}`;
}

export function checkHeaders(headers) {
  const value = (name) => headers.get(name)?.trim() ?? "";
  const problems = [];
  const present = (name) => { if (!value(name)) problems.push(`missing ${name}`); };
  const exactly = (name, want) => {
    if (value(name).toLowerCase() !== want) problems.push(`${name} is ${value(name) || "none"}, expected ${want}`);
  };
  present("Content-Security-Policy");
  exactly("X-Content-Type-Options", "nosniff");
  exactly("Referrer-Policy", "no-referrer");
  present("Permissions-Policy");
  return problems.join("; ") || null;
}

export function checkHealth(json, commit) {
  if (json?.ok !== true || json.db !== true) return `/v1/health is not { ok: true, db: true }: ${JSON.stringify(json ?? null)}`;
  if (commit && json.commit !== commit) return `/v1/health commit is ${json.commit ?? "none"}, expected ${commit}`;
  return null;
}

// The backend before /v1, which an automatic rollback can put back.
export function checkLegacyHealth(json, commit) {
  if (json?.ok !== true) return `/health is not { ok: true }: ${JSON.stringify(json ?? null)}`;
  if (commit && json.commit !== commit) return `/health commit is ${json.commit ?? "none"}, expected ${commit}`;
  return null;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const nullOr = (test) => (v) => v === null || test(v);
const LIVE_SHAPE = {
  v: (v) => v === 1,
  o: (v) => typeof v === "string",
  poll: Number.isFinite,
  at: Number.isFinite,
  front: nullOr(isObject),
  end: nullOr(isObject),
  parking: nullOr(Array.isArray),
  rest: nullOr((v) => typeof v === "string"),
  status: nullOr(isObject),
};

export function checkLive(status, json) {
  if (status !== 200 || json?.ok !== true) return `/v1/live answered ${status}: ${JSON.stringify(json ?? null)}`;
  for (const [field, good] of Object.entries(LIVE_SHAPE)) {
    if (!good(json[field])) return `/v1/live reply has a bad ${field}: ${JSON.stringify(json[field] ?? null)}`;
  }
  return null;
}

// The occurrence key of `id` (a series or a former id) today or next, from the worker's rules; null when none.
export function occurrenceFor(rules, id, now) {
  const current = Object.hasOwn(rules.was ?? {}, id) ? rules.was[id] : id;
  if (!Object.hasOwn(rules.events ?? {}, current)) return null;
  return nextRun(rules.events[current], now, rules.timeZone)?.key ?? null;
}

// Warning. response: a plain http request made with redirect: "manual". host: the host that was asked (URL.host);
// the redirect must stay on it.
export function checkHttps(response, host) {
  let target;
  try { target = new URL(response.headers.get("location") ?? ""); } catch { /* relative or unparsable: refused below */ }
  const redirected = [301, 302, 307, 308].includes(response.status) && target?.protocol === "https:" && target.host === host;
  return redirected ? null : `http:// answered ${response.status} without a redirect to https://${host}`;
}

// Warning.
export function checkHsts(headers) {
  return headers.get("strict-transport-security") ? null : "no Strict-Transport-Security header";
}

// Returns { ok, lines }: one line per check, "ok", "FAIL", "warn" or "skip". `occurrence` is the key the
// live read asks for, or null when the parade has none today or ahead.
export async function runSmoke({ page, api, commit, occurrence, tries = 12, wait = 10, fetch = globalThis.fetch, sleep, log = console.log }) {
  const lines = [];
  let ok = true;
  const say = (line) => { lines.push(line); log(line); };
  const fail = (label, problem) => { ok = false; say(`FAIL ${label}: ${problem}`); };
  const warn = (label, problem) => say(`warn ${label}: ${problem}`);
  const get = (url, init = {}) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  const body = (res) => res.json().catch(() => undefined);
  const attempt = (fn) => Promise.resolve().then(fn).catch((e) => `request failed: ${e.message}`);
  const once = async (label, fn, onProblem = fail) => {
    const problem = await attempt(fn);
    if (problem) onProblem(label, problem);
    else say(`ok   ${label}`);
  };
  // `passed` names the check in its ok line, when that differs from `label`.
  const retried = async (label, fn, passed = () => label) => {
    let problem;
    for (let i = 1; i <= tries; i++) {
      problem = await attempt(fn);
      if (!problem) return say(`ok   ${passed()}`);
      if (i < tries) await sleep(wait * 1000);
    }
    fail(label, `${problem} (after ${tries} tries)`);
  };
  const plainHttp = (origin) => origin.replace(/^https:/, "http:");
  let pageHeaders, apiHeaders;

  if (commit) {
    await retried("page /build.json commit", async () => {
      const res = await get(`${page}/build.json`, { headers: NO_CACHE });
      const json = await body(res);
      return res.ok ? checkBuild(json, commit) : `build.json answered ${res.status}`;
    });
  } else {
    say("skip page /build.json commit: --commit is empty");
  }
  await once("page / security headers", async () => {
    const res = await get(`${page}/`);
    pageHeaders = res.headers;
    return res.ok ? checkHeaders(res.headers) : `/ answered ${res.status}`;
  });
  let older = false;
  await retried("backend /v1/health", async () => {
    let res = await get(`${api}/v1/health`, { headers: NO_CACHE });
    let json = await body(res);
    // The backend before /v1 sends unknown paths to its report handler, which refuses a GET with
    // 405 { ok: false, error: "method" }; a /v1 backend always answers its health with a db field.
    older = [404, 405].includes(res.status) && !Object.hasOwn(Object(json), "db");
    if (older) {
      res = await get(`${api}/health`, { headers: NO_CACHE });
      json = await body(res);
    }
    apiHeaders = res.headers;
    return (older ? checkLegacyHealth : checkHealth)(json, commit);
  }, () => (older ? `backend /health (${OLDER})` : "backend /v1/health"));
  if (older) {
    say(`skip backend /v1/live read: ${OLDER}`);
    say(`skip backend /v1/live edge cache: ${OLDER}`);
  } else {
    const read = async () => {
      const res = await get(`${api}/v1/live?o=${encodeURIComponent(occurrence)}`, { headers: { origin: page } });
      const json = await body(res);
      return { problem: checkLive(res.status, json), at: json?.at };
    };
    let first = null;
    if (occurrence) {
      await once("backend /v1/live read", async () => {
        first = await read();
        return first.problem;
      });
    } else {
      warn("backend /v1/live read", "no occurrence of the parade today or ahead to read");
    }
    if (!first || first.problem) {
      say(`skip backend /v1/live edge cache: ${occurrence ? "the first read failed" : "no occurrence to read"}`);
    } else {
      // A workers.dev backend (the rehearsal) has no edge cache, so a miss there is only a warning.
      const onMiss = new URL(api).hostname.endsWith(".workers.dev") ? warn : fail;
      // The cached read expires after 20 s and every accepted post drops it, so one differing pair proves nothing.
      await once("backend /v1/live edge cache", async () => {
        let before = first;
        let second;
        for (let i = 1; i <= CACHE_TRIES; i++) {
          if (i > 1) {
            before = await read();
            if (before.problem) return before.problem;
          }
          await sleep(CACHE_GAP_MS);
          second = await read();
          if (second.problem) return second.problem;
          if (second.at === before.at) return null;
        }
        return `${CACHE_TRIES} pairs of reads ${CACHE_GAP_MS / 1000} s apart all gave different at, last ${before.at} and ${second.at}; the edge cache is not answering`;
      }, onMiss);
    }
  }
  await once("page http:// redirects to https://", async () => checkHttps(await get(`${plainHttp(page)}/`, { redirect: "manual" }), new URL(page).host), warn);
  await once("page Strict-Transport-Security", () => (pageHeaders ? checkHsts(pageHeaders) : "no answer from /"), warn);
  await once("backend http:// redirects to https://", async () => checkHttps(await get(`${plainHttp(api)}/v1/health`, { redirect: "manual" }), new URL(api).host), warn);
  await once("backend Strict-Transport-Security", () => (apiHeaders ? checkHsts(apiHeaders) : "no answer from /v1/health"), warn);
  return { ok, lines };
}

export function smokeReport({ ok, lines, page, api, commit }) {
  return [
    `## Smoke test: ${ok ? "passed" : "FAILED"}`,
    "",
    `Page ${page}, backend ${api}, commit ${commit || "none (commit checks skipped)"}.`,
    "",
    "```",
    ...lines,
    "```",
    "",
  ].join("\n");
}

// The first series of the first region (by folder name) under `base`, whose folders each hold an
// events.json: the built page's dist/data/r, or the data's data/regions where there is no build.
export function firstSeries(base) {
  let regions = [];
  try { regions = readdirSync(base).sort(); } catch { /* no folder: reported below */ }
  for (const region of regions) {
    try {
      const id = JSON.parse(readFileSync(join(base, region, "events.json"), "utf8")).events?.[0]?.id;
      if (typeof id === "string" && id) return id;
    } catch { /* not a region folder */ }
  }
  throw new Error(`no parade found under ${base}; pass --parade`);
}

// The first parade of the first region (by folder name) in the built page.
export const defaultParade = (dist) => firstSeries(join(dist, "data", "r"));

function origin(value, flag) {
  let url;
  try { url = new URL(value); } catch { /* reported below */ }
  if (url?.protocol !== "https:" || url.origin !== value) throw new Error(`${flag} must be an origin, like https://name.example (https, no path)`);
  return value;
}

function whole(value, flag, min, what) {
  if (!/^\d+$/.test(value) || Number(value) < min) throw new Error(`${flag} must be ${what}`);
  return Number(value);
}

// Returns the exit code.
export async function main(argv, {
  fetch = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  env = process.env,
  cwd = process.cwd(),
  log = console.log,
  error = console.error,
} = {}) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        page: { type: "string" },
        api: { type: "string" },
        commit: { type: "string" },
        parade: { type: "string" },
        tries: { type: "string", default: "12" },
        wait: { type: "string", default: "10" },
      },
    });
    const page = origin(values.page, "--page");
    const api = origin(values.api, "--api");
    if (values.commit === undefined) throw new Error("--commit is required (it may be empty)");
    const tries = whole(values.tries, "--tries", 1, "a whole number of at least 1");
    const wait = whole(values.wait, "--wait", 0, "a whole number of seconds");
    const parade = values.parade ?? defaultParade(join(cwd, "dist"));
    const rules = JSON.parse(readFileSync(join(cwd, "worker", "src", "rules.json"), "utf8"));
    const occurrence = occurrenceFor(rules, parade, now());
    const result = await runSmoke({ page, api, commit: values.commit, occurrence, tries, wait, fetch, sleep, log });
    const report = smokeReport({ ...result, page, api, commit: values.commit });
    mkdirSync(join(cwd, "ci-out"), { recursive: true });
    writeFileSync(join(cwd, "ci-out", "report-smoke.md"), report);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, report + "\n");
    return result.ok ? 0 : 1;
  } catch (e) {
    error(e.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
