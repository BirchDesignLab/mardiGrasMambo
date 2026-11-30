// The whole report service. Nothing here logs: not the body, not the sender's address.
import { LIMITS, kindLabel, isSubmitKind, validateReport } from "../../lib/report.mjs";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const OUTSIDE_LIMIT_MS = 10_000;
const DEFAULT_CAP = 50;
const TWO_DAYS = 2 * 24 * 60 * 60;

function reply(env, status, body) {
  const headers = {
    "access-control-allow-origin": env.ALLOWED_ORIGIN ?? "",
    "access-control-allow-methods": "POST",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
    vary: "Origin",
  };
  if (status === 204) return new Response(null, { status, headers });
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json" } });
}

// Inside a fenced block nothing is a link, a mention or markup. The only way out of the block is
// a closing fence, so any run of three or more tildes in the sender's words is broken up first.
const breakTildes = (s) => s.replace(/~{3,}/g, (run) => run.split("").join(" "));

function issueFor(report) {
  const label = kindLabel(report.kind);
  const inside = [breakTildes(report.text)];
  if (report.source) inside.push("", `Link: ${breakTildes(report.source)}`);
  return {
    title: `${report.parade}: ${label}`,
    body: [`Parade: ${report.parade}`, `Kind: ${label}`, "", "~~~~", ...inside, "~~~~"].join("\n"),
    // Something sent to be added is read and approved by hand, apart from reports of mistakes.
    labels: isSubmitKind(report.kind) ? ["submission", report.kind] : ["report"],
  };
}

async function botCheckPasses(env, token, fetchFn) {
  if (typeof token !== "string" || token === "") return false;
  const hosts = String(env.TURNSTILE_HOSTNAMES ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  try {
    const res = await fetchFn(SITEVERIFY, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token }),
      signal: AbortSignal.timeout(OUTSIDE_LIMIT_MS),
    });
    if (!res.ok) return false;
    const out = await res.json();
    return out?.success === true && out.action === "report" && hosts.includes(out.hostname);
  } catch {
    return false;
  }
}

export async function handleReport(request, env, { fetch: fetchFn, now = Date.now } = {}) {
  if (request.method === "OPTIONS") return reply(env, 204);
  if (request.method !== "POST") return reply(env, 405, { ok: false, error: "method" });
  if (!env.ALLOWED_ORIGIN || request.headers.get("origin") !== env.ALLOWED_ORIGIN) return reply(env, 403, { ok: false, error: "origin" });
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return reply(env, 415, { ok: false, error: "type" });

  if (Number(request.headers.get("content-length")) > LIMITS.body) return reply(env, 413, { ok: false, error: "size" });
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > LIMITS.body) return reply(env, 413, { ok: false, error: "size" });
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return reply(env, 400, { ok: false, error: "json" });
  }
  if (input === null || typeof input !== "object" || Array.isArray(input)) return reply(env, 400, { ok: false, error: "json" });

  const { ok, errors, report } = validateReport(input);
  if (!ok) return reply(env, 400, { ok: false, error: "invalid", errors });
  if (report.trapped) return reply(env, 200, { ok: true }); // the sender is not told

  const sender = await env.SENDER_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" });
  if (!sender.success) return reply(env, 429, { ok: false, error: "busy" });

  if (env.TURNSTILE_SECRET && !(await botCheckPasses(env, report.token, fetchFn))) {
    return reply(env, 403, { ok: false, error: "check" });
  }

  try {
    // Approximate on purpose: the store is eventually consistent, and a cap does not need to be exact.
    const key = `count:${new Date(now()).toISOString().slice(0, 10)}`;
    const asked = Number.parseInt(env.DAILY_CAP, 10);
    const cap = Number.isInteger(asked) && asked >= 0 ? asked : DEFAULT_CAP; // 0 pauses intake
    const used = Number.parseInt(await env.COUNTS.get(key), 10) || 0;
    if (used >= cap) return reply(env, 429, { ok: false, error: "busy" });
    await env.COUNTS.put(key, String(used + 1), { expirationTtl: TWO_DAYS });

    const res = await fetchFn(`https://api.github.com/repos/${env.INBOX_REPO}/issues`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "user-agent": "mardi-gras-mambo-reports",
        accept: "application/vnd.github+json",
        "content-type": "application/json",
      },
      body: JSON.stringify(issueFor(report)),
      signal: AbortSignal.timeout(OUTSIDE_LIMIT_MS),
    });
    if (res.status === 201) return reply(env, 201, { ok: true });
  } catch {
    /* fall through: the count is not given back */
  }
  return reply(env, 502, { ok: false, error: "upstream" });
}
