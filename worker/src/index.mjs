import { refreshForecasts } from "./v1/weather.mjs";
import { makeHandler, purgeOld } from "./v1/index.mjs";
import { logFailure } from "./v1/log.mjs";
import { d1Store } from "./v1/store.mjs";
import rules from "./rules.json" with { type: "json" };

// The edge cache is read at request time: it exists only inside a running worker.
const edge = { match: (key) => caches.default.match(key), put: (key, res) => caches.default.put(key, res), delete: (key) => caches.default.delete(key) };
const v1 = makeHandler({ storeFor: (env) => (env.DB ? d1Store(env.DB) : null), cache: edge, rules, now: Date.now, log: logFailure });

export default {
  // Only /v1/* is answered; any other path is a 404 route.
  fetch: (request, env, ctx) => v1(request, env, ctx),
  // Hourly (see wrangler.jsonc): delete what has outlived its keeping time. Admin notes are kept.
  async scheduled(_event, env) {
    if (!env.DB) return;
    try {
      const now = Date.now();
      await purgeOld({ store: d1Store(env.DB), rules, now });
      await refreshForecasts(env, now);
    } catch (error) {
      logFailure({ route: "scheduled", code: "store", error });
    }
  },
};
