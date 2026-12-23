// Serves dist/ on this machine only (127.0.0.1).
// Build first: npm run build
// Run: npm run serve   (or node scripts/serve-site.mjs 4180)   then open http://localhost:4174/
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const port = Number(process.argv[2] ?? 4174);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`not a port number: ${process.argv[2]}`);
  process.exit(1);
}
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ics": "text/calendar; charset=utf-8",
};

createServer((req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400).end("bad request");
    return;
  }
  if (rel.endsWith("/")) rel += "index.html";
  const file = resolve(join(dist, rel));
  if (file !== dist && !file.startsWith(dist + sep)) {
    res.writeHead(404).end("not found");
    return;
  }
  try {
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    let page = "not found";
    try { page = readFileSync(join(dist, "404.html")); } catch { /* a build without one */ }
    res.writeHead(404, { "content-type": "text/html" }).end(page);
  }
}).listen(port, "127.0.0.1", () => console.log(`serving dist/ at http://localhost:${port}/`));
