import { handleReport } from "./handle.mjs";
import { handleLive } from "./live.mjs";
import { handleAdmin } from "./admin.mjs";
import { purgeOld, storeFor } from "./store.mjs";
import data from "./parades.json" with { type: "json" };

const LIVE_PATHS = new Set(["/sighting", "/sightings", "/parking"]);

export default {
  // /report, and / as an alias so a form deployed earlier keeps working, go to the report service.
  fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    if (LIVE_PATHS.has(path)) return handleLive(request, env, { store: storeFor(env), data });
    if (path === "/admin" || path.startsWith("/admin/")) return handleAdmin(request, env, { store: storeFor(env), data });
    return handleReport(request, env, { fetch });
  },
  // Hourly (see wrangler.jsonc): delete readings older than 24 hours. Admin notes are kept.
  async scheduled(_event, env) {
    const store = storeFor(env);
    if (store) await purgeOld(store, Date.now());
  },
};
