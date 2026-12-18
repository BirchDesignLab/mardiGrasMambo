// CI: the built site on real (headless) Chrome, the way people will use it on parade day.
//
// 1. Slow signal: a cold first visit on a phone over throttled 4G with a 4x slower CPU.
//    Times how long until the parade list is on screen, and counts the bytes.
// 2. Phones and a desk: for each device, load the list, check it fits the screen, logs no
//    errors and passes a few basic accessibility checks (text contrast among them); then tap
//    the first parade like a thumb would and check its page opens with its sources.
// 3. Tools: tap the light and dark switch, reload, and check the dark page; tick a bingo line
//    and reload; save a parked spot, fake a walk away with an emulated
//    position and expect it to point back; with the map not saved, the page says so and links the picker.
// 4. No signal: stop the web server outright, reload, and walk the list, a parade page, a day
//    page, throw bingo, the first-timer card and the About page from what the phone saved. A build
//    that lists packs saves its region the new way first: pick the Coast on #/regions with a tap,
//    open a parade that has a map, and wait until the worker's pack-status lists the region.
//    Region switching: the bar under the header names the region and opens the picker; pick New Orleans
//    from it, see the list change, switch back, and save the Coast from the picker (its maps too).
//    (The tour in tour.mjs follows the page-address step: region switch and home, filter, how far along, calendar file, window sign.)
//    The parked page then shows the car and the person on the saved map, a tap moves the car pin
//    (and "Put the pin back" undoes it), and the parade's own map draws the car.
//
// Screenshots go to ci-out/ for the workflow to upload. Build first: npm run build
//   node scripts/ci/phone.mjs            (CHROME=path to pick the browser; REPORT=name files the report as report-<name>.md, default phone)
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch, sleep, tap } from "./chrome.mjs";
import { runTour, COVERED_ELSEWHERE } from "./tour.mjs";
import { runReflow } from "./reflow.mjs";
import { askScript } from "./drill-lib.mjs";
import { CONTRAST } from "./contrast.mjs";
import { decodeRoutes } from "../../lib/route-code.mjs";
import { outDir, publish, kb } from "./publish.mjs";
import { reportName } from "./report-name.mjs";
import { seasonRows } from "../../lib/season.mjs";
import { currentSeason } from "../../lib/occurrences.mjs";
import { seriesNeeds } from "../../lib/offline.mjs";
import { flat, readModel } from "../../lib/data-files.mjs";
import { dayHash, paradeHash, regionHash, spotHash } from "../../lib/links.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const PORT = Number(process.env.PHONE_PORT ?? 4199);
const BASE = `http://localhost:${PORT}/`;
// The Coast by its address: with more than one region listed, the bare address shows the picker first.
const COAST = `${BASE}#/r/mississippi/coast`;
const SLOW_BUDGET_MS = 6000; // list on screen, slow 4G, 4x slower CPU
const data = flat(readModel(root));
// A build from before packs has no `packs` in build.json: the walk is then the old one.
const build = JSON.parse(readFileSync(`${root}dist/build.json`, "utf8"));
const packed = Boolean(build.packs);
// The Coast's series: the region this check opens first and returns to as home.
const coastId = Object.values(data.regions).find((r) => r.slug === "coast").id;
const parades = data.events.filter((e) => e.region === coastId);
// The season's busiest day: the day page has the most to draw there.
const rowsNow = seasonRows({ events: parades }, currentSeason(parades, new Date().toISOString().slice(0, 10)));
const perDay = Object.groupBy(rowsNow, (r) => r.date);
// A parade whose map pack holds the tour's parked car: the parked page can show a map once it is saved.
const TOUR_CAR = { latitude: 30.396, longitude: -88.8853, accuracy: 8 };
const holdsCar = ([w, s, e, n]) => TOUR_CAR.longitude >= w && TOUR_CAR.longitude <= e && TOUR_CAR.latitude >= s && TOUR_CAR.latitude <= n;
const needsOf = (e) => seriesNeeds(e, build.packs);
const carGroup = (e) => needsOf(e).filter((id) => id.startsWith("map:")).map((id) => id.slice(4)).find((g) => build.mapBounds?.[g] && holdsCar(build.mapBounds[g]));
const carParade = parades.find((e) => carGroup(e));
const busiestDay = Object.keys(perDay).sort((a, b) => perDay[b].length - perDay[a].length || (a < b ? -1 : 1))[0];

// A Coast parade with a drawn route, and a point on that route: what a shared spot link carries.
const coastRoutes = decodeRoutes(JSON.parse(readFileSync(`${root}dist/data/r/${coastId}/routes.json`, "utf8")));
const routed = parades.find((e) => e.route?.group && coastRoutes[e.route.group]?.geometry?.coordinates?.length);
const routePoint = routed ? coastRoutes[routed.route.group].geometry.coordinates.flat(Infinity).slice(0, 2) : null; // [lon, lat]

const DEVICES = [
  { name: "phone", label: "Phone", w: 390, h: 844, dpr: 3, touch: true },
  { name: "small-phone", label: "Small phone", w: 320, h: 640, dpr: 2, touch: true },
  { name: "phone-dark", label: "Phone, dark mode", w: 390, h: 844, dpr: 3, touch: true, dark: true },
  { name: "desktop", label: "Desktop", w: 1280, h: 800, dpr: 1 },
];
// Throttled 4G: 1.6 Mbps down, 750 kbps up, 150 ms round trip.
const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

mkdirSync(outDir, { recursive: true });
const shots = [];
const save = async (tab, name) => {
  writeFileSync(`${outDir}${name}.png`, await tab.screenshot());
  shots.push(name);
};

function startServer() {
  const proc = spawn(process.execPath, ["scripts/serve-site.mjs", String(PORT)], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    proc.stdout.on("data", (d) => { if (String(d).includes("serving")) resolve(proc); });
    proc.on("exit", (code) => reject(new Error(`server exited (${code})`)));
    setTimeout(() => reject(new Error("server did not start")), 5000);
  });
}

async function emulate(tab, d) {
  await tab.send("Emulation.setDeviceMetricsOverride", { width: d.w, height: d.h, deviceScaleFactor: d.dpr, mobile: !!d.touch });
  if (d.touch) await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await tab.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: d.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }],
  });
}

const LIST_READY = `document.querySelectorAll('ol.parades li').length`;

// What every screen should hold up to, whatever the device.
const SCREEN_FACTS = `(() => {
  const named = (el) => (el.getAttribute('aria-label') || el.textContent || el.title || el.querySelector('img[alt]')?.alt || '').trim();
  const controls = [...document.querySelectorAll('a[href], button, select, input:not([type=hidden]), textarea')].filter((el) => el.offsetParent !== null);
  return {
    overflow: document.documentElement.scrollWidth - innerWidth,
    lang: document.documentElement.lang,
    h1s: document.querySelectorAll('main h1').length,
    unnamed: controls.filter((el) => el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA'
      ? !(el.labels?.length || el.getAttribute('aria-label')) : !named(el)).map((el) => el.outerHTML.slice(0, 60)),
    noAlt: [...document.querySelectorAll('img:not([alt])')].length,
    // Form controls left bright on a dark page: the browser was not told the page has a dark scheme.
    glaring: (() => {
      const lum = (c) => { const m = c.match(/[0-9.]+/g); if (!m || (m[3] !== undefined && +m[3] === 0)) return null; return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
      const page = lum(getComputedStyle(document.body).backgroundColor);
      if (page === null || page > 0.3) return 0;
      return controls.filter((el) => /^(SELECT|TEXTAREA|INPUT)$/.test(el.tagName) && el.type !== 'checkbox' && el.type !== 'radio' && (lum(getComputedStyle(el).backgroundColor) ?? 0) > 0.7).length;
    })(),
    lowContrast: ${CONTRAST},
    title: document.title,
  };
})()`;

function screenProblems(f) {
  return [
    f.overflow > 0 && `runs ${f.overflow}px off the side of the screen`,
    !f.lang && "page language not set",
    f.h1s !== 1 && `${f.h1s} main headings (want 1)`,
    f.unnamed.length > 0 && `${f.unnamed.length} control(s) with no name: ${f.unnamed[0]}`,
    f.noAlt > 0 && `${f.noAlt} image(s) without alt text`,
    f.glaring > 0 && `${f.glaring} form control(s) stay bright white in dark mode`,
    f.lowContrast?.length > 0 && `${f.lowContrast.length} text(s) below contrast AA, first "${f.lowContrast[0].text}" at ${f.lowContrast[0].ratio}:1 (needs ${f.lowContrast[0].need})`,
  ].filter(Boolean);
}

// Posts `msg` to the worker that answers the page; resolves the first reply of one of `types`
// carrying its req id, or null after `ms`.
const ask = (tab, msg, types, ms) => tab.eval(askScript(msg, types, ms, "phone"));

const results = { slow: null, devices: [], tools: null, tour: [], offline: null };
let server = await startServer();
const chrome = await launch();
try {
  // 1. Slow signal, cold. Runs first, before anything is saved on the phone.
  {
    const tab = await chrome.newTab();
    await emulate(tab, DEVICES[0]);
    await tab.send("Network.setCacheDisabled", { cacheDisabled: true });
    await tab.send("Network.emulateNetworkConditions", SLOW_4G);
    await tab.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const start = Date.now();
    await tab.send("Page.navigate", { url: COAST });
    const rows = await tab.waitFor(LIST_READY, 30000);
    const ms = Date.now() - start;
    const bytes = await tab.eval(`[...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
      .reduce((s, e) => s + (e.transferSize || e.encodedBodySize || 0), 0)`);
    const requests = await tab.eval(`performance.getEntriesByType('resource').length + 1`);
    await save(tab, "slow-4g-first-visit");
    const problems = [!rows && "list never appeared", rows && ms > SLOW_BUDGET_MS && `took ${(ms / 1000).toFixed(1)} s, budget ${SLOW_BUDGET_MS / 1000} s`, ...tab.errors.map((e) => `console: ${e}`)].filter(Boolean);
    results.slow = { ms, bytes, requests, rows: rows || 0, problems };
    await tab.close();
  }

  // 2. Each device, with signal.
  let keep = null; // the first phone tab stays open for the no-signal walk
  for (const d of DEVICES) {
    const tab = await chrome.newTab();
    await emulate(tab, d);
    await tab.send("Page.navigate", { url: COAST });
    const rows = await tab.waitFor(LIST_READY, 15000);
    await sleep(300);
    const list = await tab.eval(SCREEN_FACTS);
    await save(tab, `${d.name}-list`);
    const tapped = await tap(tab, "ol.parades li a", d.touch);
    const name = tapped ? parades.find((p) => tapped.text.includes(p.name))?.name : null;
    const opened = await tab.waitFor(`document.querySelector('article.parade h1')?.textContent`, 8000);
    await sleep(400);
    const page = await tab.eval(SCREEN_FACTS);
    const sources = await tab.eval(`document.querySelectorAll('.sources a[href^="http"]').length`);
    await tab.eval(`scrollTo(0, 0)`);
    await save(tab, `${d.name}-parade`);
    const problems = [
      !rows && "parade list never appeared",
      ...screenProblems(list).map((p) => `list: ${p}`),
      !tapped && "no parade to tap",
      tapped && !opened && "tapping a parade did not open its page",
      opened && name && opened !== name && `tapped "${name}", opened "${opened}"`,
      opened && sources === 0 && "parade page shows no source link",
      ...(opened ? screenProblems(page).map((p) => `parade page: ${p}`) : []),
      ...tab.errors.map((e) => `console: ${e}`),
    ].filter(Boolean);
    results.devices.push({ ...d, rows: rows || 0, opened, sources, problems });
    if (d.name === "phone") keep = tab;
    else await tab.close();
  }

  // 2b. The tools for the wait and the walk back, on a phone with a faked position.
  {
    const tab = await chrome.newTab();
    await emulate(tab, DEVICES[0]);
    const problems = [];
    // The light and dark switch: tap it on the list, expect dark, kept after a reload, and every
    // screen check (contrast among them) still passing; then tap it back to light.
    await tab.send("Page.navigate", { url: COAST });
    await tab.waitFor(LIST_READY, 15000);
    await tap(tab, `[data-action="theme"]`, true);
    const switched = await tab.waitFor(`document.documentElement.getAttribute('data-theme') === 'dark' && document.querySelector('[data-action="theme"]').getAttribute('aria-pressed') === 'true'`, 4000);
    await tab.send("Page.reload", {});
    await tab.waitFor(LIST_READY, 15000);
    await sleep(300);
    const stayed = await tab.eval(`document.documentElement.getAttribute('data-theme') === 'dark'`);
    const dark = await tab.eval(SCREEN_FACTS);
    await save(tab, "tools-theme");
    if (!switched) problems.push("the light and dark switch did not turn the page dark");
    if (!stayed) problems.push("the dark choice was not kept after a reload");
    problems.push(...screenProblems(dark).map((p) => `switched to dark: ${p}`));
    await tap(tab, `[data-action="theme"]`, true);
    const light = await tab.waitFor(`document.documentElement.getAttribute('data-theme') === 'light'`, 4000);
    if (!light) problems.push("the switch did not turn the page back to light");
    const theme = switched && stayed && light;
    // Throw bingo: tap the top row, expect a bingo, and expect it kept after a reload.
    await tab.send("Page.navigate", { url: `${BASE}#/bingo` });
    await tab.waitFor(`document.querySelector('.bingo-card')`, 10000);
    for (const i of [0, 1, 2]) {
      await tap(tab, `.bingo-cell:nth-child(${i + 1})`, true);
      await sleep(150);
    }
    const bingo = await tab.waitFor(`/Bingo! 1 line/.test(document.querySelector('.bingo-status')?.textContent ?? '') && document.querySelector('.bingo-status').textContent`, 4000);
    await save(tab, "tools-bingo");
    await tab.send("Page.reload", {});
    const kept = await tab.waitFor(`document.querySelectorAll('.bingo-cell input:checked').length === 3`, 8000);
    if (!bingo) problems.push("three in a row did not make a bingo");
    if (!kept) problems.push("the bingo card was not kept after a reload");

    // Where I parked: save the spot, walk about 1,800 feet south, expect "north" and a distance.
    const car = TOUR_CAR;
    await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: BASE.slice(0, -1) }).catch(() => {});
    await tab.send("Emulation.setGeolocationOverride", car);
    await tab.send("Page.navigate", { url: `${BASE}#/parked` });
    await tab.waitFor(`document.querySelector('[data-action="park-here"]')`, 8000);
    await tap(tab, `[data-action="park-here"]`, true);
    const savedSpot = await tab.waitFor(`document.querySelector('.parked p')?.textContent.startsWith('Spot saved') && document.querySelector('[data-action="park-clear"]')`, 8000);
    await tab.send("Emulation.setGeolocationOverride", { ...car, latitude: car.latitude - 0.005 });
    const back = await tab.waitFor(`(() => { const t = document.querySelector('.parked-far')?.textContent ?? ''; return /north/.test(t) && /mile|feet/.test(t) && t; })()`, 8000);
    await save(tab, "tools-parked");
    // The map is not saved yet: the page says so, links the picker, and draws no empty map.
    if (carParade) {
      const unsaved = await tab.waitFor(`!!document.querySelector('[data-map-unsaved] a[href="#/regions"]') && !document.querySelector('[data-parked-map]')`, 8000);
      if (!unsaved) problems.push("the parked page with no saved map did not say so and link the picker");
    }
    if (!savedSpot) problems.push("saving the spot did not work");
    if (!back) problems.push("walking away did not point back north with a distance");

    // Location refused, then unavailable, then granted: the help panel shows each time, and Try again
    // works with no reload. (No override at all reads as a position that cannot be found.)
    const origin = BASE.slice(0, -1);
    const panel = `document.querySelector('[data-loc-help]') && /Location is off for this page/.test(document.querySelector('[data-loc-help]').textContent)`;
    await tab.send("Browser.setPermission", { permission: { name: "geolocation" }, setting: "denied", origin }).catch(() => {});
    await tab.send("Page.navigate", { url: `${BASE}#/saved` });
    await tab.send("Page.navigate", { url: `${BASE}#/parked` });
    const deniedPanel = await tab.waitFor(panel, 8000);
    await tab.send("Browser.setPermission", { permission: { name: "geolocation" }, setting: "granted", origin }).catch(() => {});
    await tab.send("Emulation.setGeolocationOverride", {});
    await tap(tab, `[data-action="locate-retry"]`, true);
    const unavailablePanel = await tab.waitFor(panel, 8000);
    await tab.send("Emulation.setGeolocationOverride", { ...car, latitude: car.latitude - 0.005 });
    await tap(tab, `[data-action="locate-retry"]`, true);
    const retried = await tab.waitFor(`!document.querySelector('[data-loc-help]') && /north/.test(document.querySelector('.parked-far')?.textContent ?? '')`, 8000);
    await save(tab, "tools-location-help");
    // Back from settings: refused again, then allowed, then the page comes to the foreground by itself.
    await tab.send("Browser.setPermission", { permission: { name: "geolocation" }, setting: "denied", origin }).catch(() => {});
    await tab.send("Page.navigate", { url: `${BASE}#/saved` });
    await tab.send("Page.navigate", { url: `${BASE}#/parked` });
    const deniedAgain = await tab.waitFor(panel, 8000);
    await tab.send("Browser.setPermission", { permission: { name: "geolocation" }, setting: "granted", origin }).catch(() => {});
    await tab.eval(`document.dispatchEvent(new Event("visibilitychange"))`);
    const backFromSettings = await tab.waitFor(`!document.querySelector('[data-loc-help]') && /north/.test(document.querySelector('.parked-far')?.textContent ?? '')`, 8000);
    if (!deniedAgain || !backFromSettings) problems.push("coming back to the page did not ask for the position again");
    if (!deniedPanel) problems.push("a refused location did not show the help panel");
    if (!unavailablePanel) problems.push("an unavailable position did not show the help panel");
    if (!retried) problems.push("Try again did not find the position once it was allowed");

    problems.push(...tab.errors.map((e) => `console: ${e}`));
    results.tools = { theme, bingo, back, problems };
    await tab.close();
  }

  // 2c. A page address: the app takes over at /p/<id>/#at=..., then the address shows the hash form.
  // And a query string at the root: tapping a region then keeps the page (no reload) and saves it as home.
  {
    // Another origin (127.0.0.1), so nothing it saves reaches the phone the no-signal walk uses.
    const OTHER = `http://127.0.0.1:${PORT}/`;
    const tab = await chrome.newTab();
    await emulate(tab, DEVICES[0]);
    const problems = [];
    // A previous worker may still serve a module that only reads the hash at startup.
    await tab.send("Fetch.enable", { patterns: [{ urlPattern: OTHER + "app.mjs" }] });
    tab.on("Fetch.requestPaused", ({ requestId }) => tab.send("Fetch.fulfillRequest", {
      requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/javascript" }],
      body: Buffer.from("window.initialHash = location.hash;").toString("base64"),
    }));
    await tab.send("Page.navigate", { url: OTHER + "mississippi/coast/" });
    if (!(await tab.waitFor(`window.initialHash === "#/r/mississippi/coast"`))) problems.push("the cached app missed the region");
    await tab.send("Fetch.disable");
    // About can lose its optional counts without losing the list.
    await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      const get = window.fetch;
      window.fetch = (url, ...args) => url === "facts.json" ? Promise.reject(new Error("missing facts")) : get(url, ...args);
    ` });
    if (!routed) problems.push("no Coast parade with a route to open by its page address");
    else {
      const [lon, lat] = routePoint;
      await tab.send("Page.navigate", { url: `${OTHER}p/${routed.id}/#at=${lat},${lon}` });
      const shown = await tab.waitFor(`/Someone shared a spot with you/.test(document.querySelector('article.parade .spot')?.textContent ?? '')`, 15000);
      const want = spotHash(routed.id, lat, lon);
      const at = await tab.eval(`location.pathname + location.hash`);
      if (!shown) problems.push("a page address with #at= did not show the shared spot");
      if (at !== `/${want}`) problems.push(`the address became ${at}, expected /${want}`);
    }
    await tab.send("Page.navigate", { url: `${OTHER}?utm_source=x` });
    const card = `a.region-pick[href="${regionHash("mississippi/coast")}"]`;
    if (!(await tab.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 15000))) problems.push("a query string at the root did not show the picker");
    else {
      await tab.eval(`window.__noReload = true`);
      await tap(tab, card, true);
      const listed = await tab.waitFor(LIST_READY, 15000);
      const stayed = await tab.eval(`window.__noReload === true`);
      const home = await tab.eval(`localStorage.getItem('mambo-region')`);
      if (!listed) problems.push("tapping a region after a query string did not show its list");
      if (!stayed) problems.push("tapping a region after a query string reloaded the page");
      if (!String(home).includes(coastId)) problems.push(`the region tapped after a query string was not saved as home (${home})`);
    }
    problems.push(...tab.errors.map((e) => `console: ${e}`));
    results.tools.problems.push(...problems.map((p) => `page address: ${p}`));
    await tab.close();
  }

  // 2d. The tour: flows no other browser job drives, on the phone, at the second address.
  results.tour = await runTour({ chrome, emulate, device: DEVICES[0], origin: `http://127.0.0.1:${PORT}/`, data, coastId, routed, routePoint, busiestDay, build });
  // 2e. Reflow at 150 and 200 percent text, and keyboard focus (reflow.mjs).
  results.tour.push(...(await runReflow({ chrome, emulate, origin: `http://127.0.0.1:${PORT}/`, data, coastId, routed, busiestDay })));

  // 3. No signal. Wait until the phone has saved the site, then pull the plug on the server.
  {
    const tab = keep;
    let otherParade;
    const how = { path: packed ? "packs" : "old worker lists", notes: [], problems: [] };
    if (packed) {
      const region = `region:${coastId}`;
      await tab.send("Page.navigate", { url: `${BASE}#/regions` });
      const card = `a.region-pick[href="${regionHash("mississippi/coast")}"]`;
      if (!(await tab.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 15000))) how.problems.push("the region picker did not show the Coast card");
      else {
        await tap(tab, card, true);
        if (!(await tab.waitFor(LIST_READY, 15000))) how.problems.push("tapping the Coast card did not show its list");
      }
      // The header names the region; one tap opens the picker; switch to another place and back; save
      // the Coast from the picker, which saves its route maps as well as its list.
      const barText = `document.querySelector('[data-region-bar]')?.hidden === false && document.querySelector('[data-region-bar]').textContent`;
      const other = Object.values(data.regions).find((r) => r.slug !== "coast" && data.events.some((e) => e.region === r.id));
      if (other) {
        const bar = await tab.waitFor(`${barText} && /Mississippi/.test(document.querySelector('[data-region-bar]').textContent)`, 8000);
        if (!bar) how.problems.push("the header did not name the Coast with a way to change it");
        await tap(tab, "[data-region-bar]", true);
        const toNola = await tab.waitFor(`!!document.querySelector('a.region-pick[href="${regionHash(other.path)}"]')`, 8000);
        if (!toNola) how.problems.push("the bar did not open the picker");
        await tap(tab, `a.region-pick[href="${regionHash(other.path)}"]`, true);
        const switched = await tab.waitFor(`${LIST_READY} && ${barText} && !/Mississippi/.test(document.querySelector('[data-region-bar]').textContent)`, 15000);
        if (!switched) how.problems.push(`switching to ${other.name} from the header did not change the list and the bar`);
        const link = await tab.eval(`document.querySelector('ol.parades li a')?.getAttribute('href')`);
        otherParade = data.events.find((e) => e.region === other.id && paradeHash(e.id) === link);
        if (!otherParade) how.problems.push(`no parade link found in ${other.name}`);
        await tap(tab, "[data-region-bar]", true);
        await tab.waitFor(`!!document.querySelector('a.region-pick[href="${regionHash("mississippi/coast")}"]')`, 8000);
        await tap(tab, `a.region-pick[href="${regionHash("mississippi/coast")}"]`, true);
        const back = await tab.waitFor(`${LIST_READY} && ${barText} && /Mississippi/.test(document.querySelector('[data-region-bar]').textContent)`, 15000);
        if (!back) how.problems.push("switching back to the Coast did not change the list and the bar");
        await save(tab, "region-bar");
      }
      // Suggest my place: never on its own; the tap asks, the phone offers, No leaves things as they were,
      // Yes switches. A position in Mobile offers Mobile.
      const mobile = Object.values(data.regions).find((r) => r.slug === "mobile");
      if (mobile && packed) {
        await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: BASE.slice(0, -1) }).catch(() => {});
        await tab.send("Emulation.setGeolocationOverride", { latitude: 30.69, longitude: -88.05, accuracy: 20 });
        await tab.eval(`location.hash = '#/regions'`);
        await tab.waitFor(`!!document.querySelector('[data-action="suggest-region"]')`, 8000);
        const quiet = await tab.eval(`!document.querySelector('[data-suggest-text]')`);
        if (!quiet) how.problems.push("the picker guessed a place before Suggest my place was tapped");
        await tap(tab, '[data-action="suggest-region"]', true);
        const offered = await tab.waitFor(`(document.querySelector('[data-suggest-text]')?.textContent ?? '').includes(${JSON.stringify(`You look to be in ${mobile.name}`)}) && !!document.querySelector('[data-action="suggest-yes"]')`, 10000);
        if (!offered) how.problems.push("Suggest my place did not offer Mobile for a position in Mobile");
        await save(tab, "regions-suggest");
        await tap(tab, '[data-action="suggest-no"]', true);
        const declined = await tab.waitFor(`!document.querySelector('[data-suggest-text]')`, 4000);
        if (!declined) how.problems.push("No did not leave the picker as it was");
        await tap(tab, '[data-action="suggest-region"]', true);
        await tab.waitFor(`!!document.querySelector('[data-action="suggest-yes"]')`, 10000);
        await tap(tab, '[data-action="suggest-yes"]', true);
        const went = await tab.waitFor(`${LIST_READY} && ${barText} && document.querySelector('[data-region-bar]').textContent.includes(${JSON.stringify(mobile.name)})`, 15000);
        if (!went) how.problems.push("Yes did not show Mobile's list");
        await tap(tab, "[data-region-bar]", true);
        await tab.waitFor(`!!document.querySelector('a.region-pick[href="${regionHash("mississippi/coast")}"]')`, 8000);
        await tap(tab, `a.region-pick[href="${regionHash("mississippi/coast")}"]`, true);
        await tab.waitFor(`${LIST_READY} && /Mississippi/.test(document.querySelector('[data-region-bar]')?.textContent ?? '')`, 15000);
      }
      await tab.eval(`location.hash = '#/regions'`);
      const keepBtn = `document.querySelector('button[data-action="save-packs"][data-region="${coastId}"]')`;
      // Without map packs the pick itself can finish saving everything.
      const allSaved = `/All saved on this phone/.test([...document.querySelectorAll('.region-list li')].find((li) => li.querySelector('a[href="${regionHash("mississippi/coast")}"]'))?.textContent ?? '')`;
      if (!(await tab.waitFor(`!!${keepBtn} || ${allSaved}`, 8000))) how.problems.push("the Coast was neither saved nor available to save");
      else {
        if (await tab.eval(`!!${keepBtn}`)) await tap(tab, `button[data-action="save-packs"][data-region="${coastId}"]`, true);
        const all = await tab.waitFor(allSaved, 60000);
        if (!all) how.problems.push("the picker never said the Coast was all saved after Save for no signal");
        await save(tab, "regions-saved");
        const held = (await ask(tab, { type: "pack-status" }, ["status"], 5000))?.saved ?? [];
        const maps = parades.flatMap(needsOf).filter((id) => id.startsWith("map:"));
        if (maps.length && !maps.every((id) => held.includes(id))) how.problems.push("Save for no signal did not save every route map of the Coast");
      }
      await tab.eval(`location.hash = '#/'`);
      // A parade with a map, when the build has map packs: opening it saves its map.
      const withMap = carParade ?? parades.find((e) => needsOf(e).some((id) => id.startsWith("map:")));
      if (withMap) {
        await tab.eval(`location.hash = ${JSON.stringify(paradeHash(withMap.id))}`);
        if (!(await tab.waitFor(`document.querySelector('article.parade h1')`, 10000))) how.problems.push(`the parade with a map (${withMap.id}) did not open`);
      } else how.notes.push("the build has no map packs, so no parade with a map was opened");
      const listed = async () => (await ask(tab, { type: "pack-status" }, ["status"], 5000))?.saved?.includes(region);
      let isSaved = false;
      for (const until = Date.now() + 10000; !isSaved && Date.now() < until; await sleep(500)) isSaved = await listed();
      if (!isSaved) {
        how.notes.push(`pack-status did not list ${region} 10 s after the tap; asked the worker to save it (save-pack)`);
        const reply = await ask(tab, { type: "save-pack", packs: [region] }, ["saved", "save-failed"], 60000);
        isSaved = await listed();
        if (!isSaved && reply?.type === "save-failed") how.problems.push(`save-pack failed for ${reply.pack}: ${reply.reason}`);
      }
      if (!isSaved) how.problems.push(`pack-status never listed ${region}`);
      if (carParade) {
        // The parade's map is saved by opening it: wait until the worker lists it and the map code.
        const mapId = `map:${carGroup(carParade)}`;
        const hasMap = async () => { const s = (await ask(tab, { type: "pack-status" }, ["status"], 5000))?.saved ?? []; return s.includes(mapId) && s.includes("mapcode"); };
        let mapSaved = false;
        for (const until = Date.now() + 20000; !mapSaved && Date.now() < until; await sleep(500)) mapSaved = await hasMap();
        if (!mapSaved) how.problems.push(`pack-status never listed ${mapId} and mapcode`);
      }
      await tab.eval(`location.hash = '#/'`);
    }
    const saved = await tab.waitFor(`navigator.serviceWorker.ready.then(async () => {
      if (!navigator.serviceWorker.controller) return false;
      const names = (await caches.keys()).filter((k) => k.startsWith('mambo-') && k !== 'mambo-saved');
      if (!names.length) return false;
      return (await (await caches.open(names[0])).keys()).length;
    })`, 15000);
    server.kill();
    await new Promise((r) => server.once("exit", r));
    server = null;
    await tab.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const gone = await tab.eval(`fetch('/not-saved-${Date.now()}', { cache: 'no-store' }).then((r) => !r.ok, () => true)`);
    const steps = [];
    const step = async (label, go, ready, shot) => {
      await go();
      const ok = await tab.waitFor(ready, 8000);
      await sleep(250);
      const facts = await tab.eval(SCREEN_FACTS);
      if (shot) await save(tab, shot);
      steps.push({ label, ok: Boolean(ok), problems: [!ok && "did not show", ...screenProblems(facts)].filter(Boolean) });
    };
    const listed = await tab.eval(`document.querySelector('ol.parades li a')?.getAttribute('href') ?? null`);
    await tab.eval(`location.hash = '#/'`);
    await step("Parade list", () => tab.send("Page.reload", { ignoreCache: true }), LIST_READY, "offline-list");
    await step("A parade page", () => tab.eval(`location.hash = ${JSON.stringify(listed ?? `#/p/${parades[0].id}`)}`), `document.querySelector('article.parade h1')`, "offline-parade");
    if (carParade) {
      // The car and the person on the saved map with no signal; a tap moves the pin; "Put the pin back" undoes it.
      const spotOf = `JSON.parse(localStorage.getItem('mambo-parked') ?? 'null')`;
      await tab.eval(`localStorage.setItem('mambo-parked', JSON.stringify({ lat: ${TOUR_CAR.latitude}, lon: ${TOUR_CAR.longitude}, at: new Date().toISOString() }))`);
      await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: BASE.slice(0, -1) }).catch(() => {});
      await tab.send("Emulation.setGeolocationOverride", { ...TOUR_CAR, latitude: TOUR_CAR.latitude - 0.005 });
      await step("Where I parked, on the map", () => tab.eval(`location.hash = '#/parked'`), `!!document.querySelector('[data-parked-map] canvas') && !!document.querySelector('.map-car') && !!document.querySelector('.map-dot-me') && document.querySelector('[data-parked-map]').dataset.ring === 'on'`, "offline-parked-map");
      await tap(tab, "[data-parked-map]", true);
      const pinned = await tab.waitFor(`!!document.querySelector('[data-action="park-undo"]') && Math.abs(${spotOf}.lat - ${TOUR_CAR.latitude}) > 0.0001`, 6000);
      await tap(tab, '[data-action="park-undo"]', true);
      const undone = await tab.waitFor(`!document.querySelector('[data-action="park-undo"]') && Math.abs(${spotOf}.lat - ${TOUR_CAR.latitude}) < 1e-9`, 6000);
      steps.push({ label: "Tap the map to move the car pin, then put it back", ok: Boolean(pinned && undone), problems: [!pinned && "a tap on the map did not move the car pin", pinned && !undone && "Put the pin back did not restore the spot"].filter(Boolean) });
      await step("Parade map, with my car", () => tab.eval(`location.hash = ${JSON.stringify(paradeHash(carParade.id))}`), `!!document.querySelector('.map .map-car')`, "offline-parade-car");
      // "Pin my car here" is a mode: a plain tap on the map leaves the car where it is; in the mode one tap moves it.
      // The taps land low on the map, away from the car's label and the buttons.
      const mapTap = async () => {
        const r = await tab.eval(`(() => { const el = document.querySelector('.map'); el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.x + b.width * 0.6, y: b.y + b.height * 0.7 }; })()`);
        await sleep(200);
        await tab.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x, y: r.y }] });
        await tab.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      await mapTap();
      await sleep(400);
      const stayed = await tab.eval(`Math.abs(${spotOf}.lat - ${TOUR_CAR.latitude}) < 1e-9`);
      await tap(tab, '[data-action="map-pin"]', true);
      const armed = await tab.eval(`document.querySelector('[data-action="map-pin"]')?.getAttribute('aria-pressed') === 'true'`);
      await mapTap();
      const moved = await tab.waitFor(`Math.abs(${spotOf}.lat - ${TOUR_CAR.latitude}) > 0.0001 && document.querySelector('[data-action="map-pin"]')?.getAttribute('aria-pressed') === 'false'`, 6000);
      await tab.eval(`localStorage.setItem('mambo-parked', JSON.stringify({ lat: ${TOUR_CAR.latitude}, lon: ${TOUR_CAR.longitude}, at: new Date().toISOString() }))`);
      steps.push({ label: "Pin my car here on a parade map: a plain tap does nothing, the mode moves it", ok: Boolean(stayed && armed && moved), problems: [!stayed && "a plain tap on the parade map moved the car", !armed && "Pin my car here did not arm", armed && !moved && "a tap in the pin mode did not move the car"].filter(Boolean) });
      // Suggest my place with no signal: the Coast's own position offers the Coast, with no network.
      await tab.send("Emulation.setGeolocationOverride", TOUR_CAR);
      await step("Suggest my place, no signal", async () => { await tab.eval(`location.hash = '#/regions'`); await tab.waitFor(`!!document.querySelector('[data-action="suggest-region"]')`, 8000); await tap(tab, '[data-action="suggest-region"]', true); }, `/You look to be in Mississippi/.test(document.querySelector('[data-suggest-text]')?.textContent ?? '')`, "offline-suggest");
    }
    await step("Region picker, what is saved", () => tab.eval(`location.hash = '#/regions'`), `/All saved on this phone/.test([...document.querySelectorAll('.region-list')].map((l) => l.textContent).join(' '))`, "offline-regions");
    await step("Header names the region", () => tab.eval(`location.hash = '#/'`), `document.querySelector('[data-region-bar]')?.hidden === false && /Mississippi/.test(document.querySelector('[data-region-bar]').textContent)`, null);
    // A page address and a short region address, answered from the saved copy: the app reads the path.
    for (const suffix of ["/", ""]) {
      if (routed) await step(`/p/${routed.id}${suffix}, no signal`, () => tab.send("Page.navigate", { url: `${BASE}p/${routed.id}${suffix}` }), `document.querySelector('article.parade h1')?.textContent === ${JSON.stringify(routed.name)} && location.hash === ${JSON.stringify(paradeHash(routed.id))}`, null);
      await step(`/mississippi/coast${suffix}, no signal`, () => tab.send("Page.navigate", { url: `${BASE}mississippi/coast${suffix}` }), `document.querySelector('[data-region-bar]')?.hidden === false && /Mississippi/.test(document.querySelector('[data-region-bar]').textContent) && location.pathname === '/' && location.hash === ${JSON.stringify(regionHash("mississippi/coast"))} && !!document.querySelector('ol.parades li a')`, null);
    }
    await step("A day page", () => tab.eval(`location.hash = ${JSON.stringify(dayHash(busiestDay))}`), `document.querySelector('section.day h1')`, "offline-day");
    await step("Throw bingo", () => tab.eval(`location.hash = '#/bingo'`), `document.querySelector('.bingo-card')`, null);
    await step("First-timer card", () => tab.eval(`location.hash = '#/first-time'`), `document.querySelector('section.first-timer h1')`, "offline-first-time");
    if (otherParade) {
      await step("A parade link in another saved division", () => tab.eval(`location.hash = ${JSON.stringify(paradeHash(otherParade.id))}`),
        `document.querySelector('article.parade h1')?.textContent === ${JSON.stringify(otherParade.name)}`, null);
    }
    await step("About", () => tab.eval(`location.hash = '#/about'`), `document.querySelector('section.about h1')`, null);
    const errors = tab.errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/.test(e));
    results.offline = { saved: saved || 0, gone, steps, errors, how, problems: [...how.problems, !saved && "site was never saved for offline use", !gone && "the network was still reachable", ...steps.flatMap((s) => s.problems.map((p) => `${s.label}: ${p}`)), ...errors.map((e) => `console: ${e}`)].filter(Boolean) };
    await tab.close();
  }
} finally {
  server?.kill();
  await chrome.close();
}

// ---- report ----
const s = results.slow, o = results.offline;
const t = results.tools;
const failed = [s.problems, ...results.devices.map((d) => d.problems), t.problems, ...results.tour.map((st) => st.problems), o.problems].filter((p) => p.length).length;
const verdict = (p) => (p.length ? `FAIL: ${p.join("; ")}` : "pass");
const md = [
  "## Real phone, real Chrome",
  "",
  failed
    ? `**${failed} check(s) failed.**`
    : `Every device loaded the list, fit the screen, opened a parade on a tap, and **kept working with the server switched off**.`,
  "",
  "### Slow signal: a cold first visit",
  "",
  `Phone on throttled 4G (1.6 Mbps, 150 ms) with a 4x slower CPU, nothing saved yet.`,
  "",
  "| List on screen | Over the wire | Requests | Parades listed | Result |",
  "|---:|---:|---:|---:|---|",
  `| **${(s.ms / 1000).toFixed(2)} s** (budget ${SLOW_BUDGET_MS / 1000} s) | ${kb(s.bytes)} KB | ${s.requests} | ${s.rows} | ${verdict(s.problems)} |`,
  "",
  "### Devices, with signal",
  "",
  "| Device | Screen | Parades listed | Tapped and opened | Sources | Result |",
  "|---|---|---:|---|---:|---|",
  ...results.devices.map((d) => `| ${d.label} | ${d.w} x ${d.h} @${d.dpr}x${d.touch ? ", touch" : ""} | ${d.rows} | ${d.opened ?? "nothing"} | ${d.sources} | ${verdict(d.problems)} |`),
  "",
  "Each screen is also checked for: no sideways scrolling, page language set, one main heading, every control named, every image described, no bright controls in dark mode, text contrast at WCAG AA or better, no console errors.",
  "",
  "### Tools for the wait and the walk back",
  "",
  "| Tool | What happened | Result |",
  "|---|---|---|",
  `| Light and dark switch | tapped it on the list: ${t.theme ? "dark, kept after a reload, then light again" : "did not switch"} | ${verdict(t.problems.filter((p) => /switch|dark/.test(p)))} |`,
  `| Throw bingo | tapped the top row: ${t.bingo || "no bingo"}; still ticked after a reload | ${verdict(t.problems.filter((p) => /bingo/.test(p)))} |`,
  `| Where I parked | saved the spot, then a faked walk about 1,800 feet south: ${t.back || "no direction"} | ${verdict(t.problems.filter((p) => /spot|walking|location|Try again|position/.test(p)))} |`,
  `| Page addresses | opened a region with a hash-only app, a shared spot without facts, and the root with a query string, then tapped a region | ${verdict(t.problems.filter((p) => p.startsWith("page address")))} |`,
  ...(t.problems.some((p) => p.startsWith("console")) ? ["", `Console errors: ${t.problems.filter((p) => p.startsWith("console")).join("; ")}`] : []),
  "",
  "### The tour",
  "",
  "| Step | Result |",
  "|---|---|",
  ...results.tour.map((st) => `| ${st.label} | ${verdict(st.problems)} |`),
  "",
  `Driven by their own checks, so not repeated here: ${COVERED_ELSEWHERE.map(([what, who]) => `${what} (${who})`).join("; ")}.`,
  "",
  "### No signal",
  "",
  `Saved by: **${o.how.path}**${o.how.path === "packs" ? " (the Coast picked with a tap, then a parade with a map when the build has one, until the worker listed the region)" : ""}.${o.how.notes.length ? " " + o.how.notes.join("; ") + "." : ""}`,
  "",
  `The phone had saved **${o.saved} files**. Then the web server was **stopped** and the phone set offline${o.gone ? " (confirmed: a fresh request failed)" : ""}.`,
  "",
  "| Screen, offline | Result |",
  "|---|---|",
  `| Saving before going offline | ${verdict(o.how.problems)} |`,
  ...o.steps.map((st) => `| ${st.label} | ${verdict(st.problems)} |`),
  ...(o.errors.length ? ["", `Console errors offline: ${o.errors.join("; ")}`] : []),
  "",
  `Screenshots (${shots.length}): ${shots.map((n) => `\`${n}\``).join(", ")}. Download them from this run's **phone-screenshots** artifact.`,
].join("\n");
publish(reportName(process.env), md);
process.exitCode = failed ? 1 : 0;
