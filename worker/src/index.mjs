import { handleReport } from "./handle.mjs";
import { handleLive } from "./live.mjs";
import { handleAdmin } from "./admin.mjs";
import { storeFor } from "./store.mjs";
import { makeHandler, purgeOld } from "./v1/index.mjs";
import { logFailure } from "./v1/log.mjs";
import { d1Store } from "./v1/store.mjs";
import rules from "./rules.json" with { type: "json" };

const LIVE_PATHS = new Set(["/sighting", "/sightings", "/parking"]);

// The edge cache is read at request time: it exists only inside a running worker.
const edge = { match: (key) => caches.default.match(key), put: (key, res) => caches.default.put(key, res), delete: (key) => caches.default.delete(key) };
const v1 = makeHandler({ storeFor: (env) => (env.DB ? d1Store(env.DB) : null), cache: edge, rules, now: Date.now, log: logFailure });

// For scripts, not the page: no Origin needed, nothing about the request comes back.
async function handleHealth(request, env) {
  const headers = { "cache-control": "no-store" };
  if (request.method !== "GET") return Response.json({ ok: false, error: "method" }, { status: 405, headers });
  const store = storeFor(env);
  if (!store) return Response.json({ ok: false }, { status: 503, headers });
  try {
    await store.ping();
  } catch (e) {
    console.error("health: database ping failed", e);
    return Response.json({ ok: false }, { status: 503, headers });
  }
  return Response.json({ ok: true, commit: env.COMMIT || null }, { headers });
}

export default {
  // /report, and / as an alias so a form deployed earlier keeps working, go to the report service.
  fetch(request, env, ctx) {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    if (path === "/v1" || path.startsWith("/v1/")) return v1(request, env, ctx);
    if (path === "/health") return handleHealth(request, env);
    if (LIVE_PATHS.has(path)) return handleLive(request, env, { store: storeFor(env), rules });
    if (path === "/admin" || path.startsWith("/admin/")) return handleAdmin(request, env, { store: storeFor(env), rules });
    return handleReport(request, env, { fetch });
  },
  // Hourly (see wrangler.jsonc): delete what has outlived its keeping time. Admin notes are kept.
  async scheduled(_event, env) {
    if (!env.DB) return;
    try {
      await purgeOld({ store: d1Store(env.DB), rules, now: Date.now() });
    } catch (error) {
      logFailure({ route: "scheduled", code: "store", error });
    }
  },
};
