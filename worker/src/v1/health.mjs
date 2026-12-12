// GET /v1/health: for scripts and the uptime check. Never `resting`: a database that does not answer is db false.
import { reply } from "./http.mjs";

export async function handleHealth(_request, env, deps) {
  const commit = env.COMMIT || "unknown";
  let db = false;
  try {
    db = Boolean(deps.store) && (await deps.store.ping()) === true;
  } catch (error) {
    deps.log({ route: "/v1/health", code: "store", error });
  }
  return reply(env, db ? 200 : 503, { ok: db, commit, db });
}
