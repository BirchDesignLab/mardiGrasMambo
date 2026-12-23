// A first visit on a crowded network, measured: how long until the list shows, until the page is saved for no
// signal, and what it cost. A local server stands in for the network: every answer waits one round trip, all
// share one line's speed, and some are cut off half way (the same files each run, from the seed). It sends the
// live site's caching headers over HTTP/2, as the live site does, with a throwaway certificate (needs openssl;
// --h2=0 uses HTTP/1.1, six requests at a time). Read the numbers against each other, not as a phone's.
//   node scripts/ops/weak-signal.mjs <build folder> [--rtt=600] [--mbps=1] [--drop=0] [--seed=1] [--wait=60] [--h2=1]
import { X509Certificate, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createSecureServer } from "node:http2";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { launch, sleep } from "../ci/chrome.mjs";

const [dir, ...rest] = process.argv.slice(2);
const opt = { rtt: 600, mbps: 1, drop: 0, seed: 1, wait: 60, h2: 1 };
for (const a of rest) {
  const [, name, value] = a.match(/^--(\w+)=([\d.]+)$/) ?? [];
  if (!(name in opt)) { console.error(`unknown option ${a}`); process.exit(1); }
  opt[name] = Number(value);
}
const root = resolve(dir ?? "dist");
if (!existsSync(join(root, "build.json"))) { console.error(`${root} is not a build`); process.exit(1); }

const TYPES = { ".html": "text/html", ".css": "text/css", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
const chance = (key) => createHash("sha256").update(`${opt.seed}:${key}`).digest().readUInt32BE() / 2 ** 32;
const count = { requests: 0, bytes: 0, cut: 0, same: 0 };
const asked = new Map();
let free = 0; // when the line is next idle
let up = true;
function certificate() {
  const at = mkdtempSync(join(tmpdir(), "weak-signal-"));
  const r = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", "key.pem", "-out", "cert.pem"], { cwd: at, encoding: "utf8" });
  if (r.status !== 0) { console.error(`openssl: ${r.error?.message ?? r.stderr}`); process.exit(1); }
  const pair = { key: readFileSync(join(at, "key.pem")), cert: readFileSync(join(at, "cert.pem")) };
  rmSync(at, { recursive: true, force: true });
  return pair;
}
const sessions = new Set();
const answer = async (req, res) => {
  if (!up) { req.socket.destroy(); return; }
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = resolve(join(root, path.endsWith("/") ? `${path}index.html` : path));
  count.requests++;
  const nth = (asked.get(path) ?? 0) + 1;
  asked.set(path, nth);
  await sleep(opt.rtt);
  if (!file.startsWith(root + sep) || !existsSync(file)) { res.writeHead(404).end(); return; }
  const raw = readFileSync(file);
  const type = TYPES[extname(file)];
  const body = type ? gzipSync(raw) : raw;
  const etag = `"${createHash("sha256").update(raw).digest("hex").slice(0, 32)}"`;
  const head = { "content-type": type ?? "application/octet-stream", etag, "cache-control": path.startsWith("/map/g/") ? "public, max-age=31536000, immutable" : "no-cache", ...(type ? { "content-encoding": "gzip" } : {}) };
  if (req.headers["if-none-match"] === etag) { count.same++; res.writeHead(304, head).end(); return; }
  const cut = opt.drop > 0 && path !== "/" && chance(`${path}#${nth}`) < opt.drop;
  const part = cut ? body.subarray(0, body.length >> 1) : body;
  const now = Date.now();
  free = Math.max(free, now) + (part.length * 8) / (opt.mbps * 1000);
  await sleep(free - now);
  count.bytes += part.length;
  res.writeHead(200, { ...head, "content-length": body.length });
  if (cut) { count.cut++; res.write(part, () => (res.stream ?? res).destroy(opt.h2 ? new Error("cut") : undefined)); } else res.end(body);
};
// Trusted by its key, not by ignoring errors: a browser that ignores a certificate error keeps nothing in its cache.
const pair = opt.h2 ? certificate() : null;
const spki = pair && createHash("sha256").update(new X509Certificate(pair.cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");
const server = pair ? createSecureServer(pair, answer) : createServer(answer);
server.on("session", (s) => { sessions.add(s); s.on("error", () => {}); });
server.on("stream", (s) => s.on("error", () => {}));
const hangUp = () => { for (const s of sessions) s.destroy(); server.closeAllConnections?.(); };
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http${opt.h2 ? "s" : ""}://127.0.0.1:${server.address().port}/`;

const chrome = await launch({ flags: pair ? [`--ignore-certificate-errors-spki-list=${spki}`] : [] });
try {
  const tab = await chrome.newTab();
  await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  const start = Date.now();
  const secs = () => ((Date.now() - start) / 1000).toFixed(1);
  tab.send("Page.navigate", { url: `${origin}#/r/mississippi/coast` }).catch(() => {});
  const left = () => Math.max(1000, opt.wait * 1000 - (Date.now() - start));
  const words = await tab.waitFor(`document.getElementById('app')?.innerText.trim().slice(0, 80)`, left());
  const wordsAt = secs();
  const list = await tab.waitFor(`document.querySelectorAll('ol.parades li').length`, left());
  const listAt = secs();
  const atList = { ...count };
  const saved = await tab.waitFor(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.active))`, left());
  const savedAt = secs();
  console.log(JSON.stringify(opt));
  console.log(`first words   ${words ? `${wordsAt} s  "${words.replace(/\s+/g, " ")}"` : "none"}`);
  console.log(`list          ${list ? `${listAt} s` : `not in ${opt.wait} s`}, ${atList.requests} requests, ${(atList.bytes / 1024).toFixed(0)} KB`);
  console.log(`saved         ${saved ? `${savedAt} s` : `not in ${opt.wait} s`}, ${count.requests} requests, ${(count.bytes / 1024).toFixed(0)} KB, ${count.same} unchanged, ${count.cut} cut off`);
  up = false;
  hangUp();
  await tab.send("Page.reload", {}).catch(() => {});
  await sleep(300);
  const offline = await tab.waitFor(`document.querySelector('ol.parades li') ? 'the list' : document.querySelector('#app')?.innerText.trim().slice(0, 80)`, 8000);
  console.log(`then no signal, reload: ${offline ? offline.replace(/\s+/g, " ") : "a blank page"}`);
} finally {
  await chrome.close();
  server.close();
  hangUp();
}
