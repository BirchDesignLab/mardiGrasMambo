// A tiny headless Chrome driver over the DevTools protocol, using Node's built-in WebSocket.
// Nothing to install: GitHub's Ubuntu runners come with Chrome, and so do most desks.
// Set CHROME to a browser path to override the search.
import { regionHash, stateHash, townsHash } from "../../lib/links.mjs";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  "google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  return CANDIDATES.find((c) => {
    if (c.includes("/")) return existsSync(c);
    try {
      execFileSync(process.platform === "win32" ? "where" : "which", [c], { stdio: "pipe" });
      return true;
    } catch {
      return false;
    }
  });
}

// `profile` reuses that folder (made if missing): a later launch on it finds what the browser kept.
// `flags` are more switches for the browser.
export async function launch({ profile: given, flags = [] } = {}) {
  const path = findChrome();
  if (!path) throw new Error("No Chrome found; set CHROME to its path.");
  if (given) mkdirSync(given, { recursive: true });
  const profile = given ?? mkdtempSync(join(tmpdir(), "mambo-chrome-"));
  const args = [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    ...(process.platform === "linux" ? ["--no-sandbox"] : []), ...flags,
    "about:blank",
  ];
  const proc = spawn(path, args, { stdio: ["ignore", "ignore", "pipe"] });
  // A browser that does not come up is killed, so a failed start leaves nothing running.
  const giveUp = (error) => { proc.kill(); throw error; };
  const wsUrl = await new Promise((resolve, reject) => {
    let err = "";
    const timer = setTimeout(() => reject(new Error(`Chrome did not start: ${err}`)), 45000);
    proc.stderr.on("data", (d) => {
      err += d;
      const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.once("exit", () => { clearTimeout(timer); reject(new Error(`Chrome exited before it was ready: ${err}`)); });
  }).catch(giveUp);
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome's debugging socket did not open")), 15000);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Chrome's debugging socket failed to open")); }, { once: true });
  }).catch(giveUp);

  let seq = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    } else {
      for (const f of listeners) f(m);
    }
  });
  // A socket that closes answers every call still waiting with an error, so nothing waits for good.
  ws.addEventListener("close", () => {
    for (const { reject } of pending.values()) reject(new Error("Chrome's debugging socket closed"));
    pending.clear();
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new Error("Chrome's debugging socket is closed"));
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  // A fresh tab, with console errors and uncaught exceptions collected into `errors`. `on(method, fn)`
  // hears the tab's own protocol events, such as Network.requestWillBeSent.
  async function newTab() {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const errors = [];
    const heard = new Map();
    const onMessage = (m) => {
      if (m.sessionId !== sessionId) return;
      for (const fn of heard.get(m.method) ?? []) fn(m.params);
      if (m.method === "Runtime.exceptionThrown") {
        const d = m.params.exceptionDetails;
        errors.push(d.exception?.description?.split("\n")[0] ?? d.text);
      }
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
        errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
      }
      if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
        errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ""}`.trim());
      }
    };
    listeners.add(onMessage);
    const tab = {
      errors,
      send: (method, params) => send(method, params, sessionId),
      on(method, fn) {
        if (!heard.has(method)) heard.set(method, []);
        heard.get(method).push(fn);
      },
      async eval(expression) {
        const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      },
      // Polls `expression` until it is truthy; returns its value, or null after `ms`.
      async waitFor(expression, ms = 10000) {
        const until = Date.now() + ms;
        while (Date.now() < until) {
          const v = await tab.eval(expression).catch(() => null);
          if (v) return v;
          await sleep(100);
        }
        return null;
      },
      // `format` is png (the default), jpeg or webp; `quality` (0 to 100) applies to the last two.
      async screenshot({ format = "png", quality } = {}) {
        const { data } = await send("Page.captureScreenshot", { format, ...(quality === undefined ? {} : { quality }) }, sessionId);
        return Buffer.from(data, "base64");
      },
      async close() {
        listeners.delete(onMessage);
        await send("Target.closeTarget", { targetId }).catch(() => {});
      },
    };
    await tab.send("Runtime.enable");
    await tab.send("Log.enable");
    await tab.send("Page.enable");
    await tab.send("Network.enable");
    return tab;
  }

  // keepProfile leaves the folder for the next launch, once the browser has let go of it.
  async function close({ keepProfile = false } = {}) {
    const exited = proc.exitCode !== null || proc.signalCode !== null ? Promise.resolve() : new Promise((r) => proc.once("exit", r));
    // A browser that does not answer is killed below, not waited on.
    let timer;
    try {
      await Promise.race([send("Browser.close"), new Promise((r) => { timer = setTimeout(r, 5000); })]);
    } catch { /* already gone */ }
    clearTimeout(timer);
    if (keepProfile) {
      // A kept profile is reopened: let the browser finish writing it (local storage is written
      // late, on shutdown) before anything is killed. Killed only if it hangs.
      const done = await Promise.race([exited.then(() => true), sleep(15000).then(() => false)]);
      if (!done) proc.kill();
      await Promise.race([exited, sleep(5000)]);
      await sleep(1000); // its helper processes go after it
      return;
    }
    proc.kill();
    await sleep(300);
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows can hold it a moment; it is in the temp folder */ }
  }

  return { newTab, close };
}

// Tap (or click) the middle of the element `selector` matches, after scrolling it into view.
export async function tap(tab, selector, touch) {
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

// The picker as a person uses it: State, then Region (the pick, which saves its list), then all of its towns.
// `path` is "mississippi/coast". True once the region's list is up.
export async function pickPlace(tab, path, touch = true) {
  const last = async (selector) => (await tab.waitFor(`!!document.querySelector(${JSON.stringify(selector)})`, 15000)) && tap(tab, selector, touch);
  await tab.eval(`location.hash = '#/regions'`);
  return Boolean(
    (await last(`a[href="${stateHash(path.split("/")[0])}"]`)) &&
    (await last(`a.region-pick[href="${townsHash(path)}"]`)) &&
    (await last(`a[href="${regionHash(path)}"]`)) &&
    (await tab.waitFor(`document.querySelectorAll('ol.parades li').length`, 15000)));
}
