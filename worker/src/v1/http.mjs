// Replies, CORS and JSON reading shared by every v1 module. Errors come from the wire's fixed list.
import { fail } from "../../../lib/wire.mjs";

export const PREFLIGHT_MAX_AGE = 7200;

export function corsHeaders(env, extra = {}) {
  return { "access-control-allow-origin": env.ALLOWED_ORIGIN ?? "", vary: "Origin", ...extra };
}

// `body` is JSON, or bytes; a 204 has none. Anything not cacheable on purpose is no-store.
export function reply(env, status, body, extra = {}) {
  const headers = { ...corsHeaders(env), "cache-control": "no-store", ...extra };
  if (status === 204) return new Response(null, { status, headers });
  if (body instanceof Uint8Array) return new Response(body, { status, headers });
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json" } });
}

export function failReply(env, code, extra = {}) {
  const { status, body } = fail(code, extra);
  return reply(env, status, body);
}

// A cacheable JSON answer already in text form (a cache hit, or one just built), public with its max-age.
export function cachedReply(env, text, cacheControl) {
  return new Response(text, { status: 200, headers: { ...corsHeaders(env), "content-type": "application/json", "cache-control": cacheControl } });
}

// Reads a JSON object body of at most `max` bytes: `{ input }`, or `{ error }` naming a wire code.
export async function readJson(request, max) {
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return { error: "type" };
  if (Number(request.headers.get("content-length")) > max) return { error: "size" };
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > max) return { error: "size" };
  try {
    const input = JSON.parse(raw);
    if (input === null || typeof input !== "object" || Array.isArray(input)) return { error: "json" };
    return { input };
  } catch {
    // The sender's mistake, not a failure: and the parse message can quote the body, so it is never logged.
    return { error: "json" };
  }
}
