// A stand-in for the whole backend, for trying the page's forms and live readings on this machine.
// It runs the real worker code (worker/src/v1/) with everything outside it faked: an in-memory store
// and cache, and a stored correction printed here. Only /v1/* is answered. All of it is gone when
// this stops. Nothing leaves this machine.
//
// Usage: node scripts/serve-fake-backend.mjs [port] [page origin]
//   default port 8787, default page origin http://localhost:4174
// Then set "live" to http://127.0.0.1:8787 in dist/data/edition.json (not in data/edition.json) and
// open a parade page. The corrections form posts there too,.
// To act broken: GET /mode/down (no store bound), /mode/busy (the sender limits trip), /mode/resting
// (every store call throws), /mode/ok.
// Sightings are only taken on a parade's own date; GET /day/<YYYY-MM-DD> pretends it is noon that day
// in Central time, GET /day/<YYYY-MM-DD>T<HH:MM> a given local time. The pretend clock keeps ticking,
// so fading can be watched. GET /day/off goes back to the real clock. A mode or day switch empties the
// edge cache, so the next read answers for the new mode or time at once.
// The admin routes run too: an owner key for this run only (every capability, no scope, good for a
// year, so a pretend day in the coming season still finds it valid) is printed at start. Paste it at #/admin.
import { createServer } from "node:http";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { upcoming } from "../worker/src/v1/weather.mjs";
import { rollMs } from "../lib/weather.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";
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
const store = memoryStore();
const addReport = store.addReport;
store.addReport = async (report) => {
  await addReport(report);
  console.log(["--- stored report ---", `event: ${report.event}`, `kind: ${report.kind}`, report.text, report.source, "---"].filter(Boolean).join("\n"));
};
// Every call on the store throws, as when the database is unreachable.
const resting = new Proxy({}, { get: () => async () => { throw new Error("the store is resting"); } });
const limiter = { limit: async () => ({ success: mode !== "busy" }) };
const env = {
  ALLOWED_ORIGIN: origin, LIVE_DAILY_CAP: "5000", TURNSTILE_HOSTNAMES: "localhost",
  SENDER_LIMIT: limiter, SIGHTING_LIMIT: limiter, PARKING_LIMIT: limiter, ADMIN_LIMIT: limiter,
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
  storeFor: () => (mode === "down" ? null : mode === "resting" ? resting : store),
  cache, rules, now: clock, log: (line) => console.error("v1 failure:", line.route, line.code),
});

const ownerKey = newKey();
const ownerHash = await keyHash(ownerKey);
await store.addKey({
  id: newId(), hash: ownerHash, name: "this machine", label: "volunteer", capabilities: CAPABILITIES, scope: {},
  expires: Date.now() + 366 * DAY_MS, made: Date.now(), madeBy: null,
});

createServer(async (req, res) => {
  const parts = (req.url ?? "").split("/");
  if (req.method === "GET" && parts[1] === "mode" && MODES.includes(parts[2])) {
    mode = parts[2];
    cached.clear();
    res.end(`mode ${mode}\n`);
    return;
  }
  const day = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(parts[2] ?? "");
  if (req.method === "GET" && parts[1] === "day" && (parts[2] === "off" || day)) {
    const at = day ? Date.parse(`${day[1]}T${day[2] ?? "12:00"}:00-06:00`) : NaN;
    pretend = Number.isFinite(at) ? { label: `${day[1]} ${day[2] ?? "12:00"}`, offset: at - Date.now() } : null;
    cached.clear();
    res.end(`day ${pretend?.label ?? "real clock"}\n`);
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
  const out = await v1(request, env, { waitUntil() {} });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  if (out.ok && parts[2]?.startsWith("status?")) {
    const body = await out.json();
    const at = {};
    for (const r of upcoming(rules, body.date, body.date)) {
      if (r.region !== body.region) continue;
      const hour = rollMs(r.date, r.time, rules.timeZone);
      at[r.o] = { timeWord: r.timeWord, fetchedAt: clock(), startTime: new Date(hour - hour % 3600000).toISOString(),
        shortForecast: "Chance Showers", rainChance: 40, temperature: 58, unit: "F", windDirection: "N", windSpeed: "10 mph" };
    }
    if (Object.keys(at).length) body.weather = { source: "National Weather Service", at };
    res.end(JSON.stringify(body));
  } else res.end(out.status === 204 ? undefined : await out.text());
}).listen(port, "127.0.0.1", () => console.log(`fake backend on http://127.0.0.1:${port}/ for ${origin}
admin key for this run: ${ownerKey}`));
