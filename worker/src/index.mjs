import { handleReport } from "./handle.mjs";
import { handleLive } from "./live.mjs";
import { handleAdmin } from "./admin.mjs";
import { purgeOld, storeFor } from "./store.mjs";
import rules from "./rules.json" with { type: "json" };

const LIVE_PATHS = new Set(["/sighting", "/sightings", "/parking"]);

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
  fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    if (path === "/health") return handleHealth(request, env);
    if (LIVE_PATHS.has(path)) return handleLive(request, env, { store: storeFor(env), rules });
    if (path === "/admin" || path.startsWith("/admin/")) return handleAdmin(request, env, { store: storeFor(env), rules });
    return handleReport(request, env, { fetch });
  },
  // Hourly (see wrangler.jsonc): delete readings older than 24 hours. Admin notes are kept.
  async scheduled(_event, env) {
    const store = storeFor(env);
    if (store) await purgeOld(store, Date.now());
  },
};
