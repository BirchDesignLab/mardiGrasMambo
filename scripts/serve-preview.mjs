// Serves out/route-preview.html on this machine only, so the route preview's map can load.
// Build the page first: node scripts/preview-routes.mjs
// Run: node scripts/serve-preview.mjs   then open http://localhost:4173/
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const page = new URL("../out/route-preview.html", import.meta.url);
const port = Number(process.env.PORT ?? 4173);

createServer((req, res) => {
  if (req.url !== "/" && req.url !== "/index.html") {
    res.writeHead(404).end("not found");
    return;
  }
  try {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(readFileSync(page));
  } catch {
    res.writeHead(500).end("run node scripts/preview-routes.mjs first");
  }
}).listen(port, "127.0.0.1", () => console.log(`route preview at http://localhost:${port}/`));
