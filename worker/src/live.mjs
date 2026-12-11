// Sightings and parking readings. Nothing here logs: not the body, and not the sender's address,
// which is never stored with a reading.
import {
  DEFAULT_DAILY_CAP, PARKING_WINDOW_MS, RETAIN_MS, SIGHTING_WINDOW_MS,
  freshParking, poolSightings, validateParking, validateSighting,
} from "../../lib/live.mjs";
import { LIMITS } from "../../lib/report.mjs";
import { acceptsOn, today } from "../../lib/occurrences.mjs";

function reply(env, status, body) {
  const headers = {
    "access-control-allow-origin": env.ALLOWED_ORIGIN ?? "",
    "access-control-allow-methods": "GET, POST",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
    vary: "Origin",
  };
  if (status === 204) return new Response(null, { status, headers });
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json" } });
}

// The series id a parade id means: a present id as is, a former id through `was`, else null.
const seriesIdFor = (rules, id) => {
  if (Object.hasOwn(rules.events, id)) return id;
  return Object.hasOwn(rules.was, id) ? rules.was[id] : null;
};

async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return { status: 415, error: "type" };
  if (Number(request.headers.get("content-length")) > LIMITS.body) return { status: 413, error: "size" };
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > LIMITS.body) return { status: 413, error: "size" };
  try {
    const input = JSON.parse(raw);
    if (input === null || typeof input !== "object" || Array.isArray(input)) return { status: 400, error: "json" };
    return { input };
  } catch {
    return { status: 400, error: "json" };
  }
}

// Shared front half of both POST routes: body, rules, sender limit, daily cap. Returns a Response
// to send, or { value } to go on with. `limiter` is that job's rate limit binding.
async function intake(request, env, { what, limiter, validate, store, now, before }) {
  const read = await readJson(request);
  if (read.error) return reply(env, read.status, { ok: false, error: read.error });
  const { ok, errors, value } = validate(read.input);
  if (!ok) return reply(env, 400, { ok: false, error: "invalid", errors });
  const early = before?.(value);
  if (early) return early;
  // No limiter binding: fail closed, or one sender could use up the day's cap for everyone.
  if (!limiter) return reply(env, 503, { ok: false, error: "limiter" });
  const sender = await limiter.limit({ key: request.headers.get("cf-connecting-ip") ?? "" });
  if (!sender.success) return reply(env, 429, { ok: false, error: "busy" });
  const asked = Number.parseInt(env.LIVE_DAILY_CAP, 10);
  const cap = Number.isInteger(asked) && asked >= 0 ? asked : DEFAULT_DAILY_CAP; // 0 pauses intake
  if ((await store.count(what, now - RETAIN_MS)) >= cap) return reply(env, 429, { ok: false, error: "busy" });
  return { value };
}

export async function handleLive(request, env, { store, rules, now = Date.now } = {}) {
  if (request.method === "OPTIONS") return reply(env, 204);
  const route = new URL(request.url).pathname.replace(/\/+$/, "");
  const posts = route === "/sighting" || route === "/parking";
  const gets = route === "/sightings" || route === "/parking";
  if (!(request.method === "POST" && posts) && !(request.method === "GET" && gets)) return reply(env, 405, { ok: false, error: "method" });
  if (!env.ALLOWED_ORIGIN || request.headers.get("origin") !== env.ALLOWED_ORIGIN) return reply(env, 403, { ok: false, error: "origin" });
  if (!store) return reply(env, 503, { ok: false, error: "store" });
  const t = now();

  try {
    if (request.method === "GET" && route === "/sightings") {
      const parade = new URL(request.url).searchParams.get("parade") ?? "";
      const id = seriesIdFor(rules, parade);
      if (id === null) return reply(env, 400, { ok: false, error: "invalid" });
      const rows = (await store.sightings(id, t - SIGHTING_WINDOW_MS)).filter((r) => r.at <= t);
      return reply(env, 200, { ok: true, ...poolSightings(rows, t), count: rows.length });
    }
    if (request.method === "GET") {
      return reply(env, 200, { ok: true, spots: freshParking(await store.parking(t - PARKING_WINDOW_MS), t) });
    }

    if (route === "/sighting") {
      const got = await intake(request, env, {
        what: "sighting", limiter: env.SIGHTING_LIMIT, store, now: t,
        validate: (input) => { const v = validateSighting(input); return { ok: v.ok, errors: v.errors, value: v.sighting }; },
        // Only on a day the parade rolls, in the page's time zone.
        before: (s) => {
          const id = seriesIdFor(rules, s.parade);
          if (id === null) return reply(env, 400, { ok: false, error: "invalid" });
          if (acceptsOn(rules.events[id], today(rules.timeZone, t)) === null) return reply(env, 409, { ok: false, error: "not-today" });
          return null;
        },
      });
      if (got instanceof Response) return got;
      await store.addSighting({ ...got.value, parade: seriesIdFor(rules, got.value.parade), at: t });
      return reply(env, 201, { ok: true });
    }

    const got = await intake(request, env, {
      what: "parking", limiter: env.PARKING_LIMIT, store, now: t,
      validate: (input) => { const v = validateParking(input, rules.box); return { ok: v.ok, errors: v.errors, value: v.parking }; },
    });
    if (got instanceof Response) return got;
    await store.addParking({ ...got.value, at: t });
    return reply(env, 201, { ok: true });
  } catch {
    return reply(env, 502, { ok: false, error: "store" });
  }
}
