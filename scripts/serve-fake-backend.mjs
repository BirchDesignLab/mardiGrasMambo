// A stand-in for the whole backend, for trying the page's forms and live readings on this machine.
// It runs the real worker code (worker/src/) with everything outside it faked: the report form's
// "issue" is printed here instead of filed, and sightings and parking go to an in-memory store that
// is gone when this stops. Nothing leaves this machine.
//
// Usage: node scripts/serve-fake-backend.mjs [port] [page origin]
//   default port 8787, default page origin http://localhost:4174
// Then set "corrections" to http://127.0.0.1:8787/report and "live" to http://127.0.0.1:8787 in
// dist/data/site.json (not in data/site.json) and open a parade page.
// To act broken: GET /mode/down (the inbox fails), /mode/busy (the sender limits trip), /mode/ok.
// Sightings are only taken on a parade's own date; GET /day/<YYYY-MM-DD> pretends it is that date
// (GET /day/off goes back to the real clock), so the sighting form can be tried on any day.
import { createServer } from "node:http";
import { handleReport } from "../worker/src/handle.mjs";
import { handleLive } from "../worker/src/live.mjs";
import { memoryStore } from "../worker/src/store.mjs";
import data from "../worker/src/parades.json" with { type: "json" };

const port = Number(process.argv[2] ?? 8787);
const origin = process.argv[3] ?? "http://localhost:4174";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("bad port");

const MODES = ["ok", "down", "busy"];
let mode = "ok";
let pretend = null; // a date, or null for the real clock
const counts = new Map();
const store = memoryStore();
const limiter = { limit: async () => ({ success: mode !== "busy" }) };
const env = {
  ALLOWED_ORIGIN: origin, INBOX_REPO: "nobody/nowhere", DAILY_CAP: "50", LIVE_DAILY_CAP: "5000", TURNSTILE_HOSTNAMES: "localhost",
  GITHUB_TOKEN: "not-a-token",
  SENDER_LIMIT: limiter, SIGHTING_LIMIT: limiter, PARKING_LIMIT: limiter,
  COUNTS: { get: async (k) => counts.get(k) ?? null, put: async (k, v) => { counts.set(k, v); } },
};
const fakeFetch = async (url, init) => {
  if (mode === "down") return new Response("{}", { status: 500 });
  const issue = JSON.parse(init.body);
  console.log(["--- would file ---", issue.title, issue.body, "---"].join("\n"));
  return new Response("{}", { status: 201 });
};
// A pretend day is noon in the page's time zone, close enough for a date check.
const clock = () => (pretend ? Date.parse(`${pretend}T18:00:00Z`) : Date.now());

createServer(async (req, res) => {
  const parts = (req.url ?? "").split("/");
  if (req.method === "GET" && parts[1] === "mode" && MODES.includes(parts[2])) {
    mode = parts[2];
    res.end(`mode ${mode}\n`);
    return;
  }
  if (req.method === "GET" && parts[1] === "day" && (parts[2] === "off" || /^\d{4}-\d{2}-\d{2}$/.test(parts[2] ?? ""))) {
    pretend = parts[2] === "off" ? null : parts[2];
    res.end(`day ${pretend ?? "real clock"}\n`);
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
  const out = live
    ? await handleLive(request, env, { store: mode === "down" ? null : store, data, now: clock })
    : await handleReport(request, env, { fetch: fakeFetch });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(out.status === 204 ? undefined : await out.text());
}).listen(port, "127.0.0.1", () => console.log(`fake backend on http://127.0.0.1:${port}/ for ${origin}`));
