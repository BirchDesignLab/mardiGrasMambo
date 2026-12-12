// A stand-in for the whole backend, for trying the page's forms and live readings on this machine.
// It runs the real worker code (worker/src/) with everything outside it faked: /v1/* goes to the
// version 1 router with an in-memory store and cache, the old paths to the old handlers (the report
// form's "issue" is printed here instead of filed). All of it is gone when this stops. Nothing
// leaves this machine.
//
// Usage: node scripts/serve-fake-backend.mjs [port] [page origin]
//   default port 8787, default page origin http://localhost:4174
// Then set "corrections" to http://127.0.0.1:8787/report and "live" to http://127.0.0.1:8787 in
// dist/data/edition.json (not in data/edition.json) and open a parade page.
// To act broken: GET /mode/down (no store bound; the old inbox fails), /mode/busy (the sender limits
// trip), /mode/resting (every store call throws), /mode/ok.
// Sightings are only taken on a parade's own date; GET /day/<YYYY-MM-DD> pretends it is noon that day
// in Central time, GET /day/<YYYY-MM-DD>T<HH:MM> a given local time. The pretend clock keeps ticking,
// so fading can be watched. GET /day/off goes back to the real clock.
// The admin routes run too: an owner key for this run only (every capability, no scope, good for 30
// days) is printed at start. Paste it at #/admin.
import { createServer } from "node:http";
import { handleReport } from "../worker/src/handle.mjs";
import { handleLive } from "../worker/src/live.mjs";
import { handleAdmin } from "../worker/src/admin.mjs";
import { memoryStore } from "../worker/src/store.mjs";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { memoryStore as memoryStoreV1 } from "../worker/src/v1/store.mjs";
import { keyHash, newId, newKey } from "../lib/admin.mjs";
import rules from "../worker/src/rules.json" with { type: "json" };

const port = Number(process.argv[2] ?? 8787);
const origin = process.argv[3] ?? "http://localhost:4174";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("bad port");

const MODES = ["ok", "down", "busy", "resting"];
// Contract 8's capabilities: the fake's owner key holds every one.
const CAPABILITIES = ["live:post", "live:status", "live:hide", "reports:read", "notes:read", "notes:write", "flags:device", "keys:manage"];
const DAY_MS = 24 * 60 * 60 * 1000;
let mode = "ok";
let pretend = null; // { label, offset } while pretending, or null for the real clock
const counts = new Map();
const store = memoryStore();
const storeV1 = memoryStoreV1();
// Every call on the store throws, as when the database is unreachable.
const resting = new Proxy({}, { get: () => async () => { throw new Error("the store is resting"); } });
const limiter = { limit: async () => ({ success: mode !== "busy" }) };
const env = {
  ALLOWED_ORIGIN: origin, INBOX_REPO: "nobody/nowhere", DAILY_CAP: "50", LIVE_DAILY_CAP: "5000", TURNSTILE_HOSTNAMES: "localhost",
  GITHUB_TOKEN: "not-a-token",
  SENDER_LIMIT: limiter, SIGHTING_LIMIT: limiter, PARKING_LIMIT: limiter, ADMIN_LIMIT: limiter,
  COUNTS: { get: async (k) => counts.get(k) ?? null, put: async (k, v) => { counts.set(k, v); } },
};
const fakeFetch = async (url, init) => {
  if (mode === "down") return new Response("{}", { status: 500 });
  const issue = JSON.parse(init.body);
  console.log(["--- would file ---", issue.title, issue.body, "---"].join("\n"));
  return new Response("{}", { status: 201 });
};
// The pretend time is read as Central standard time (UTC-6), which is what carnival season is in.
const clock = () => Date.now() + (pretend?.offset ?? 0);
// The edge cache with a time to live, on the pretend clock: what caches.default does on the worker.
const cached = new Map();
const cache = {
  async match(key) {
    const url = typeof key === "string" ? key : key.url;
    const hit = cached.get(url);
    if (!hit || hit.until <= clock()) { cached.delete(url); return undefined; }
    return new Response(hit.body, { status: hit.status, headers: hit.headers });
  },
  async put(key, response) {
    const url = typeof key === "string" ? key : key.url;
    const age = /max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1];
    if (!age) return;
    cached.set(url, { until: clock() + Number(age) * 1000, status: response.status, headers: [...response.headers], body: await response.clone().arrayBuffer() });
  },
  async delete(key) { return cached.delete(typeof key === "string" ? key : key.url); },
};
const v1 = makeHandler({
  storeFor: () => (mode === "down" ? null : mode === "resting" ? resting : storeV1),
  cache, rules, now: clock, log: (line) => console.error("v1 failure:", line.route, line.code),
});

const ownerKey = newKey();
const ownerHash = await keyHash(ownerKey);
await store.addKey({ id: newId(), hash: ownerHash, name: "this machine", role: "owner", made: Date.now() });
await storeV1.addKey({
  id: newId(), hash: ownerHash, name: "this machine", label: "volunteer", capabilities: CAPABILITIES, scope: {},
  expires: Date.now() + 30 * DAY_MS, made: Date.now(), madeBy: null,
});

createServer(async (req, res) => {
  const parts = (req.url ?? "").split("/");
  if (req.method === "GET" && parts[1] === "mode" && MODES.includes(parts[2])) {
    mode = parts[2];
    res.end(`mode ${mode}\n`);
    return;
  }
  const day = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(parts[2] ?? "");
  if (req.method === "GET" && parts[1] === "day" && (parts[2] === "off" || day)) {
    const at = day ? Date.parse(`${day[1]}T${day[2] ?? "12:00"}:00-06:00`) : NaN;
    pretend = Number.isFinite(at) ? { label: `${day[1]} ${day[2] ?? "12:00"}`, offset: at - Date.now() } : null;
    res.end(`day ${pretend?.label ?? "real clock"}\n`);
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path === "/v1" || path.startsWith("/v1/")) {
    const out = await v1(request, env, { waitUntil() {} });
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(out.status === 204 ? undefined : await out.text());
    return;
  }
  const live = ["/sighting", "/sightings", "/parking"].includes(path);
  const admin = path === "/admin" || path.startsWith("/admin/");
  const out = live
    ? await handleLive(request, env, { store: mode === "down" ? null : store, rules, now: clock })
    : admin
      ? await handleAdmin(request, env, { store: mode === "down" ? null : store, rules, now: clock })
      : await handleReport(request, env, { fetch: fakeFetch });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(out.status === 204 ? undefined : await out.text());
}).listen(port, "127.0.0.1", () => console.log(`fake backend on http://127.0.0.1:${port}/ for ${origin}
admin key for this run: ${ownerKey}`));
