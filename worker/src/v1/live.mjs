// Filled in by a later step; until then this path answers route.
import { failReply } from "./http.mjs";

export async function handleLive(_request, env, _deps) {
  return failReply(env, "route");
}

// The one intake both public POST routes and the admin's trusted sighting go through; `options` is { trusted }.
export async function acceptReading(_deps, _input, _options) {
  return { ok: false, error: "route" };
}
