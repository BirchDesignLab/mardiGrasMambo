// A stand-in for the report service, for trying the "Something wrong?" form on this machine.
// It runs the real worker code (worker/src/handle.mjs) with everything outside it faked:
// no issue is filed anywhere, the "issue" is printed here instead. Nothing leaves this machine.
//
// Usage: node scripts/serve-fake-reports.mjs [port] [page origin]
//   default port 8787, default page origin http://localhost:4174
// Then set "corrections" to http://127.0.0.1:8787/ in dist/data/site.json (not in data/site.json)
// and open a parade's "Something wrong?" link.
// To act broken: GET /mode/down (the inbox fails), /mode/busy (the sender limit trips), /mode/ok.
import { createServer } from "node:http";
import { handleReport } from "../worker/src/handle.mjs";

const port = Number(process.argv[2] ?? 8787);
const origin = process.argv[3] ?? "http://localhost:4174";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("bad port");

const MODES = ["ok", "down", "busy"];
let mode = "ok";
const counts = new Map();
const env = {
  ALLOWED_ORIGIN: origin, INBOX_REPO: "nobody/nowhere", DAILY_CAP: "50", TURNSTILE_HOSTNAMES: "localhost",
  GITHUB_TOKEN: "not-a-token",
  SENDER_LIMIT: { limit: async () => ({ success: mode !== "busy" }) },
  COUNTS: { get: async (k) => counts.get(k) ?? null, put: async (k, v) => { counts.set(k, v); } },
};
const fakeFetch = async (url, init) => {
  if (mode === "down") return new Response("{}", { status: 500 });
  const issue = JSON.parse(init.body);
  console.log(["--- would file ---", issue.title, issue.body, "---"].join("\n"));
  return new Response("{}", { status: 201 });
};

createServer(async (req, res) => {
  const parts = (req.url ?? "").split("/");
  if (req.method === "GET" && parts[1] === "mode" && MODES.includes(parts[2])) {
    mode = parts[2];
    res.end(`mode ${mode}\n`);
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
  const out = await handleReport(request, env, { fetch: fakeFetch });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(out.status === 204 ? undefined : await out.text());
}).listen(port, "127.0.0.1", () => console.log(`fake report service on http://127.0.0.1:${port}/ for ${origin}`));
