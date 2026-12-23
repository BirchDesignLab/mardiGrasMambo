// CI: the live parade-day features on real (headless) Chrome, on a faked parade day.
//
// The built site is served with the backend address set (only in what this script serves; dist/
// is not changed), next to the real worker code with in-memory storage (scripts/serve-fake-backend.mjs).
// Both clocks are moved to the Gulf Coast Carnival Association parade's date in Biloxi, and the phone
// is placed on its route. Then, on that parade's page, it checks what a person would see:
//
// 1. No backend set: the buttons, and the note that the sighting stays on the phone.
// 2. The day before: no buttons. On the day, before the window: the "from 90 minutes before the start" line.
//    Polling: inside the window, a closed answer stops polling only after an open answer has come;
//    until then the page asks about once in 10 minutes.
// 3. One other report: "1 report, not confirmed", muted.
// 4. A second agreeing report: "2 reports".
// 5. Your own tap: sent; the crowd line leaves you out.
// 6. Parking: your report shows as yours; a second agreeing one shows "2 reports: full"; 31 minutes on, gone.
// 7. Status: posted with the fake's admin key; the banner on the parade page with source and age, the
//    chip on the list and Today screens, read from the fake's own /v1/status; a cancelled status takes
//    the sighting buttons away.
// 8. Hold: "Live reports are paused for this parade."
// 9. Resting: the resting words; the rest of the page works.
// 10. Late sighting: tapped with no signal, sent 5 minutes later with its age; after 25 minutes not sent.
// 11. Focus: "Send it by text" keeps the focus through a local refresh.
// 12. Wire capture: every request the page makes to any host, checked against lib/wire.mjs.
// 13. About: the line on screen is the generated privacy line.
// 14. With the map in the build: readings and parking reach the map at once. Skipped without it.
// Also: a scanned key link opens the admin screen and leaves the address; and the clock: a page left
// open moves to the next day at midnight and on resume, and a newer version shows the update bar.
//
// Build first: npm run build (MAMBO_FLAGS picks the flags, as for the build)
//   node scripts/ci/live.mjs            (CHROME=path to pick the browser)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { addDays } from "../../lib/calendars/dates.mjs";
import { runs } from "../../lib/occurrences.mjs";
import { flat, readModel } from "../../lib/data-files.mjs";
import { outsideHosts, privacyLine } from "../../lib/wire.mjs";
import { CALLS } from "../../lib/wire-admin.mjs";
import { pickPlace, launch, sleep, tap } from "./chrome.mjs";
import { publish } from "./publish.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = resolve(root, "dist");
const PARADE = "gcca";
const SEASON = "2027";
// The parade's own date from the data, so a date the weekly update moves cannot break this check.
const SERIES = flat(readModel(root)).events.find((e) => e.id === PARADE);
const RUN = runs(SERIES, SEASON)[0];
const DATE = RUN.date;
const O = RUN.key;
const ON_ROUTE = { latitude: 30.39716, longitude: -88.88715, accuracy: 8 };
const CELL = `${ON_ROUTE.latitude.toFixed(3)},${ON_ROUTE.longitude.toFixed(3)}`;
const PHONE = { w: 390, h: 844, dpr: 3 };
const MIN = 60000;
const build = JSON.parse(readFileSync(join(dist, "build.json"), "utf8"));
const edition = JSON.parse(readFileSync(join(dist, "data", "edition.json"), "utf8"));
const hasMap = Object.keys(build.packs ?? {}).some((id) => id.startsWith("map:"));
const FLAGS = build.flags ?? {};
const BOT_CHECK = Boolean(edition.turnstileSiteKey);
const flagsOn = Object.keys(FLAGS).filter((f) => FLAGS[f] === true);

// ---- the page server: dist/ as built, with "live" set to whatever this run needs ----
let liveAddress = null;
let servedVersion = null; // when set, build.json answers with this version (the clock)
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".svg": "image/svg+xml" };
const page = createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch { res.writeHead(400).end(); return; }
  if (rel.endsWith("/")) rel += "index.html";
  const headers = (file) => ({ "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  if (rel === "/data/edition.json") {
    res.writeHead(200, headers(rel)).end(servedEdition());
    return;
  }
  if (rel === "/build.json") {
    res.writeHead(200, headers(rel)).end(servedBuild());
    return;
  }
  // A newer version is a newer worker too: the update bar shows only once one is installed and waiting.
  if (rel === "/sw.js" && servedVersion !== null) {
    // The worker may be minified (`const VERSION="...",PREFIX=...`), so the quoted version itself is swapped.
    // A worker that does not carry it would never change, and the check below would fail for the wrong reason.
    const text = readFileSync(join(dist, "sw.js"), "utf8");
    if (!text.includes(JSON.stringify(build.version))) throw new Error(`live: sw.js does not carry the version ${build.version}`);
    const sw = text.replace(JSON.stringify(build.version), JSON.stringify(servedVersion));
    res.writeHead(200, headers(rel)).end(sw);
    return;
  }
  const file = resolve(join(dist, rel));
  if (!file.startsWith(dist + sep)) { res.writeHead(404).end(); return; }
  try { const body = readFileSync(file); res.writeHead(200, headers(file)).end(body); } catch { res.writeHead(404).end(); }
});
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));
const freePort = async () => { const s = createServer(); const p = await listen(s); await new Promise((r) => s.close(r)); return p; };

// The edition as served, and a build.json whose entry for it matches: the worker hash-checks every
// core file at install, so an edited edition.json under the built hash would stop the install.
function servedEdition() {
  return JSON.stringify({ ...edition, live: liveAddress });
}
function servedBuild() {
  const text = servedEdition();
  const entry = ["data/edition.json", createHash("sha256").update(text).digest("hex").slice(0, 32), Buffer.byteLength(text)];
  const core = { ...build.packs.core, files: build.packs.core.files.map((f) => (f[0] === entry[0] ? entry : f)) };
  return JSON.stringify({ ...build, version: servedVersion ?? build.version, packs: { ...build.packs, core } });
}

const checks = []; // { area, what, ok, note }
const check = (area, what, ok, note = "") => { checks.push({ area, what, ok: Boolean(ok), note }); return Boolean(ok); };
const skip = (area, what, note) => checks.push({ area, what, ok: null, note });

// ---- the wire: what a request to the backend may carry ----
const pathPattern = (path) => new RegExp(`^${path.replace(/<[^>]+>/g, "[^/]+")}$`);
const CALL_LIST = Object.entries(CALLS).map(([name, call]) => ({ name, call, re: pathPattern(call.path) }));

// The problem with one request the page made, or null. `ours` is the page's origin, `fake` the backend's.
function wireProblem(req, { ours, fake }) {
  let url;
  try { url = new URL(req.url); } catch { return `an address that does not parse: ${req.url}`; }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  if (url.origin === ours) return null;
  if (url.origin !== fake) return outsideHosts({ botCheck: BOT_CHECK }).includes(url.origin) ? null : `${req.method} to ${url.host}, a host the wire does not list`;
  const matches = CALL_LIST.filter((c) => c.re.test(url.pathname));
  if (req.method === "OPTIONS") return matches.length ? null : `OPTIONS ${url.pathname}, no call of the wire`;
  const hit = matches.find((c) => c.call.method === req.method);
  if (!hit) return `${req.method} ${url.pathname}, no call of the wire`;
  for (const name of url.searchParams.keys()) {
    if (!Object.hasOwn(hit.call.query ?? {}, name)) return `${hit.name}: the field ${name} in the address is not declared`;
  }
  if (req.postData === null || hit.call.bytes) return null;
  let body;
  try { body = JSON.parse(req.postData); } catch { return `${hit.name}: a body that is not JSON`; }
  if (!hit.call.body || body === null || typeof body !== "object" || Array.isArray(body)) return `${hit.name}: a body the call does not declare`;
  for (const name of Object.keys(body)) {
    if (!Object.hasOwn(hit.call.body, name)) return `${hit.name}: the body field ${name} is not declared`;
  }
  return null;
}

let backend = null;
let chrome = null;
try {
  const pagePort = await listen(page);
  const BASE = `http://localhost:${pagePort}/`;
  const ORIGIN = BASE.slice(0, -1);
  const backPort = await freePort();
  const LIVE = `http://127.0.0.1:${backPort}`;
  backend = spawn(process.execPath, ["scripts/serve-fake-backend.mjs", String(backPort), ORIGIN], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  // The fake prints an owner key for this run only; the admin calls below use it.
  const KEY = await new Promise((ok, no) => {
    let out = "";
    backend.stdout.on("data", (d) => {
      out += String(d);
      const key = /admin key for this run: (\S+)/.exec(out)?.[1];
      if (key) ok(key);
    });
    backend.on("exit", (code) => no(new Error(`backend exited (${code})`)));
    setTimeout(() => no(new Error("backend did not start")), 8000);
  });
  const back = async (path, body) => {
    const res = await fetch(`${LIVE}${path}`, body ? { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) } : {});
    return { status: res.status, text: await res.text() };
  };
  // An admin call as a script makes it: the key, no origin.
  const admin = async (method, path, body) => {
    const headers = { authorization: `Bearer ${KEY}`, ...(body ? { "content-type": "application/json" } : {}) };
    const res = await fetch(`${LIVE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, text: await res.text() };
  };

  chrome = await launch();
  const tab = await chrome.newTab();
  // Every request the page makes, to any host, for the whole run.
  const captured = [];
  const byId = new Map();
  tab.on("Network.requestWillBeSent", (p) => {
    const req = { method: p.request.method, url: p.request.url, postData: p.request.postData ?? null, status: null };
    captured.push(req);
    byId.set(p.requestId, req);
    if (p.request.hasPostData && req.postData === null) {
      tab.send("Network.getRequestPostData", { requestId: p.requestId }).then((r) => { req.postData = r.postData; }, () => { req.postData = "(not readable)"; });
    }
  });
  tab.on("Network.responseReceived", (p) => { const req = byId.get(p.requestId); if (req) req.status = p.response.status; });
  const sent = (path, from = 0) => captured.slice(from).filter((c) => c.method !== "OPTIONS" && c.url.startsWith(`${LIVE}${path}`));

  await tab.send("Emulation.setDeviceMetricsOverride", { width: PHONE.w, height: PHONE.h, deviceScaleFactor: PHONE.dpr, mobile: true });
  await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  // Every load fetches the files this script serves: no saved copy to answer with an older config.
  await tab.send("Network.setBypassServiceWorker", { bypass: true });
  await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: ORIGIN }).catch(() => {});
  await tab.send("Emulation.setGeolocationOverride", ON_ROUTE);

  // The page's clock: Date and Date.now moved to `local` (Central time) before the app runs, still ticking.
  let clockScript = null;
  const setClock = async (local) => {
    const offset = Date.parse(`${local}${/T\d\d:\d\d$/.test(local) ? ":00" : ""}-06:00`) - Date.now();
    if (clockScript) await tab.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: clockScript });
    ({ identifier: clockScript } = await tab.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => { const R = Date; globalThis.__mamboClockOffset = ${offset};
        class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + globalThis.__mamboClockOffset); } static now() { return R.now() + globalThis.__mamboClockOffset; } }
        globalThis.Date = D; })();`,
    }));
  };
  const both = async (local) => { await setClock(local); await back(`/day/${local}`); };
  // Moves the open page's clock on, as if `minutes` passed; the next load starts from setClock again.
  const later = (minutes) => tab.eval(`globalThis.__mamboClockOffset += ${minutes * MIN}`);
  const resume = () => tab.eval(`document.dispatchEvent(new Event("visibilitychange"))`);
  const network = (offline) => tab.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  let loads = 0;
  const open = async () => {
    // A new query each time makes a fresh document, so the clock script runs again; a hash change would not.
    await tab.send("Page.navigate", { url: `${BASE}?load=${++loads}#/p/${PARADE}` });
    return tab.waitFor(`document.querySelector('article.parade h1')?.textContent`, 15000);
  };
  const go = async (hash, ready) => {
    await tab.send("Page.navigate", { url: `${BASE}?load=${++loads}${hash}` });
    return tab.waitFor(ready, 15000);
  };
  const text = (sel) => tab.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ').trim() ?? ''`);
  const waitText = (sel, re, ms = 10000) => tab.waitFor(`(() => { const t = document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ') ?? ''; return ${re}.test(t) && t.trim(); })()`, ms);
  const buttons = () => tab.eval(`({ sight: document.querySelectorAll('[data-action="see-front"], [data-action="see-end"]').length, park: document.querySelectorAll('[data-action="park-report"]').length })`);
  const status = (re, ms = 10000) => waitText("#status", re, ms);
  // Cutting the network while the map is still starting makes its worker fail to load: wait for a
  // reading on the map (drawn only after the map's load event) first. Without one this only waits.
  const mapSettled = () => (hasMap ? tab.waitFor(`(() => { const host = document.querySelector('[data-map-host]'); host?.scrollIntoView({ block: 'center' }); return !!host?.querySelector('[data-base="streets"] .c-sight'); })()`, 15000) : true);
  const LIST = "[data-sightings-list]";
  const PARK = "[data-park-list]";

  // 1. No backend set: the buttons, and the sighting stays on this phone.
  liveAddress = null;
  await both(`${DATE}T13:30`);
  {
    const A = "No backend set";
    const h1 = await open();
    check(A, "parade page opens", h1, h1 || "no heading");
    const b = await buttons();
    check(A, "sighting buttons show on the parade's date", b.sight === 2, `${b.sight} found`);
    check(A, "no parking report buttons without a backend", b.park === 0, `${b.park} found`);
    const note = await text("section.sightings .note");
    check(A, "note says the sighting stays on this phone", /stays on this phone unless you send it by text/.test(note), note);
    check(A, "nothing is asked of any backend", sent("/").length === 0, `${sent("/").length} request(s)`);
  }

  // 2. The day before, and the day itself before the window, backend set.
  liveAddress = LIVE;
  await both(`${addDays(DATE, -1)}T13:30`);
  {
    const A = "Before the window";
    await open();
    await sleep(1500);
    const b = await buttons();
    check(A, "no sighting buttons the day before", b.sight === 0, `${b.sight} found`);
    check(A, "no parking report buttons the day before", b.park === 0, `${b.park} found`);
    await both(`${DATE}T10:00`);
    await open();
    const line = await waitText(LIST, /from 90 minutes before the start/);
    check(A, "on the day, before the window: the from 90 minutes before the start line", line, line || await text(LIST));
  }

  // Polling, inside the window: a closed answer ends polling only once an open answer has come.
  {
    const A = "Polling";
    const reads = (from) => sent("/v1/live?", from).length;
    // Waits for the nth read to be answered: a read still in flight would take the next clock move.
    const answered = (from) => sent("/v1/live?", from).filter((c) => c.status !== null).length;
    const readsReach = async (from, n, ms = 5000) => {
      const until = Date.now() + ms;
      while (Date.now() < until && answered(from) < n) await sleep(100);
      await sleep(200); // the page takes the answer in before it is asked again
      return reads(from);
    };
    // The page is inside the window; the backend's clock is still on the day before, so it answers closed.
    await setClock(`${DATE}T13:30`);
    await back(`/day/${addDays(DATE, -1)}T13:30`);
    const from = captured.length;
    await open();
    await readsReach(from, 1);
    await sleep(3000);
    check(A, "a closed answer before any open one: one read on open, no more", reads(from) === 1, `${reads(from)} read(s)`);
    await later(5);
    await resume();
    await sleep(1500);
    check(A, "5 minutes on, still one read: about one in 10 minutes until an open answer", reads(from) === 1, `${reads(from)} read(s)`);
    await later(7);
    await resume();
    check(A, "12 minutes on, it reads again: that closed answer did not stop polling", await readsReach(from, 2) === 2, `${reads(from)} read(s)`);
    await back(`/day/${DATE}T13:45`);
    await later(12);
    await resume();
    check(A, "the backend's window opens: the next read gets an open answer", await readsReach(from, 3) === 3, `${reads(from)} read(s)`);
    await back(`/day/${DATE}T19:30`);
    await later(12);
    await resume();
    check(A, "past the backend's window: a closed answer after an open one", await readsReach(from, 4) === 4, `${reads(from)} read(s)`);
    await later(12);
    await resume();
    await sleep(2000);
    check(A, "after that, polling has stopped: no read 12 minutes on", reads(from) === 4, `${reads(from)} read(s)`);
  }

  // A hidden page does not ask the backend. Timers are shortened so a page that kept polling would show it.
  {
    const A = "Hidden page";
    await setClock(`${DATE}T13:45`);
    await back(`/day/${DATE}T13:45`);
    const from = captured.length;
    await open();
    const until = Date.now() + 5000;
    while (Date.now() < until && !sent("/v1/live?", from).some((c) => c.status !== null)) await sleep(100);
    await tab.eval(`(() => { const real = globalThis.setTimeout; globalThis.setTimeout = (fn, ms, ...a) => real(fn, ms >= 5000 ? 300 : ms, ...a); })()`);
    await later(12);
    await resume();
    // Wait for the third read to be asked, not for a fixed time.
    for (const until = Date.now() + 10000; Date.now() < until && sent("/v1/live?", from).length < 3; await sleep(100));
    const seen = sent("/v1/live?", from).length;
    check(A, "visible, with timers shortened: it keeps reading", seen >= 3, `${seen} read(s)`);
    await tab.eval(`Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true })`);
    await resume();
    // A read already in flight may land: wait until every read asked has been answered.
    for (const until = Date.now() + 5000; Date.now() < until && sent("/v1/live?", from).some((c) => c.status === null); await sleep(100));
    const atHide = sent("/v1/live?", from).length;
    await later(12);
    await sleep(3000); // an absence has no event to wait for: 3 s is ten of the shortened 300 ms timers
    const after = sent("/v1/live?", from).length;
    check(A, "hidden: no further read reaches the backend", after === atHide, `${after - atHide} new read(s)`);
    await tab.eval(`delete document.visibilityState`);
  }

  // 3 to 5. The parade's date in the window: other people's reports, then your own.
  await both(`${DATE}T13:30`);
  {
    const A = "Sightings";
    const one = await back("/v1/sighting", { o: O, what: "front", miles: 0.9 });
    check(A, "seeded one other report at 0.9 miles", one.status === 201, `${one.status} ${one.text}`);
    await open();
    const b = await buttons();
    check(A, "sighting and parking buttons show", b.sight === 2 && b.park === 2, `${b.sight} sighting, ${b.park} parking`);
    const note = await text("section.sightings .note");
    check(A, "note says what is sent", /Only how far along the route you are goes to the sightings service/.test(note), note);
    const single = await waitText(LIST, /1 report, not confirmed/);
    check(A, "one other report: 1 report, not confirmed", single, single || await text(LIST));
    check(A, "and it is muted", await tab.eval(`!!document.querySelector('${LIST} li.note')`), await tab.eval(`document.querySelector('${LIST} li')?.className ?? 'no item'`));

    const two = await back("/v1/sighting", { o: O, what: "front", miles: 1.0 });
    check(A, "seeded a second agreeing report at 1.0 miles", two.status === 201, `${two.status} ${two.text}`);
    await open();
    const crowd = await waitText(LIST, /2 reports: front/);
    check(A, "a second agreeing report: 2 reports", crowd, crowd || await text(LIST));
    if (hasMap) {
      const marks = await tab.waitFor(`document.querySelectorAll('.c-sight').length >= 1 && document.querySelectorAll('.c-sight').length`, 15000);
      check("Map", "the crowd's reading is on the map once it loads", marks, marks ? `${marks} mark(s)` : await text("[data-map-host]") || "no marks");
    }

    const before = captured.length;
    await tap(tab, '[data-action="see-front"]', true);
    const said = await status(/sent to the sightings service/);
    check(A, "your tap: the status line says it was sent", said, said || await text("#status"));
    const post = sent("/v1/sighting", before)[0];
    check(A, "your tap sent one sighting, and the backend took it", post?.status === 201, post ? `${post.status} ${post.postData}` : "nothing sent");
    // The page asks again once yours is sent: 3 on the backend, yours left out.
    const others = await waitText(LIST, /2 reports: front/, 8000);
    check(A, "the crowd line leaves you out: still 2 reports, not 3", others && !/3 reports/.test(others), others || await text(LIST));
    const yours = await waitText(LIST, /You saw/, 2000);
    check(A, "your own shows as You saw", yours, yours || await text(LIST));
    if (hasMap) {
      const marks = await tab.waitFor(`document.querySelectorAll('.c-sight').length >= 2 && document.querySelectorAll('.c-sight').length`, 3000);
      check("Map", "your reading reaches the map at once, not at the 30 s tick", marks, marks ? `${marks} marks` : `${await tab.eval(`document.querySelectorAll('.c-sight').length`)} mark(s)`);
    }
  }

  // 6. Parking: yours, then a second agreeing one, then 31 minutes on.
  {
    const A = "Parking";
    await tap(tab, '[data-action="park-report"][data-state="full"]', true);
    const mine = await waitText(PARK, /Your report: full/);
    check(A, "your report shows as yours", mine, mine || await text(PARK));
    if (hasMap) {
      const dot = await tab.waitFor(`document.querySelectorAll('.c-full').length`, 3000);
      check("Map", "your parking report reaches the map at once", dot, `${dot || 0} dot(s)`);
    }
    const other = await back("/v1/parking", { o: O, cell: CELL, state: "full" });
    check(A, "seeded a second agreeing report in the same cell", other.status === 201, `${other.status} ${other.text}`);
    await open();
    const agreed = await waitText(PARK, /2 reports: full/);
    check(A, "two agreeing: 2 reports: full", agreed, agreed || await text(PARK));

    await mapSettled();
    await network(true);
    await tab.waitFor(`navigator.onLine === false`, 3000);
    // The page says these words in the click itself (site/live.mjs reportParkingHere), on #status, which
    // sits outside the re-rendered page, so an empty line means the touch reached no button: a slow runner
    // can still be laying out the map. That one case is tapped again; any other words still fail.
    const PARK_OFF = '[data-action="park-report"][data-state="full"]';
    await tap(tab, PARK_OFF, true);
    let nosignal = await status(/No signal, so the report was not sent\./, 4000);
    if (!nosignal && !(await text("#status"))) {
      await tap(tab, PARK_OFF, true);
      nosignal = await status(/No signal, so the report was not sent\./, 4000);
    }
    check(A, "with no signal: No signal, so the report was not sent.", nosignal, nosignal || await text("#status") || "the status line stayed empty after two taps");
    await network(false);

    await both(`${DATE}T14:05`);
    await open();
    const gone = await waitText(PARK, /None yet\./);
    check(A, "31+ minutes on: None yet.", gone, gone || await text(PARK));
  }

  // 7. Status, posted with the fake's key: the banner here, the chip on the list and Today.
  {
    const A = "Status";
    const LINE = /Delayed\. "Floats are late\." From City of Biloxi, (just now|\d+ minutes ago)\./;
    const posted = await admin("POST", "/v1/admin/status", { o: O, state: "delayed", note: "Floats are late.", source: { name: "City of Biloxi", url: "https://www.biloxi.ms.us/" } });
    check(A, "POST /v1/admin/status with the fake's key", posted.status < 300, `${posted.status} ${posted.text}`);
    // Two minutes on: past the status read's 60 second edge cache.
    await both(`${DATE}T14:07`);
    const from = captured.length;
    await open();
    const banner = await waitText("[data-status-banner]", LINE);
    check(A, "parade page: the banner shows the words, source and age", banner, banner || await text("[data-status-banner]") || "no banner");
    check(A, "the banner links the source", await tab.eval(`!!document.querySelector('[data-status-banner] a[href="https://www.biloxi.ms.us/"]')`));
    check(A, "a delayed run still has its sighting buttons", (await buttons()).sight === 2);
    const asked = sent("/v1/status?", from).map((c) => new URL(c.url).search);
    check(A, "the page asks the fake's own /v1/status for the region and the date", asked.includes(`?region=${SERIES.region}&date=${DATE}`), asked.join(", ") || "no ask");

    const slug = JSON.parse(readFileSync(join(dist, "data", "regions.json"), "utf8")).regions.find((r) => r.id === SERIES.region).path;
    const row = `a[href="#/p/${PARADE}"]`;
    await go(`#/r/${slug}`, `!!document.querySelector(${JSON.stringify(row)})`);
    const ticket = `li:has(${row})`;
    const chip = await waitText(`${ticket} .timing`, /Delayed/);
    const from2 = await waitText(`${ticket} .live-status`, /From City of Biloxi/);
    check(A, "list: the row carries the Delayed chip and its source", chip && from2, `${chip || "no chip"}; ${from2 || "no source"}`);
    // Today shows the home region, which only a tap in the picker sets.
    await pickPlace(tab, slug);
    await go("#/today", `!!document.querySelector('section.today')`);
    const today = await waitText(`section.today ${ticket} .timing`, /Delayed/);
    check(A, "Today: the row carries the Delayed chip", today, today || await text(`section.today ${row}`) || "no row");

    const cancelled = await admin("POST", "/v1/admin/status", { o: O, state: "cancelled", source: { name: "City of Biloxi" } });
    check(A, "a cancelled status is posted", cancelled.status < 300, `${cancelled.status} ${cancelled.text}`);
    await both(`${DATE}T14:09`);
    await open();
    const gone = await waitText("[data-status-banner]", /^Canceled\. From City of Biloxi/);
    check(A, "a cancelled status replaces the banner", gone, gone || await text("[data-status-banner]"));
    check(A, "a cancelled run has no sighting buttons", (await buttons()).sight === 0, `${(await buttons()).sight} found`);
    const cleared = await admin("DELETE", `/v1/admin/status/${encodeURIComponent(O)}`);
    check(A, "the status is cleared", cleared.status < 300, `${cleared.status} ${cleared.text}`);
    await both(`${DATE}T14:11`);
  }

  // 8. Hold: live reports paused for this parade.
  {
    const A = "Hold";
    const held = await admin("POST", "/v1/admin/hold", { target: O, kinds: "all", hours: 1 });
    check(A, "POST /v1/admin/hold on the occurrence", held.status < 300, `${held.status} ${held.text}`);
    await open();
    const paused = await waitText(LIST, /Live reports are paused for this parade\./);
    check(A, "the page says: Live reports are paused for this parade.", paused, paused || await text(LIST));
    const lifted = await admin("DELETE", `/v1/admin/hold/${encodeURIComponent(O)}`);
    check(A, "the hold is lifted", lifted.status < 300, `${lifted.status} ${lifted.text}`);
  }

  // 9. Resting: every store call fails; the rest of the page works.
  {
    const A = "Resting";
    await back("/mode/resting");
    tab.errors.length = 0;
    const h1 = await open();
    const words = await waitText(LIST, /Live reports are resting\. Everything else on this page works\./);
    check(A, "the resting words show", words, words || await text(LIST));
    const yours = await text(LIST);
    check(A, "the rest of the page works: heading, sources and your own sighting", h1 && /You saw/.test(yours) && await tab.eval(`!!document.querySelector('.sources a[href^="http"]')`), h1 || "no heading");
    await back("/mode/ok");
  }

  // 10. A late sighting: no signal at the tap, sent within 20 minutes with its real age.
  {
    const A = "Late sighting";
    await open();
    await mapSettled();
    await network(true);
    await tab.waitFor(`navigator.onLine === false`, 3000);
    await tap(tab, '[data-action="see-front"]', true);
    const saved = await status(/No signal\. Your sighting is saved and will be sent if you get signal within 20 minutes\./, 5000);
    check(A, "tapped with no signal: the saved words", saved, saved || await text("#status"));
    await later(5);
    await back(`/day/${DATE}T14:16`);
    const from = captured.length;
    await network(false);
    const until = Date.now() + 8000;
    while (Date.now() < until && !sent("/v1/sighting", from).some((c) => c.status !== null)) await sleep(100);
    const late = sent("/v1/sighting", from)[0];
    const seenAgo = late ? JSON.parse(late.postData ?? "{}").seenAgo : null;
    check(A, "5 minutes on, with signal: sent with seenAgo near 300, and taken", late?.status === 201 && seenAgo >= 295 && seenAgo <= 330, late ? `${late.status}, seenAgo ${seenAgo}` : "nothing sent");

    await network(true);
    await tab.waitFor(`navigator.onLine === false`, 3000);
    await tap(tab, '[data-action="see-front"]', true);
    await status(/No signal\. Your sighting is saved/, 5000);
    await later(25);
    const from2 = captured.length;
    await network(false);
    await sleep(3000);
    check(A, "25 minutes on, with signal: nothing sent", sent("/v1/sighting", from2).length === 0, `${sent("/v1/sighting", from2).length} sent`);
    const yours = await waitText(LIST, /You saw/, 2000);
    check(A, "the sighting stays on this phone as yours", yours, yours || await text(LIST));
  }

  // 11. The focus on "Send it by text" survives a local refresh.
  {
    const A = "Focus";
    const focused = await tab.eval(`(() => { const b = document.querySelector('[data-action="send-sighting"]'); b?.focus(); return document.activeElement === b && !!b; })()`);
    check(A, "Send it by text takes the focus", focused);
    const words = await text(LIST);
    await later(1); // the next refresh has new ages to write
    await sleep(32000);
    const after = await text(LIST);
    check(A, "a local refresh wrote the list again", after !== words, after);
    const still = await tab.eval(`document.activeElement?.dataset?.action ?? document.activeElement?.tagName ?? null`);
    check(A, "the focus is still on Send it by text", still === "send-sighting", String(still));
  }

  // A scanned key link: the admin screen, signed in, and the key gone from the address.
  {
    const A = "Admin key link";
    await go(`#/admin/key/${KEY}`, `!!document.getElementById('admin-root')`);
    const signed = await waitText("#admin-root", /Signed in on this device as this machine/, 15000);
    check(A, "#/admin/key/<key> opens the admin screen, signed in", signed, signed ? "signed in" : (await text("#admin-root")).slice(0, 120));
    const address = await tab.eval(`location.href`);
    check(A, "the key leaves the address", !address.includes(KEY) && address.endsWith("#/admin"), address.replace(KEY, "<key>"));
    const kept = await tab.eval(`localStorage.getItem(${JSON.stringify(`${edition.storagePrefix}admin-key`)}) === ${JSON.stringify(KEY)}`);
    check(A, "the key is kept on this device", kept);
  }

  // 13. About: the line on screen is the generated privacy line for this build's flags.
  {
    const A = "About";
    await go("#/about", `!!document.querySelector('section.about')`);
    const want = privacyLine({ botCheck: BOT_CHECK });
    const shown = await tab.eval(`[...document.querySelectorAll('section.about p')].map((p) => p.textContent.replace(/\\s+/g, ' ').trim()).find((t) => t.startsWith('Your position never leaves')) ?? ''`);
    check(A, `the line equals privacyLine`, shown === want, shown || "no line");
  }

  // The clock: a page left open follows the day, and rechecks for a new version on resume.
  {
    const A = "The clock";
    const DAY_MS = 86400000;
    const link = `section.today a[href="#/p/${PARADE}"]`;
    const has = (sel) => tab.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
    const openToday = () => go("#/today", `!!document.querySelector('section.today')`);
    const tick = async (what, expr, ms) => {
      const t0 = Date.now();
      const ok = await tab.waitFor(expr, ms).catch(() => null);
      return { ok, took: Date.now() - t0, what };
    };

    // (a) Left open across midnight: no touch, no reload.
    await setClock(`${addDays(DATE, -1)}T23:59:50`);
    const shown = await openToday();
    check(A, "Today opens the day before the parade", shown, shown || await text("#app"));
    check(A, "the parade is not on Today the day before", !(await has(link)));
    const mid = await tick("midnight", `!!document.querySelector(${JSON.stringify(link)})`, 20000);
    check(A, "left open past midnight, Today shows the parade within 20 s", mid.ok, mid.ok ? `after ${mid.took} ms` : "still not shown");

    // (b) Two days pass while the phone sleeps; the page wakes.
    await setClock(`${addDays(DATE, -2)}T12:00`);
    await openToday();
    check(A, "two days before: the parade is not on Today", !(await has(link)));
    await tab.eval(`globalThis.__mamboClockOffset += ${2 * DAY_MS}`);
    await resume();
    const woke = await tick("resume", `!!document.querySelector(${JSON.stringify(link)})`, 2000);
    check(A, "two days on, on resume Today shows the parade within 2 s", woke.ok, woke.ok ? `after ${woke.took} ms` : "still not shown");

    // (c) A newer version is served after the first fetch; the next resume shows the update bar.
    await setClock(`${addDays(DATE, -2)}T12:00`);
    servedVersion = null;
    await openToday();
    await sleep(500);
    check(A, "no update bar while the version is the same", !(await has("[data-action='reload']")));
    servedVersion = "newer-than-this-page";
    await resume();
    const bar = await tick("update", `!!document.querySelector("[data-action='reload']")`, 4000);
    check(A, "a newer version served: the next resume shows the update bar", bar.ok, bar.ok ? `after ${bar.took} ms` : "no update bar");
    servedVersion = null;
  }

  // 12. The wire: every request of the whole run.
  {
    const A = "Wire capture";
    const problems = [...new Set(captured.map((c) => wireProblem(c, { ours: ORIGIN, fake: LIVE })).filter(Boolean))];
    const toFake = captured.filter((c) => c.url.startsWith(`${LIVE}/`)).length;
    check(A, "every request: to this page, to the backend with only the fields its call declares, or to a listed outside host",
      problems.length === 0 && toFake > 0, problems.length ? problems.slice(0, 4).join("; ") : `${captured.length} requests, ${toFake} to the backend`);
  }

  if (!hasMap) skip("Map", "readings and parking reach the map at once", "the map is not in this build (dist/build.json map is not true); see site/map/README.md");
  const errors = tab.errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED|status of 5\d\d/.test(e));
  check("Console", "no console errors", errors.length === 0, errors.slice(0, 3).join("; "));
} catch (err) {
  check("Run", "the check ran to the end", false, String(err?.message ?? err));
} finally {
  backend?.kill();
  await chrome?.close();
  page.close();
}

// ---- report ----
const failed = checks.filter((c) => c.ok === false);
const mark = (c) => (c.ok === null ? "skipped" : c.ok ? "pass" : "**FAIL**");
const cell = (s) => String(s ?? "").replace(/\|/g, "/").replace(/\s+/g, " ").slice(0, 160);
publish("live", [
  "## Live features on a faked parade day",
  "",
  failed.length
    ? `**${failed.length} of ${checks.length} live check(s) failed.**`
    : `Sightings, parking reports, statuses, holds and late sightings worked on a faked parade day against the real worker code, with the backend resting and with no signal, and every request matched the wire${hasMap ? ", and on the map" : " (map not in this build, so its checks were skipped)"}.`,
  "",
  `The Gulf Coast Carnival Association parade's page on ${DATE}, a phone placed on its route, both clocks moved to that day. Flags on: ${flagsOn.join(", ") || "none"}.`,
  "",
  "| Area | Check | Result | Seen |",
  "|---|---|---|---|",
  ...checks.map((c) => `| ${c.area} | ${cell(c.what)} | ${mark(c)} | ${cell(c.note)} |`),
].join("\n"));
process.exitCode = failed.length ? 1 : 0;
