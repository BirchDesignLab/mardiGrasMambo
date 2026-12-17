// GET /v1/status: the day's statuses for one region, the same answer for everyone and cached 60 seconds.
import { weatherFor } from "./weather.mjs";
import { validate } from "../../../lib/wire.mjs";
import { statusCacheKey, viaCache } from "./cache.mjs";
import { cachedReply, failReply } from "./http.mjs";

const STATUS_CACHE_CONTROL = "public, max-age=60";

// Events' status shape: the source's name as a string, its link apart, the time as ISO.
export function statusOut(row) {
  return {
    state: row.state, note: row.note, newDate: row.newDate ?? null, source: row.source.name,
    ...(row.source.url ? { sourceUrl: row.source.url } : {}), at: new Date(row.at).toISOString(),
  };
}

export async function handleStatus(request, env, deps) {
  const v = validate("status", { query: new URL(request.url).searchParams });
  if (!v.ok) return failReply(env, v.error, { errors: v.errors });
  const { region, date } = v.value.query;
  if (!deps.store) return failReply(env, "resting");
  const key = statusCacheKey(request, region, date);
  const hit = await viaCache(deps, "/v1/status", async (cache) => (await cache.match(key))?.text());
  if (hit.ok && hit.value !== undefined) return cachedReply(env, hit.value, STATUS_CACHE_CONTROL);
  let rows;
  try {
    rows = await deps.store.statusesFor(region, date);
  } catch (error) {
    deps.log({ route: "/v1/status", code: "resting", error });
    return failReply(env, "resting");
  }
  let weather;
  try {
    weather = await weatherFor(env, region, date);
  } catch {
    deps.log({ route: "/v1/status", code: "weather", error: "Forecast unavailable" });
  }
  const text = JSON.stringify({ ok: true, v: 1, region, date, statuses: Object.fromEntries(rows.map((s) => [s.o, statusOut(s)])), at: deps.now(), weather });
  // A failed match is not retried as a put: a cache that is down stays down for this request.
  if (hit.ok) {
    await viaCache(deps, "/v1/status", (cache) => cache.put(key, new Response(text, { headers: { "content-type": "application/json", "cache-control": STATUS_CACHE_CONTROL } })));
  }
  return cachedReply(env, text, STATUS_CACHE_CONTROL);
}
