// A stand-in for the whole backend, for trying the page's forms and live readings on this machine.
// It runs the real worker code (worker/src/) with everything outside it faked: the report form's
// "issue" is printed here instead of filed, and sightings and parking go to an in-memory store that
// is gone when this stops. Nothing leaves this machine.
//
// Usage: node scripts/serve-fake-backend.mjs [port] [page origin]
//   default port 8787, default page origin http://localhost:4174
// Then set "corrections" to http://127.0.0.1:8787/report and "live" to http://127.0.0.1:8787 in
// dist/data/edition.json (not in data/edition.json) and open a parade page.
// To act broken: GET /mode/down (the inbox fails), /mode/busy (the sender limits trip), /mode/ok.
// Sightings are only taken on a parade's own date; GET /day/<YYYY-MM-DD> pretends it is noon that day
// in Central time, GET /day/<YYYY-MM-DD>T<HH:MM> a given local time. The pretend clock keeps ticking,
// so fading can be watched. GET /day/off goes back to the real clock.
// The admin routes run too: an owner key for this run only is printed at start. Paste it at #/admin.
import { createServer } from "node:http";
import { handleReport } from "../worker/src/handle.mjs";
import { handleLive } from "../worker/src/live.mjs";
import { handleAdmin } from "../worker/src/admin.mjs";
import { memoryStore } from "../worker/src/store.mjs";
import { keyHash, newId, newKey } from "../lib/admin.mjs";
import rules from "../worker/src/rules.json" with { type: "json" };

const port = Number(process.argv[2] ?? 8787);
const origin = process.argv[3] ?? "http://localhost:4174";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("bad port");

const MODES = ["ok", "down", "busy"];
let mode = "ok";
let pretend = null; // { label, offset } while pretending, or null for the real clock
const counts = new Map();
const store = memoryStore();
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
const ownerKey = newKey();
await store.addKey({ id: newId(), hash: await keyHash(ownerKey), name: "this machine", role: "owner", made: Date.now() });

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
