// An update that goes wrong half way, in real Chrome: the phone has <before> saved, the server moves to <after>,
// and the signal goes while the new copy is arriving. The browser is closed and opened again with no signal, then
// with one. Also the plain update, with what it downloaded, and a first visit cut off the same way.
//   node scripts/ops/update-proof.mjs <before> <after> [--region=mississippi/coast] [--cuts=0.25,0.5,0.9] [--rtt=100] [--mbps=4]
// Both are build folders; --cuts= (empty) runs the plain update alone. Exit 1 when a phone is ever left with less than it had. Desktop Chrome, not a phone.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { launch, sleep, tap } from "../ci/chrome.mjs";
import { askScript } from "../ci/drill-lib.mjs";

const args = process.argv.slice(2);
const [beforeDir, afterDir] = args.filter((a) => !a.startsWith("--")).map((d) => resolve(d));
const opt = Object.fromEntries(args.filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")));
const region = opt.region ?? "mississippi/coast", rtt = Number(opt.rtt ?? 100), mbps = Number(opt.mbps ?? 4);
const cuts = (opt.cuts ?? "0.25,0.5,0.9").split(",").filter(Boolean).map(Number);
const versionOf = (dir) => JSON.parse(readFileSync(join(dir, "build.json"), "utf8")).version;
const before = { dir: beforeDir, version: versionOf(beforeDir) }, after = { dir: afterDir, version: versionOf(afterDir) };
if (before.version === after.version) { console.error("both builds are the same version"); process.exit(1); }

const TYPES = { ".html": "text/html", ".css": "text/css", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
const net = { root: before.dir, up: true, bytes: 0, files: [], cutAfter: Infinity, free: 0 };
const zipped = new Map();
const read = (file) => {
  if (!zipped.has(file)) { const raw = readFileSync(file); zipped.set(file, { raw, body: TYPES[extname(file)] ? gzipSync(raw) : raw, etag: `"${createHash("sha256").update(raw).digest("hex").slice(0, 32)}"` }); }
  return zipped.get(file);
};
const server = createServer(async (req, res) => {
  if (!net.up) return req.socket.destroy();
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = resolve(join(net.root, path.endsWith("/") ? `${path}index.html` : path));
  await sleep(rtt);
  if (!net.up) return req.socket.destroy();
  if (!file.startsWith(net.root + sep) || !existsSync(file)) return res.writeHead(404).end();
  const { body, etag } = read(file);
  const type = TYPES[extname(file)];
  const head = { "content-type": type ?? "application/octet-stream", etag, "cache-control": "no-cache", ...(type ? { "content-encoding": "gzip" } : {}) };
  if (req.headers["if-none-match"] === etag) return res.writeHead(304, head).end();
  // The line runs out part way through a file: that answer is cut, and nothing answers after it.
  const room = net.cutAfter - net.bytes;
  const part = room < body.length ? body.subarray(0, Math.max(0, room)) : body;
  net.free = Math.max(net.free, Date.now()) + (part.length * 8) / (mbps * 1000);
  net.bytes += part.length;
  await sleep(net.free - Date.now());
  res.writeHead(200, { ...head, "content-length": body.length });
  if (part.length < body.length) { res.write(part, () => { net.up = false; net.cut = path; server.closeAllConnections(); }); return; }
  net.files.push([path, body.length]);
  res.end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}/`;
const signal = (on, root = net.root) => { Object.assign(net, { up: on, root, bytes: 0, files: [], cutAfter: Infinity, cut: null }); if (!on) server.closeAllConnections(); };

const failures = [];
const check = (scene, what, ok, detail = "") => { console.log(`${ok ? "pass" : "FAIL"}  ${scene}: ${what}${detail ? ` (${detail})` : ""}`); if (!ok) failures.push(`${scene}: ${what}`); };
const LIST = `document.querySelectorAll('ol.parades li').length`;
const status = (tab) => tab.eval(askScript({ type: "pack-status" }, ["status"], 5000, "proof"));
const waiting = (tab) => tab.eval(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.waiting))`).catch(() => false);
const until = async (ask, ms) => { const end = Date.now() + ms; let v; do { v = await ask(); if (v) return v; await sleep(150); } while (Date.now() < end); return v; };
const visit = async (chrome, hash = "") => { const tab = await chrome.newTab(); await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); await tab.send("Page.navigate", { url: origin + hash }).catch(() => {}); return tab; };
// What a phone opened again shows, and which copy answers.
const reopen = async (profile, scene, want, { hash = `#/r/${region}`, saved = `region:` } = {}) => {
  const chrome = await launch({ profile });
  const tab = await visit(chrome, hash);
  const list = await tab.waitFor(LIST, 10000);
  const now = await status(tab).catch(() => null);
  check(scene, `the list opens on ${want}`, Boolean(list) && now?.version === want, `${list || 0} rows, version ${now?.version}`);
  if (saved) check(scene, "the saved region is still saved", Boolean(now?.saved.some((id) => id.startsWith(saved))), now?.saved.join(" "));
  const car = await tab.eval(`localStorage.getItem('mambo-parked')`);
  if (saved) check(scene, "the car is where it was", car === CAR);
  return { chrome, tab };
};
const CAR = JSON.stringify({ lat: 30.3955, lon: -88.89, at: "2027-01-02T18:00:00.000Z", note: "Blue gate" });

// A region picked with taps, in this design (a state, then its regions) and in the one before it (one list).
async function pick(tab) {
  const card = `a.region-pick[href*="/${region}"]`;
  await tab.eval(`location.hash = '#/regions'`);
  if (!(await tab.waitFor(`!!document.querySelector('${card}')`, 2500))) {
    await tab.waitFor(`!!document.querySelector('a[href="#/s/${region.split("/")[0]}"]')`, 10000);
    await tap(tab, `a[href="#/s/${region.split("/")[0]}"]`, true);
    await tab.waitFor(`!!document.querySelector('${card}')`, 10000);
  }
  await tap(tab, card, true);
  await sleep(500);
  await tab.eval(`location.hash = '#/r/${region}'`);
  return Boolean(await tab.waitFor(LIST, 15000));
}

// A phone with <before> saved, a region picked and a car pinned.
async function settled() {
  const profile = mkdtempSync(join(tmpdir(), "update-proof-"));
  signal(true, before.dir);
  const chrome = await launch({ profile });
  const tab = await visit(chrome);
  if (!(await pick(tab))) throw new Error("the region could not be picked");
  await until(async () => (await status(tab))?.saved.some((id) => id.startsWith("region:")), 20000);
  await tab.eval(`localStorage.setItem('mambo-parked', ${JSON.stringify(CAR)})`);
  await chrome.close({ keepProfile: true });
  return profile;
}

try {
  // 1. The plain update: what it downloads, and that the new copy opens with no signal.
  let profile = await settled();
  signal(true, after.dir);
  let { chrome, tab } = await reopen(profile, "Update", before.version);
  check("Update", "the new copy arrives beside the old one", await until(() => waiting(tab), 30000));
  const code = net.files.filter(([p]) => /\.m?js$/.test(p) && p !== "/sw.js").reduce((n, [, b]) => n + b, 0);
  const total = net.bytes;
  console.log(`      ${net.files.map(([p, b]) => `${p} ${(b / 1024).toFixed(1)}`).join(", ").slice(0, 600)}`);
  console.log(`      downloaded ${(total / 1024).toFixed(1)} KB in ${net.files.length} files, ${(code / 1024).toFixed(1)} KB of it page code`);
  await chrome.close({ keepProfile: true });
  signal(false);
  ({ chrome } = await reopen(profile, "Update, then no signal", after.version));
  await chrome.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });

  // 2. The same update cut off at a quarter, half and nine tenths of the way.
  for (const part of cuts) {
    const scene = `Update cut off at ${part * 100}%`;
    profile = await settled();
    signal(true, after.dir);
    net.cutAfter = Math.round(total * part);
    ({ chrome, tab } = await reopen(profile, `${scene}, page open`, before.version));
    await until(async () => net.cut, 20000);
    check(scene, "the signal went during a download", Boolean(net.cut), String(net.cut));
    await sleep(3500); // the worker's own tries run out
    check(scene, "no half copy is offered", !(await waiting(tab)));
    await chrome.close({ keepProfile: true });
    signal(false);
    ({ chrome } = await reopen(profile, `${scene}, reopened with no signal`, before.version));
    await chrome.close({ keepProfile: true });
    signal(true, after.dir);
    ({ chrome, tab } = await reopen(profile, `${scene}, signal back`, before.version));
    check(scene, "the update completes on the next visit", await until(() => waiting(tab), 30000), `${(net.bytes / 1024).toFixed(1)} KB more`);
    await chrome.close({ keepProfile: true });
    signal(false);
    ({ chrome } = await reopen(profile, `${scene}, then no signal`, after.version));
    await chrome.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }

  // 3. A first visit whose saving is cut off: nothing is claimed, and the next visit completes it.
  if (cuts.length) {
    const scene = "First visit cut off";
    profile = mkdtempSync(join(tmpdir(), "update-proof-"));
    signal(true, after.dir);
    chrome = await launch({ profile });
    tab = await visit(chrome, `#/r/${region}`);
    await tab.waitFor(LIST, 20000);
    signal(false);
    await sleep(3500);
    const active = await tab.eval(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.active))`).catch(() => false);
    console.log(`      saving had ${active ? "already finished" : "not finished"} when the signal went`);
    await chrome.close({ keepProfile: true });
    signal(true, after.dir);
    chrome = await launch({ profile });
    tab = await visit(chrome, "");
    check(scene, "the next visit saves the whole copy", await until(() => tab.eval(`navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.active))`).catch(() => false), 30000));
    check(scene, "and picks a region", await pick(tab));
    await until(async () => (await status(tab))?.saved.length, 20000);
    await tab.eval(`localStorage.setItem('mambo-parked', ${JSON.stringify(CAR)})`);
    await chrome.close({ keepProfile: true });
    signal(false);
    ({ chrome } = await reopen(profile, `${scene}, later with no signal`, after.version));
    await chrome.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
} finally {
  server.close();
  server.closeAllConnections();
}
console.log(failures.length ? `${failures.length} failed` : `all passed: ${before.version} to ${after.version}`);
process.exitCode = failures.length ? 1 : 0;
