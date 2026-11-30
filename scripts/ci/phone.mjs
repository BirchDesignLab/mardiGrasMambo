// CI: the built site on real (headless) Chrome, the way people will use it on parade day.
//
// 1. Slow signal: a cold first visit on a phone over throttled 4G with a 4x slower CPU.
//    Times how long until the parade list is on screen, and counts the bytes.
// 2. Phones and a desk: for each device, load the list, check it fits the screen, says
//    "Not official", logs no errors and passes a few basic accessibility checks (text contrast
//    among them); then tap the first parade like a thumb would and check its page opens with
//    its sources.
// 3. Tools: tick a bingo line and reload; save a parked spot, fake a walk away with an emulated
//    position and expect it to point back; turn night mode on and off.
// 4. No signal: stop the web server outright, reload, and walk the list, a parade page, a day
//    page, throw bingo, the first-timer card and the About page from what the phone saved on the first visit.
//
// Screenshots go to ci-out/ for the workflow to upload. Build first: npm run build
//   node scripts/ci/phone.mjs            (CHROME=path to pick the browser)
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./chrome.mjs";
import { CONTRAST } from "./contrast.mjs";
import { outDir, publish, kb } from "./publish.mjs";
import { season } from "../../lib/season.mjs";
import { currentSeasonYear } from "../../lib/view-model.mjs";
import { dayHash } from "../../lib/links.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const PORT = 4199;
const BASE = `http://localhost:${PORT}/`;
const SLOW_BUDGET_MS = 6000; // list on screen, slow 4G, 4x slower CPU
const data = JSON.parse(readFileSync(`${root}data/parades.json`, "utf8"));
const parades = data.parades;
// The season's busiest day: the day page has the most to draw there.
const seasonRows = season(data, currentSeasonYear(data, new Date().toISOString().slice(0, 10)));
const perDay = Object.groupBy(seasonRows, (r) => r.date);
const busiestDay = Object.keys(perDay).sort((a, b) => perDay[b].length - perDay[a].length || (a < b ? -1 : 1))[0];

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

// Tap (or click) the middle of the element `selector` matches, after scrolling it into view.
async function tap(tab, selector, touch) {
  const box = await tab.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
    el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 20), text: el.textContent }; })()`);
  if (!box) return null;
  await sleep(150);
  if (touch) {
    await tab.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
    await tab.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await tab.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
    await tab.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
  }
  return box;
}

// What every screen should hold up to, whatever the device.
const SCREEN_FACTS = `(() => {
  const named = (el) => (el.getAttribute('aria-label') || el.textContent || el.title || el.querySelector('img[alt]')?.alt || '').trim();
  const controls = [...document.querySelectorAll('a[href], button, select, input:not([type=hidden]), textarea')].filter((el) => el.offsetParent !== null);
  return {
    overflow: document.documentElement.scrollWidth - innerWidth,
    notOfficial: [...document.querySelectorAll('.not-official')].some((el) => el.offsetParent !== null && /not official/i.test(el.textContent)),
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
    !f.notOfficial && `"Not official" not showing`,
    !f.lang && "page language not set",
    f.h1s !== 1 && `${f.h1s} main headings (want 1)`,
    f.unnamed.length > 0 && `${f.unnamed.length} control(s) with no name: ${f.unnamed[0]}`,
    f.noAlt > 0 && `${f.noAlt} image(s) without alt text`,
    f.glaring > 0 && `${f.glaring} form control(s) stay bright white in dark mode`,
    f.lowContrast?.length > 0 && `${f.lowContrast.length} text(s) below contrast AA, first "${f.lowContrast[0].text}" at ${f.lowContrast[0].ratio}:1 (needs ${f.lowContrast[0].need})`,
  ].filter(Boolean);
}

const results = { slow: null, devices: [], tools: null, offline: null };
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
    await tab.send("Page.navigate", { url: BASE });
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
    await tab.send("Page.navigate", { url: BASE });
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

    // Where I parked: save the spot, walk 550 m south, expect "north" and a distance.
    const car = { latitude: 30.396, longitude: -88.8853, accuracy: 8 };
    await tab.send("Browser.grantPermissions", { permissions: ["geolocation"], origin: BASE.slice(0, -1) }).catch(() => {});
    await tab.send("Emulation.setGeolocationOverride", car);
    await tab.send("Page.navigate", { url: `${BASE}#/parked` });
    await tab.waitFor(`document.querySelector('[data-action="park-here"]')`, 8000);
    await tap(tab, `[data-action="park-here"]`, true);
    const savedSpot = await tab.waitFor(`document.querySelector('.parked p')?.textContent.startsWith('Spot saved') && document.querySelector('[data-action="park-clear"]')`, 8000);
    await tab.send("Emulation.setGeolocationOverride", { ...car, latitude: car.latitude - 0.005 });
    const back = await tab.waitFor(`(() => { const t = document.querySelector('.parked-far')?.textContent ?? ''; return /north/.test(t) && /mile|feet/.test(t) && t; })()`, 8000);
    await save(tab, "tools-parked");
    if (!savedSpot) problems.push("saving the spot did not work");
    if (!back) problems.push("walking away did not point back north with a distance");

    // Night mode: tap it, expect a black screen and bigger type, then turn it off again.
    await tab.send("Page.navigate", { url: BASE });
    await tab.waitFor(LIST_READY, 10000);
    await tap(tab, `[data-action="night"]`, true);
    const night = await tab.waitFor(`(() => { const r = document.documentElement; return r.classList.contains('night') && getComputedStyle(document.body).backgroundColor === 'rgb(0, 0, 0)' && parseFloat(getComputedStyle(r).fontSize) >= 19 && getComputedStyle(r).fontSize; })()`, 4000);
    await tab.eval(`scrollTo(0, 0)`);
    await save(tab, "tools-night");
    const nightLow = night ? await tab.eval(CONTRAST) : [];
    if (nightLow?.length) problems.push(`night mode: ${nightLow.length} text(s) below contrast AA, first "${nightLow[0].text}" at ${nightLow[0].ratio}:1`);
    await tap(tab, `[data-action="night"]`, true);
    const off = await tab.waitFor(`!document.documentElement.classList.contains('night')`, 4000);
    if (!night) problems.push("night mode did not turn the screen black with bigger type");
    if (!off) problems.push("night mode did not turn off");
    problems.push(...tab.errors.map((e) => `console: ${e}`));
    results.tools = { bingo, back, night, problems };
    await tab.close();
  }

  // 3. No signal. Wait until the phone has saved the site, then pull the plug on the server.
  {
    const tab = keep;
    const saved = await tab.waitFor(`navigator.serviceWorker.ready.then(async () => {
      if (!navigator.serviceWorker.controller) return false;
      const names = (await caches.keys()).filter((k) => k.startsWith('mambo-'));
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
    await step("A day page", () => tab.eval(`location.hash = ${JSON.stringify(dayHash(busiestDay))}`), `document.querySelector('section.day h1')`, "offline-day");
    await step("Throw bingo", () => tab.eval(`location.hash = '#/bingo'`), `document.querySelector('.bingo-card')`, null);
    await step("First-timer card", () => tab.eval(`location.hash = '#/first-time'`), `document.querySelector('section.first-timer h1')`, "offline-first-time");
    await step("About", () => tab.eval(`location.hash = '#/about'`), `document.querySelector('section.about h1')`, null);
    const errors = tab.errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/.test(e));
    results.offline = { saved: saved || 0, gone, steps, errors, problems: [!saved && "site was never saved for offline use", !gone && "the network was still reachable", ...steps.flatMap((s) => s.problems.map((p) => `${s.label}: ${p}`)), ...errors.map((e) => `console: ${e}`)].filter(Boolean) };
    await tab.close();
  }
} finally {
  server?.kill();
  await chrome.close();
}

// ---- report ----
const s = results.slow, o = results.offline;
const t = results.tools;
const failed = [s.problems, ...results.devices.map((d) => d.problems), t.problems, o.problems].filter((p) => p.length).length;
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
  "Each screen is also checked for: no sideways scrolling, \"Not official\" in view, page language set, one main heading, every control named, every image described, no bright controls in dark mode, text contrast at WCAG AA or better, no console errors.",
  "",
  "### Tools for the wait and the walk back",
  "",
  "| Tool | What happened | Result |",
  "|---|---|---|",
  `| Throw bingo | tapped the top row: ${t.bingo || "no bingo"}; still ticked after a reload | ${verdict(t.problems.filter((p) => /bingo/.test(p)))} |`,
  `| Where I parked | saved the spot, then a faked walk 550 m south: ${t.back || "no direction"} | ${verdict(t.problems.filter((p) => /spot|walking/.test(p)))} |`,
  `| Night mode | black screen, type at ${t.night || "?"} | ${verdict(t.problems.filter((p) => /night/.test(p)))} |`,
  ...(t.problems.some((p) => p.startsWith("console")) ? ["", `Console errors: ${t.problems.filter((p) => p.startsWith("console")).join("; ")}`] : []),
  "",
  "### No signal",
  "",
  `After one visit the phone had saved **${o.saved} files**. Then the web server was **stopped** and the phone set offline${o.gone ? " (confirmed: a fresh request failed)" : ""}.`,
  "",
  "| Screen, offline | Result |",
  "|---|---|",
  ...o.steps.map((st) => `| ${st.label} | ${verdict(st.problems)} |`),
  ...(o.errors.length ? ["", `Console errors offline: ${o.errors.join("; ")}`] : []),
  "",
  `Screenshots (${shots.length}): ${shots.map((n) => `\`${n}\``).join(", ")}. Download them from this run's **phone-screenshots** artifact.`,
].join("\n");
publish("phone", md);
process.exitCode = failed ? 1 : 0;
