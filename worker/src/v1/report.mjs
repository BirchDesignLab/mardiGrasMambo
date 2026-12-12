// POST /v1/report: a visitor's correction, or something sent to be added, kept in the database for a
// keyed hand to read. Nothing here logs the words or the sender's address.
import { validate } from "../../../lib/wire.mjs";
import { CAPS, senderKey } from "../../../lib/live.mjs";
import { LIMITS, isSubmitKind } from "../../../lib/report.mjs";
import { newId } from "../../../lib/admin.mjs";
import { today } from "../../../lib/occurrences.mjs";
import { failReply, readJson, reply } from "./http.mjs";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const OUTSIDE_LIMIT_MS = 10_000;
const NEEDS_LINK = "A link is needed, so it can be checked before it is added.";

async function botCheckPasses(env, token) {
  if (typeof token !== "string" || token === "") return false;
  const hosts = String(env.TURNSTILE_HOSTNAMES ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  try {
    const res = await fetch(SITEVERIFY, {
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

export async function handleReport(request, env, deps) {
  if (!env.ALLOWED_ORIGIN || request.headers.get("origin") !== env.ALLOWED_ORIGIN) return failReply(env, "origin");
  const body = await readJson(request, LIMITS.body);
  if (body.error) return failReply(env, body.error);
  const v = validate("report", { body: body.input });
  if (!v.ok) return failReply(env, v.error, { errors: v.errors });
  const { trap, token, ...report } = v.value.body;
  if (isSubmitKind(report.kind) && !report.source) return failReply(env, "invalid", { errors: { source: NEEDS_LINK } });
  if (trap) return reply(env, 200, { ok: true }); // the sender is not told

  const { store, rules } = deps;
  if (!store || !env.SENDER_LIMIT) return failReply(env, "resting");
  let allowed;
  try {
    allowed = (await env.SENDER_LIMIT.limit({ key: senderKey(request) })).success;
  } catch (error) {
    deps.log({ route: "/v1/report", code: "resting", error });
    return failReply(env, "resting");
  }
  if (!allowed) return failReply(env, "busy");
  if (env.TURNSTILE_SECRET && !(await botCheckPasses(env, token))) return failReply(env, "check");

  try {
    const now = deps.now();
    if ((await store.bump(today(rules.timeZone, now), "", "report")) > CAPS.report.day) return failReply(env, "busy");
    await store.addReport({ id: newId(), event: report.event, kind: report.kind, text: report.text, source: report.source ?? "", received: now });
  } catch (error) {
    deps.log({ route: "/v1/report", code: "resting", error });
    return failReply(env, "resting");
  }
  return reply(env, 201, { ok: true });
}
