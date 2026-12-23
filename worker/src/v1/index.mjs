// The version 1 router. Each path goes to one module with the same three arguments:
// (request, env, deps), where deps is { store, cache, rules, now, log, ctx, env, request }. Which methods and
// headers a path takes comes from the wire's call list, so a preflight and a 405 cannot drift from it.
import { CALLS } from "../../../lib/wire-admin.mjs";
import { RETAIN_COUNTERS_MS, RETAIN_READINGS_MS, RETAIN_REPORTS_MS, RETAIN_STATUS_MS } from "../../../lib/live.mjs";
import { today } from "../../../lib/occurrences.mjs";
import { PREFLIGHT_MAX_AGE, failReply, reply } from "./http.mjs";
import { handleAdmin } from "./admin.mjs";
import { handleHealth } from "./health.mjs";
import { handleLive } from "./live.mjs";
import { handleReport } from "./report.mjs";
import { handleStatus } from "./status.mjs";

const SLOTS = { live: handleLive, status: handleStatus, report: handleReport, health: handleHealth, admin: handleAdmin };
// The sighting and parking posts are taken by the live module, which holds the one intake.
const SLOT_OF = { live: "live", sighting: "live", parking: "live", status: "status", report: "report", health: "health" };

const pattern = (path) => new RegExp(`^${path.replace(/<[a-z]+>/g, "[^/]+")}$`);
const ROUTES = Object.values(CALLS).map((c) => ({ re: pattern(c.path), method: c.method, auth: Boolean(c.auth) }));

// The wire's calls on one path: their methods in order, and whether any needs a key.
function callsOn(pathname) {
  const hits = ROUTES.filter((r) => r.re.test(pathname));
  return hits.length ? { methods: [...new Set(hits.map((h) => h.method))], auth: hits.some((h) => h.auth) } : null;
}

const slotFor = (pathname) => {
  if (pathname.startsWith("/v1/admin/")) return "admin";
  return SLOT_OF[pathname.slice("/v1/".length)] ?? null;
};

// storeFor(env) gives the store, or null when none is bound. `slots` replaces modules in tests.
export function makeHandler({ storeFor, cache, rules, now, log, slots = {} }) {
  const modules = { ...SLOTS, ...slots };
  return async function fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
    const slot = slotFor(pathname);
    const calls = slot ? callsOn(pathname) : null;
    if (!calls) return failReply(env, "route");

    if (request.method === "OPTIONS") {
      return reply(env, 204, null, {
        "access-control-allow-methods": [...calls.methods, "OPTIONS"].join(", "),
        "access-control-allow-headers": calls.auth ? "authorization, content-type" : "content-type",
        "access-control-max-age": String(PREFLIGHT_MAX_AGE),
      });
    }
    if (!calls.methods.includes(request.method)) return failReply(env, "method");

    try {
      return await modules[slot](request, env, { store: storeFor(env), cache, rules, now, log, ctx, env, request });
    } catch (error) {
      log({ route: pathname, code: "store", error });
      return failReply(env, "store");
    }
  };
}

// The hourly delete: every table with a keeping time. Counts are per local day, so their cut is a day.
export function purgeOld({ store, rules, now }) {
  return store.purge({
    readingsBefore: now - RETAIN_READINGS_MS,
    statusBefore: now - RETAIN_STATUS_MS,
    countsBefore: today(rules.timeZone, now - RETAIN_COUNTERS_MS),
    reportsBefore: now - RETAIN_REPORTS_MS,
    now,
  });
}
