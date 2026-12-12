// Filled in by a later step; until then this path answers route.
import { failReply } from "./http.mjs";

export async function handleReport(_request, env, _deps) {
  return failReply(env, "route");
}
