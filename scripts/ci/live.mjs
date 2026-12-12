// CI: the live parade-day features on real (headless) Chrome, on a faked parade day.
//
// The built site is served with the backend address set (only in what this script serves; dist/
// is not changed), next to the real worker code with in-memory storage (scripts/serve-fake-backend.mjs).
// Both clocks are moved to the Gulf Coast Carnival Association parade's date in Biloxi, and the phone
// is placed on its route. Then, on that parade's page, it checks what a person would see:
//
// 1. With no backend set: the buttons, and the note that the sighting stays on the phone.
// 2. A day early: no buttons.
// 3. Sightings: two other people's front sightings, then your own tap. The crowd line leaves you
//    out, yours shows as yours, the status line says it was sent, and the note says what is sent.
// 4. Parking: "Full here" posts and shows; with no signal it is not sent; 31 minutes on, it fades.
// 5. Backend down: both lists say they could not reach it, and the page still works.
// 6. With the map in the build: sightings and parking reach the map at once. Skipped without it.
// 7. The clock: a page left open moves to the next day at midnight, and on resume; a newer version
//    served after the first load shows the update bar on the next resume.
// 8. Same-day statuses: with the flag turned on for this device only, and the backend set to this
//    check's own page server, a canned status reply shows as a line with its source and age, and a
//    cancelled status takes the sighting buttons away. Without the device copy nothing is asked.
//
// Build first: npm run build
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
import { launch, sleep, tap } from "./chrome.mjs";
import { publish } from "./publish.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = resolve(root, "dist");
const PARADE = "gcca";
const SEASON = "2027";
// The parade's own date from the data, so a date the weekly update moves cannot break this check.
const SERIES = flat(readModel(root)).events.find((e) => e.id === PARADE);
const DATE = runs(SERIES, SEASON)[0].date;
const ON_ROUTE = { latitude: 30.39716, longitude: -88.88715, accuracy: 8 };
const PHONE = { w: 390, h: 844, dpr: 3 };
const build = JSON.parse(readFileSync(join(dist, "build.json"), "utf8"));
const edition = JSON.parse(readFileSync(join(dist, "data", "edition.json"), "utf8"));
const hasMap = Object.keys(build.packs ?? {}).some((id) => id.startsWith("map:"));

// ---- the page server: dist/ as built, with "live" set to whatever this run needs ----
let liveAddress = null;
let servedVersion = null; // when set, build.json answers with this version (section 7)
let statusReply = null; // when set, /v1/status answers with it (section 8)
const statusAsks = []; // every address asked at /v1/status, with its query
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
  if (rel === "/v1/status") {
    statusAsks.push(req.url);
    if (statusReply === null) { res.writeHead(404).end(); return; }
    res.writeHead(200, headers(rel)).end(JSON.stringify(statusReply));
    return;
  }
  if (rel === "/build.json") {
    res.writeHead(200, headers(rel)).end(servedBuild());
    return;
  }
  // A newer version is a newer worker too: the update bar shows only once one is installed and waiting.
  if (rel === "/sw.js" && servedVersion !== null) {
    const sw = readFileSync(join(dist, "sw.js"), "utf8").replace(`const VERSION = ${JSON.stringify(build.version)};`, `const VERSION = ${JSON.stringify(servedVersion)};`);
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
  const entry = ["data/edition.json", createHash("sha256").update(text).digest("hex"), Buffer.byteLength(text)];
  const core = { ...build.packs.core, files: build.packs.core.files.map((f) => (f[0] === entry[0] ? entry : f)) };
  return JSON.stringify({ ...build, version: servedVersion ?? build.version, packs: { ...build.packs, core } });
}

const checks = []; // { area, what, ok, note }
const check = (area, what, ok, note = "") => { checks.push({ area, what, ok: Boolean(ok), note }); return Boolean(ok); };
const skip = (area, what, note) => checks.push({ area, what, ok: null, note });

let backend = null;
let chrome = null;
try {
  const pagePort = await listen(page);
  const BASE = `http://localhost:${pagePort}/`;
  const ORIGIN = BASE.slice(0, -1);
  const backPort = await freePort();
  const LIVE = `http://127.0.0.1:${backPort}`;
  backend = spawn(process.execPath, ["scripts/serve-fake-backend.mjs", String(backPort), ORIGIN], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ok, no) => {
    backend.stdout.on("data", (d) => { if (String(d).includes("fake backend on")) ok(); });
    backend.on("exit", (code) => no(new Error(`backend exited (${code})`)));
    setTimeout(() => no(new Error("backend did not start")), 8000);
  });
  const back = async (path, body) => {
    const res = await fetch(`${LIVE}${path}`, body ? { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) } : {});
    return { status: res.status, text: await res.text() };
  };

  chrome = await launch();
  const tab = await chrome.newTab();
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
  let loads = 0;
  const open = async () => {
    // A new query each time makes a fresh document, so the clock script runs again; a hash change would not.
    await tab.send("Page.navigate", { url: `${BASE}?load=${++loads}#/p/${PARADE}` });
    return tab.waitFor(`document.querySelector('article.parade h1')?.textContent`, 15000);
  };
  const text = (sel) => tab.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ').trim() ?? ''`);
  const waitText = (sel, re, ms = 10000) => tab.waitFor(`(() => { const t = document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ') ?? ''; return ${re}.test(t) && t.trim(); })()`, ms);
  const buttons = () => tab.eval(`({ sight: document.querySelectorAll('[data-action="see-front"], [data-action="see-end"]').length, park: document.querySelectorAll('[data-action="park-report"]').length })`);
  const status = (re, ms = 10000) => waitText("#status", re, ms);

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
  }

  // 2. A day early, backend set: no buttons.
  liveAddress = LIVE;
  await both(`${addDays(DATE, -1)}T13:30`);
  {
    const A = "A day early";
    await open();
    await sleep(1500);
    const b = await buttons();
    check(A, "no sighting buttons the day before", b.sight === 0, `${b.sight} found`);
    check(A, "no parking report buttons the day before", b.park === 0, `${b.park} found`);
  }

  // 3. The parade's date with the backend: two other people's sightings, then your own.
  await both(`${DATE}T13:30`);
  {
    const A = "Sightings";
    for (const miles of [0.9, 1.0]) {
      const r = await back("/sighting", { parade: PARADE, kind: "front", miles });
      check(A, `seeded a crowd sighting at ${miles} miles`, r.status < 300, `${r.status} ${r.text}`);
    }
    await open();
    const b = await buttons();
    check(A, "sighting and parking buttons show", b.sight === 2 && b.park === 2, `${b.sight} sighting, ${b.park} parking`);
    const note = await text("section.sightings .note");
    check(A, "note says what is sent", /Only how far along the route you are goes to the sightings service/.test(note), note);
    const crowd = await waitText("[data-sightings-list]", /2 people saw the front/);
    check(A, "the crowd's two sightings show before your tap", crowd, crowd || await text("[data-sightings-list]"));
    if (hasMap) {
      const marks = await tab.waitFor(`document.querySelectorAll('.map-sight').length >= 1 && document.querySelectorAll('.map-sight').length`, 15000);
      check("Map", "the crowd's sighting is on the map once it loads", marks, marks ? `${marks} mark(s)` : await text("[data-map-block]") || "no marks");
    }
    await tap(tab, '[data-action="see-front"]', true);
    const sent = await status(/sent to the sightings service/);
    check(A, "status line says it was sent to the sightings service", sent, sent || await text("#status"));
    // Without waiting for the minute's poll: the count is asked again once yours is sent.
    const others = await waitText("[data-sightings-list]", /2 other people saw the front/, 8000);
    check(A, "crowd line leaves your own out: 2 other people saw the front", others, others || await text("[data-sightings-list]"));
    const yours = await waitText("[data-sightings-list]", /You saw/, 2000);
    check(A, "your own shows as You saw", yours, yours || await text("[data-sightings-list]"));
    if (hasMap) {
      const marks = await tab.waitFor(`document.querySelectorAll('.map-sight').length >= 2 && document.querySelectorAll('.map-sight').length`, 3000);
      check("Map", "your sighting reaches the map at once, not at the 30 s tick", marks, marks ? `${marks} marks` : `${await tab.eval(`document.querySelectorAll('.map-sight').length`)} mark(s)`);
    }
  }

  // 4. Parking: a report, then no signal, then 31 minutes on.
  {
    const A = "Parking";
    await tap(tab, '[data-action="park-report"][data-state="full"]', true);
    const shown = await tab.waitFor(`document.querySelectorAll('[data-park-list] .park-list li').length && document.querySelector('[data-park-list] .park-list li').textContent`, 10000);
    check(A, "Full here posts and the list shows a report", shown, shown || await text("[data-park-list]"));
    const foot = await text("[data-park-list] .note");
    check(A, "footer: Not checked, and your own reports show here too.", foot.includes("Not checked, and your own reports show here too."), foot);
    if (hasMap) {
      const dot = await tab.waitFor(`document.querySelectorAll('.map-park-full').length`, 3000);
      check("Map", "the parking report reaches the map at once", dot, `${dot || 0} dot(s)`);
    }

    await tab.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await tab.waitFor(`navigator.onLine === false`, 3000);
    await tap(tab, '[data-action="park-report"][data-state="full"]', true);
    const nosignal = await status(/No signal, so the report was not sent\./, 4000);
    check(A, "with no signal: No signal, so the report was not sent.", nosignal, nosignal || await text("#status"));
    await tab.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

    await both(`${DATE}T14:05`);
    await open();
    const gone = await waitText("[data-park-list]", /None yet\./);
    check(A, "31+ minutes on, after a reload: None yet.", gone, gone || await text("[data-park-list]"));
  }

  // 5. The backend's store fails: both lists say so, the page still works.
  {
    const A = "Backend down";
    await back("/mode/down");
    tab.errors.length = 0;
    const h1 = await open();
    const sight = await waitText("[data-sightings-list]", /Could not reach the sightings service/);
    check(A, "sightings: Could not reach the sightings service", sight, sight || await text("[data-sightings-list]"));
    const park = await waitText("[data-park-list]", /Could not reach the parking reports service/);
    check(A, "parking: Could not reach the parking reports service", park, park || await text("[data-park-list]"));
    const yours = await text("[data-sightings-list]");
    check(A, "page still works: heading, route and your own sighting", h1 && /You saw/.test(yours) && await tab.eval(`!!document.querySelector('.sources a[href^="http"]')`), h1 || "no heading");
    await back("/mode/ok");
  }

  // 7. The clock: a page left open follows the day, and rechecks for a new version on resume.
  {
    const A = "The clock";
    const DAY_MS = 86400000;
    const link = `section.today a[href="#/p/${PARADE}"]`;
    const has = (sel) => tab.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
    const resume = () => tab.eval(`document.dispatchEvent(new Event("visibilitychange"))`);
    const openToday = async () => {
      await tab.send("Page.navigate", { url: `${BASE}?load=${++loads}#/today` });
      return tab.waitFor(`!!document.querySelector('section.today')`, 15000);
    };
    const tick = async (what, expr, ms) => {
      const t0 = Date.now();
      const ok = await tab.waitFor(expr, ms).catch(() => null);
      return { ok, took: Date.now() - t0, what };
    };

    // Today shows the home region, which only a tap in the picker sets: a parade reached by a link
    // leaves home alone.
    const slug = JSON.parse(readFileSync(join(dist, "data", "regions.json"), "utf8")).regions.find((r) => r.id === SERIES.region).slug;
    await tab.send("Page.navigate", { url: `${BASE}?load=${++loads}#/regions` });
    const card = `a.region-pick[href="#/r/${slug}"]`;
    check(A, "the region is picked with a tap", await tab.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 15000)
      && await tab.eval(`(document.querySelector(${JSON.stringify(card)}).click(), true)`), SERIES.region);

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

  // 8. Same-day statuses, behind the "status" flag.
  {
    const A = "Statuses";
    const DEVICE = `${edition.storagePrefix}flags`;
    const LINE = /Delayed\. "Floats are late\." From City of Biloxi, 1[23] minutes ago\./;
    // One status for the parade, 12.5 minutes before the page's faked 13:30.
    const reply = (state, note) => ({
      ok: true, v: 1, region: SERIES.region, date: DATE, at: new Date().toISOString(),
      statuses: { [`${PARADE}@${DATE}`]: { state, note, source: "City of Biloxi", at: new Date(Date.parse(`${DATE}T13:30:00-06:00`) - 12.5 * 60000).toISOString() } },
    });
    // The device copy of the flags, set before the page loads (null removes it).
    let deviceScript = null;
    const setDevice = async (value) => {
      if (deviceScript) await tab.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: deviceScript });
      const act = value === null ? `localStorage.removeItem(${JSON.stringify(DEVICE)})` : `localStorage.setItem(${JSON.stringify(DEVICE)}, ${JSON.stringify(JSON.stringify(value))})`;
      ({ identifier: deviceScript } = await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { ${act}; } catch {}` }));
    };
    liveAddress = ORIGIN; // this script's own page server answers /v1/status
    statusReply = reply("delayed", "Floats are late.");
    await both(`${DATE}T13:30`);

    await setDevice(null);
    statusAsks.length = 0;
    await open();
    await sleep(2500);
    check(A, "without the device copy of the flag, nothing is asked at /v1/status", statusAsks.length === 0, `${statusAsks.length} ask(s)`);
    check(A, "without the device copy, the page shows no status line", !(await tab.eval(`!!document.querySelector('[data-live-status]')`)));

    await setDevice({ status: true });
    statusAsks.length = 0;
    await open();
    const line = await waitText("[data-live-status]", LINE);
    check(A, "parade page: the status line shows its words, source and age", line, line || await text("[data-live-status]") || "no line");
    check(A, "the ask sends the region and the date, nothing else", statusAsks[0] === `/v1/status?region=${SERIES.region}&date=${DATE}`, statusAsks[0] ?? "no ask");
    check(A, "a delayed run still has its sighting buttons", (await buttons()).sight === 2);

    await tab.send("Page.navigate", { url: `${BASE}?load=${++loads}#/today` });
    const row = await waitText(`a[href="#/p/${PARADE}"] .live-status`, LINE);
    check(A, "Today: the row shows the same line under its name", row, row || "no line");

    // A cancelled status, read on resume: the page redraws without the sighting buttons.
    await open();
    await waitText("[data-live-status]", /Delayed\./);
    statusReply = reply("cancelled", null);
    await tab.eval(`document.dispatchEvent(new Event("visibilitychange"))`);
    const gone = await waitText("[data-live-status]", /^Cancelled\. From City of Biloxi, 1[23] minutes ago\./);
    check(A, "on resume a cancelled status replaces the line", gone, gone || await text("[data-live-status]"));
    check(A, "a cancelled run has no sighting buttons", (await buttons()).sight === 0, `${(await buttons()).sight} found`);
    await setDevice(null);
    statusReply = null;
  }

  if (!hasMap) skip("Map", "sightings and parking reach the map at once", "the map is not in this build (dist/build.json map is not true); see site/map/README.md");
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
    : `Sightings and parking reports worked on a faked parade day against the real worker code, with the backend down and with no signal${hasMap ? ", and on the map" : " (map not in this build, so its checks were skipped)"}.`,
  "",
  `The Gulf Coast Carnival Association parade's page on ${DATE}, a phone placed on its route, both clocks moved to that day.`,
  "",
  "| Area | Check | Result | Seen |",
  "|---|---|---|---|",
  ...checks.map((c) => `| ${c.area} | ${cell(c.what)} | ${mark(c)} | ${cell(c.note)} |`),
].join("\n"));
process.exitCode = failed.length ? 1 : 0;
