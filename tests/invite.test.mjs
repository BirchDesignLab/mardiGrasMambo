import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { platformOf, inviteFor, nextInviteStore, persistMoment, readiness } from "../lib/offline.mjs";
import { inviteView, readyStripView } from "../lib/views.mjs";

const EM = String.fromCharCode(0x2014);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1";
const IPHONE_EDGE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/124.0.2478.50 Mobile/15E148 Safari/605.1.15";
const IPHONE_FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/125.0 Mobile/15E148 Safari/605.1.15";
const IPAD_AS_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const IPHONE_FACEBOOK = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0.0.0;FBBV/1;FBDV/iPhone14,2]";
const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0.0.0 (iPhone14,2; iOS 17_4)";
const IPHONE_LINE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/13.9.0";
const IPHONE_TIKTOK = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_35.0.0 BytedanceWebview/d8a21c6";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const ANDROID_SAMSUNG = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0";
const ANDROID_EDGE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 EdgA/124.0.2478.62";
const ANDROID_FACEBOOK = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0.0.0.0;]";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

test("platformOf: the system and the browser, from the user agent", () => {
  const is = (userAgent, os, browser, extra = {}) => assert.deepEqual(platformOf({ userAgent, ...extra }), { os, browser, inApp: false, installed: false }, userAgent);
  is(IPHONE, "ios", "safari");
  is(IPHONE_CHROME, "ios", "chrome");
  is(IPHONE_EDGE, "ios", "edge");
  is(IPHONE_FIREFOX, "ios", "firefox");
  is(ANDROID_CHROME, "android", "chrome");
  is(ANDROID_SAMSUNG, "android", "samsung");
  is(ANDROID_FIREFOX, "android", "firefox");
  is(ANDROID_EDGE, "android", "edge");
  is(DESKTOP, "other", "chrome");
  is(undefined, "other", "other");
});

test("platformOf: an iPad that calls itself a Macintosh is iOS when it has a touch screen", () => {
  assert.deepEqual(platformOf({ userAgent: IPAD_AS_MAC, touchPoints: 5 }), { os: "ios", browser: "safari", inApp: false, installed: false });
  assert.equal(platformOf({ userAgent: IPAD_AS_MAC, touchPoints: 0 }).os, "other");
  assert.equal(platformOf({ userAgent: IPAD_AS_MAC }).os, "other");
});

test("platformOf: in-app browsers are told by their tokens, and are never named as a browser", () => {
  for (const ua of [IPHONE_FACEBOOK, IPHONE_INSTAGRAM, IPHONE_LINE, IPHONE_TIKTOK, ANDROID_FACEBOOK]) {
    const p = platformOf({ userAgent: ua });
    assert.equal(p.inApp, true, ua);
    assert.equal(p.browser, "other", ua);
  }
  assert.equal(platformOf({ userAgent: IPHONE_FACEBOOK }).os, "ios");
  assert.equal(platformOf({ userAgent: ANDROID_FACEBOOK }).os, "android");
  assert.equal(platformOf({ userAgent: IPHONE }).inApp, false);
});

test("platformOf: installed when the page runs as an installed app", () => {
  assert.equal(platformOf({ userAgent: IPHONE, standalone: true }).installed, true);
  assert.equal(platformOf({ userAgent: ANDROID_CHROME, displayStandalone: true }).installed, true);
  assert.equal(platformOf({ userAgent: ANDROID_CHROME, standalone: false, displayStandalone: false }).installed, false);
  assert.equal(platformOf({ userAgent: ANDROID_CHROME, standalone: undefined }).installed, false);
});

const NOW = Date.UTC(2027, 0, 20, 12);
const DAY = 86400000;
const ios = { os: "ios", browser: "safari", inApp: false, installed: false };
const android = { os: "android", browser: "chrome", inApp: false, installed: false };
const ask = (over = {}) => inviteFor({ platform: ios, saveCount: 1, saving: false, store: { shown: 0, last: null, done: false }, now: NOW, hasPrompt: false, ...over });

test("inviteFor: iOS gets the steps, in Safari and in Chrome, Edge and Firefox", () => {
  assert.equal(ask(), "ios");
  for (const browser of ["chrome", "edge", "firefox"]) assert.equal(ask({ platform: { ...ios, browser } }), "ios", browser);
  assert.equal(ask({ platform: { ...ios, browser: "other" } }), null, "a browser nobody has checked");
});

test("inviteFor: Android gets the prompt when one is held, else the menu", () => {
  assert.equal(ask({ platform: android, hasPrompt: true }), "android-prompt");
  assert.equal(ask({ platform: android, hasPrompt: false }), "android-menu");
  assert.equal(ask({ platform: { ...android, browser: "samsung" } }), "android-menu");
  assert.equal(ask({ platform: { ...android, browser: "firefox" }, hasPrompt: true }), "android-prompt");
});

test("inviteFor: nothing on a desktop, before the first save, while saving, once installed or in an in-app browser", () => {
  assert.equal(ask({ platform: { os: "other", browser: "chrome", inApp: false, installed: false }, hasPrompt: true }), null);
  assert.equal(ask({ platform: null }), null);
  assert.equal(ask({ saveCount: 0 }), null);
  assert.equal(ask({ saving: true }), null);
  assert.equal(ask({ platform: { ...ios, installed: true } }), null);
  assert.equal(ask({ platform: { ...android, installed: true }, hasPrompt: true }), null);
  assert.equal(ask({ platform: { ...ios, inApp: true } }), null);
  assert.equal(ask({ platform: { ...android, inApp: true } }), null);
});

test("inviteFor: quiet for 14 days after a dismissal, after 3 showings, and once done", () => {
  const store = (over) => ({ shown: 1, last: null, done: false, ...over });
  assert.equal(ask({ store: store({ last: NOW - 13 * DAY }) }), null);
  assert.equal(ask({ store: store({ last: NOW - 14 * DAY }) }), "ios", "the fourteenth day is over");
  assert.equal(ask({ store: store({ shown: 2 }) }), "ios");
  assert.equal(ask({ store: store({ shown: 3 }) }), null);
  assert.equal(ask({ store: store({ shown: 9 }) }), null);
  assert.equal(ask({ store: store({ done: true }) }), null);
  assert.equal(ask({ store: undefined }), "ios", "no store yet is a store with nothing in it");
  assert.equal(ask({ store: { shown: "x", last: "y" } }), "ios", "a damaged store is read as empty");
});

test("nextInviteStore: shown counts, dismissed starts the quiet days, installed is done", () => {
  const empty = { shown: 0, last: null, done: false };
  assert.deepEqual(nextInviteStore(empty, "shown", NOW), { shown: 1, last: null, done: false });
  assert.deepEqual(nextInviteStore({ shown: 1, last: null, done: false }, "shown", NOW), { shown: 2, last: null, done: false });
  assert.deepEqual(nextInviteStore({ shown: 2, last: null, done: false }, "dismissed", NOW), { shown: 2, last: NOW, done: false });
  assert.deepEqual(nextInviteStore({ shown: 2, last: NOW, done: false }, "installed", NOW), { shown: 2, last: NOW, done: true });
  assert.deepEqual(nextInviteStore(undefined, "shown", NOW), { shown: 1, last: null, done: false });
  assert.deepEqual(nextInviteStore(empty, "unknown", NOW), empty);
  const kept = { shown: 1, last: null, done: false };
  nextInviteStore(kept, "dismissed", NOW);
  assert.deepEqual(kept, { shown: 1, last: null, done: false }, "the old store is not changed");
});

test("persistMoment: after the first save the person tapped, and on every launch from the home screen", () => {
  assert.equal(persistMoment({ explicitSave: true, standalone: false, asked: false }), true);
  assert.equal(persistMoment({ explicitSave: false, standalone: false, asked: false }), false, "nothing is asked of a phone that has saved nothing");
  assert.equal(persistMoment({ explicitSave: true, standalone: false, asked: true }), false, "once is enough in a tab");
  assert.equal(persistMoment({ explicitSave: false, standalone: true, asked: true }), true, "every launch from the home screen");
  assert.equal(persistMoment({ explicitSave: false, standalone: true, asked: false }), true);
});

// ---- the words and the parts ----

test("inviteView: the iPhone steps, the Android button and the menu line, each with Dismiss", () => {
  const i = inviteView("ios");
  assert.match(i, /Keep it for parade day: tap Share, then Add to Home Screen\. If you do not see it, tap Edit Actions\./);
  assert.match(i, /<button type="button" data-action="dismiss-invite">Dismiss<\/button>/);
  const p = inviteView("android-prompt");
  assert.match(p, /<button type="button" data-action="install-app">Install Mambo<\/button>/);
  assert.match(p, /data-action="dismiss-invite"/);
  assert.match(inviteView("android-prompt", { name: "Parades <b>" }), /Install Parades &lt;b&gt;</);
  const m = inviteView("android-menu");
  assert.match(m, /Keep it for parade day: open the browser menu, then Install app or Add to Home screen\./);
  assert.doesNotMatch(m, /data-action="install-app"/);
  assert.match(m, /data-action="dismiss-invite"/);
  assert.equal(inviteView(null), "");
  assert.equal(inviteView("other"), "");
  for (const o of [i, p, m]) assert.ok(!o.includes(EM));
});

const STRIP = {
  state: "ready", line: "Ready for no signal. List from Fri, Jan 30.", action: null,
  parts: [{ label: "The page", ok: true }], notes: ["Checked on this phone at 5:42 pm."],
};

test("readyStripView: the invite is a second line under the strip right after a save, and inside the detail otherwise", () => {
  const plain = readyStripView(STRIP);
  assert.doesNotMatch(plain, /data-invite/);
  const line = readyStripView(STRIP, { invite: { detail: "ios", line: "ios" } });
  assert.match(line, /<div class="note" data-invite="ios">/);
  assert.ok(line.indexOf('data-invite="ios"') < line.indexOf('<ul id="ready-detail"'), "the line is outside the detail");
  assert.equal((line.match(/data-action="dismiss-invite"/g) ?? []).length, 1, "one invite, not two");
  const detail = readyStripView(STRIP, { invite: { detail: "android-menu", line: null } });
  assert.ok(detail.indexOf('data-invite="android-menu"') > detail.indexOf('<ul id="ready-detail"'), "inside the detail");
  assert.match(detail, /<li>\s*<div class="note" data-invite="android-menu">/);
  assert.equal((detail.match(/data-action="dismiss-invite"/g) ?? []).length, 1);
  const none = readyStripView(STRIP, { invite: { detail: null, line: null } });
  assert.doesNotMatch(none, /data-invite/);
});

test("readyStripView: the iPhone steps are not said twice when the strip already gives them", () => {
  const atRisk = { ...STRIP, state: "at-risk", action: { kind: "steps", label: "Add to Home Screen", text: "Tap Share, then Add to Home Screen." } };
  const h = readyStripView(atRisk, { invite: { detail: "ios", line: "ios" } });
  assert.match(h, /data-ready-steps/);
  assert.doesNotMatch(h, /data-invite/);
});

test("an in-app browser: the strip cannot save and says to open Safari or Chrome, with Copy link", () => {
  const p = platformOf({ userAgent: IPHONE_FACEBOOK });
  const r = readiness({ need: ["region:ms-coast"], packs: {}, platform: p, inApp: p.inApp });
  assert.equal(r.state, "cannot-save");
  assert.equal(r.line, "This browser will not keep a copy for no signal. Open this page in Safari or Chrome.");
  assert.deepEqual(r.action, { kind: "copy-link", label: "Copy link" });
});

// ---- the page side: site/offline.mjs ----

const pageSource = readFileSync(new URL("../site/offline.mjs", import.meta.url), "utf8");
async function loadPageOffline() {
  const lib = new URL("../lib/offline.mjs", import.meta.url).href;
  const src = pageSource.replace('"./lib/offline.mjs"', JSON.stringify(lib));
  return import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}#${Math.random()}`);
}

const BUILD = {
  version: "v1", built: "2026-01-30T15:00:00.000Z",
  packs: { core: { files: [["index.html", "h", 10]] }, "region:ms-coast": { files: [["data/r/ms-coast/events.json", "h", 100]] } },
  needs: { kings: ["region:ms-coast"] },
};
const CONFIG = { storagePrefix: "test-", timeZone: "America/Chicago", shortName: "Mambo" };
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const GLOBALS = ["navigator", "window", "document", "caches", "localStorage"];
const ORIGINAL = Object.fromEntries(GLOBALS.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}

async function world(t, {
  userAgent = IPHONE, touchPoints = 0, standalone = false, displayStandalone = false, persisted = false, persistAnswer = true,
  storage = memoryStorage(), ui = true, saved = [],
} = {}) {
  const posted = [];
  const sw = new EventTarget();
  sw.controller = { postMessage: (m) => posted.push(m) };
  sw.register = async () => Object.assign(new EventTarget(), { waiting: null, installing: null, update: async () => {} });
  sw.ready = new Promise(() => {});
  const win = new EventTarget();
  win.matchMedia = () => ({ matches: displayStandalone });
  const calls = { persist: 0, persisted: 0 };
  let kept = persisted;
  const nav = {
    userAgent, maxTouchPoints: touchPoints, standalone, serviceWorker: sw,
    storage: {
      persisted: async () => { calls.persisted++; return kept; },
      persist: async () => { calls.persist++; kept = persistAnswer; return persistAnswer; },
    },
  };
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  put("navigator", nav);
  put("window", win);
  put("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  put("localStorage", storage);
  put("caches", { async open() { return {}; }, async delete() { return true; } });
  t.after(() => { for (const [k, d] of Object.entries(ORIGINAL)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  const mod = await loadPageOffline();
  const changes = [];
  const state = mod.initOffline({ config: CONFIG, build: BUILD, onChange: (s, what) => changes.push(what), ui });
  await flush();
  const send = (data) => { const e = new Event("message"); e.data = data; sw.dispatchEvent(e); };
  if (saved.length > 0) send({ type: "saved", req: "other", packs: saved });
  // Answers the next save the page asked for, as the worker would.
  const finishSave = async () => {
    const m = posted.filter((x) => x.type === "save-pack").at(-1);
    send({ type: "saved", req: m.req, packs: m.packs });
    await flush();
  };
  return { mod, state, posted, send, changes, win, calls, storage, finishSave };
}

const KEY = "test-install";
const stored = (w) => JSON.parse(w.storage.getItem(KEY) ?? "null");

test("page: the platform feeds the ready check, and an in-app browser cannot save", async (t) => {
  const w = await world(t, { userAgent: IPHONE_FACEBOOK });
  assert.equal(w.state.inApp, true);
  assert.equal(w.state.platform.os, "ios");
  const s = await world(t, { userAgent: IPHONE });
  assert.deepEqual(s.state.platform, { os: "ios", browser: "safari", inApp: false, installed: false });
  assert.equal(s.state.inApp, false);
  const h = await world(t, { userAgent: IPHONE, standalone: true });
  assert.equal(h.state.standalone, true);
  const d = await world(t, { userAgent: ANDROID_CHROME, displayStandalone: true });
  assert.equal(d.state.standalone, true);
  const ready = w.mod.readyFor(["region:ms-coast"]);
  assert.equal(ready.state, "cannot-save");
});

test("page: storage is asked to persist after the first save the person tapped, once, and the answer is read back", async (t) => {
  const w = await world(t, { persistAnswer: true });
  assert.equal(w.calls.persist, 0, "never on first paint");
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  assert.equal(w.calls.persist, 0, "not while the save is running");
  await w.finishSave();
  await done;
  await flush();
  assert.equal(w.calls.persist, 1);
  assert.equal(w.state.persisted, true);
  assert.ok(w.changes.includes("storage"));
  const again = w.mod.savePacks(["region:la-nola"]);
  await flush();
  await w.finishSave();
  await again;
  await flush();
  assert.equal(w.calls.persist, 1, "asked once, not at every save");
});

test("page: a refusal is shown as not kept, and is not asked again on the next visit", async (t) => {
  const storage = memoryStorage();
  const w = await world(t, { persistAnswer: false, storage });
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.equal(w.state.persisted, false);
  const next = await world(t, { persistAnswer: false, storage });
  const again = next.mod.savePacks(["region:la-nola"]);
  await flush();
  await next.finishSave();
  await again;
  await flush();
  assert.equal(next.calls.persist, 0, "a phone that said no is not asked at every visit");
});

test("page: a save the page started by itself (the admin code) is not the person's first save", async (t) => {
  const w = await world(t);
  const done = w.mod.savePacks(["admin"], { explicit: false });
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.equal(w.calls.persist, 0);
  assert.equal(w.mod.invitation().line, null, "no invite line for it");
});

test("page: every launch from the home screen asks again; a tab with nothing saved asks nothing", async (t) => {
  const home = await world(t, { standalone: true, persisted: false });
  assert.equal(home.calls.persist, 1);
  assert.equal(home.state.persisted, true);
  const tab = await world(t, { standalone: false });
  assert.equal(tab.calls.persist, 0);
});

test("page: with the flag off nothing here is asked, kept or counted", async (t) => {
  const storage = memoryStorage({ "test-hint-seen": "1" });
  const w = await world(t, { ui: false, standalone: true, storage });
  assert.equal(w.calls.persist, 0);
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.equal(w.calls.persist, 0);
  assert.equal(w.mod.invitation().detail, null);
  assert.equal(storage.getItem("test-hint-seen"), "1", "the old hint's mark is left for the old hint");
  assert.equal(storage.getItem(KEY), null);
});

test("page: the old hint's mark counts as one showing, then goes", async (t) => {
  const storage = memoryStorage({ "test-hint-seen": "1" });
  await world(t, { storage });
  assert.deepEqual(stored({ storage }), { shown: 1, last: null, done: false });
  assert.equal(storage.getItem("test-hint-seen"), null);
  await world(t, { storage });
  assert.equal(stored({ storage }).shown, 1, "counted once");
});

test("page: an invite line comes right after the person's save, not before, and counts as a showing", async (t) => {
  const w = await world(t, { userAgent: IPHONE });
  assert.deepEqual(w.mod.invitation(), { detail: null, line: null }, "nothing on first paint");
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  assert.equal(w.mod.invitation().line, null, "never while saving");
  await w.finishSave();
  await done;
  await flush();
  assert.deepEqual(w.mod.invitation(), { detail: "ios", line: "ios" });
  assert.equal(stored(w).shown, 1);
  assert.ok(w.changes.includes("invite"));
  w.mod.invitation();
  assert.equal(stored(w).shown, 1, "asking again does not count again");
});

test("page: Dismiss ends the line and the detail for 14 days", async (t) => {
  const w = await world(t, { userAgent: IPHONE });
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  w.mod.dismissInvite();
  assert.deepEqual(w.mod.invitation(), { detail: null, line: null });
  assert.equal(typeof stored(w).last, "number");
  assert.equal(stored(w).shown, 1);
});

test("page: the line is for one visit of a screen: leaving it ends the line but not the detail", async (t) => {
  const w = await world(t, { userAgent: IPHONE });
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.equal(w.mod.invitation().line, "ios");
  w.mod.quietInvite();
  assert.deepEqual(w.mod.invitation(), { detail: "ios", line: null });
});

test("page: a phone with something saved before gets the invite in the detail only, never as a line on first paint", async (t) => {
  const w = await world(t, { userAgent: IPHONE, saved: ["region:ms-coast"] });
  assert.deepEqual(w.mod.invitation(), { detail: "ios", line: null });
  assert.equal(stored(w), null, "nothing was shown, nothing is counted");
});

test("page: only the third showing is the last", async (t) => {
  const storage = memoryStorage({ [KEY]: JSON.stringify({ shown: 2, last: null, done: false }) });
  const w = await world(t, { userAgent: IPHONE, storage });
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.equal(w.mod.invitation().line, "ios", "the third showing is still shown, once");
  assert.equal(stored(w).shown, 3);
  w.mod.quietInvite();
  assert.deepEqual(w.mod.invitation(), { detail: null, line: null }, "then no more");
});

test("page: nothing at all from the home screen or in an in-app browser", async (t) => {
  for (const over of [{ userAgent: IPHONE, standalone: true }, { userAgent: IPHONE_FACEBOOK }]) {
    const w = await world(t, over);
    const done = w.mod.savePacks(["region:ms-coast"]);
    await flush();
    await w.finishSave();
    await done;
    await flush();
    assert.deepEqual(w.mod.invitation(), { detail: null, line: null }, JSON.stringify(over));
  }
});

test("page: Android holds the browser's install event, and the button uses it once", async (t) => {
  const w = await world(t, { userAgent: ANDROID_CHROME });
  const prompted = [];
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: async () => { prompted.push("prompt"); },
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });
  w.win.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true, "the browser's own banner is held back");
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.deepEqual(w.mod.invitation(), { detail: "android-prompt", line: "android-prompt" });
  const outcome = await w.mod.installApp();
  assert.equal(outcome, "accepted");
  assert.deepEqual(prompted, ["prompt"]);
  assert.equal(await w.mod.installApp(), null, "the event is used once");
  assert.equal(prompted.length, 1);
  assert.deepEqual(w.mod.invitation(), { detail: null, line: null }, "accepted: nothing more to say");
});

test("page: a declined install starts the quiet days; the menu line is the fallback with no event", async (t) => {
  const w = await world(t, { userAgent: ANDROID_CHROME });
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: async () => {}, userChoice: Promise.resolve({ outcome: "dismissed" }) });
  w.win.dispatchEvent(event);
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.equal(await w.mod.installApp(), "dismissed");
  assert.equal(typeof stored(w).last, "number");
  assert.deepEqual(w.mod.invitation(), { detail: null, line: null });
  const menu = await world(t, { userAgent: ANDROID_SAMSUNG });
  const again = menu.mod.savePacks(["region:ms-coast"]);
  await flush();
  await menu.finishSave();
  await again;
  await flush();
  assert.deepEqual(menu.mod.invitation(), { detail: "android-menu", line: "android-menu" });
});

test("page: the browser says the app is installed: done for good", async (t) => {
  const w = await world(t, { userAgent: ANDROID_CHROME });
  w.win.dispatchEvent(new Event("appinstalled"));
  assert.equal(stored(w).done, true);
  const done = w.mod.savePacks(["region:ms-coast"]);
  await flush();
  await w.finishSave();
  await done;
  await flush();
  assert.deepEqual(w.mod.invitation(), { detail: null, line: null });
});

test("page: a damaged or blocked store does not break the page", async (t) => {
  const bad = memoryStorage({ [KEY]: "{not json" });
  const w = await world(t, { userAgent: IPHONE, storage: bad, saved: ["region:ms-coast"] });
  assert.equal(w.mod.invitation().detail, "ios");
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  const b = await world(t, { userAgent: IPHONE, storage: blocked, saved: ["region:ms-coast"] });
  assert.equal(b.mod.invitation().detail, "ios");
  b.mod.dismissInvite();
});

test("page code: the keys come from the prefix and no new literal prefix is written", () => {
  const code = pageSource.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!/mambo-/.test(code));
  assert.match(code, /storagePrefix/);
});

// ---- the page: site/app.mjs ----

const appSource = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8");
const between = (from, to) => appSource.slice(appSource.indexOf(from), appSource.indexOf(to, appSource.indexOf(from)));

test("app: the flag turns on the new parts only; the first-paint hint stays for the flag-off page", () => {
  assert.match(appSource, /initOffline\(\{[^}]*ui: state\.on\("offline-ui"\)/);
  const hint = between("function showInstallHint", "function showPreviewNote");
  assert.match(hint, /if \(state\.on\("offline-ui"\)\) return;/);
  assert.match(hint, /installHintView\(kind\)/, "the flag-off page keeps its hint");
});

test("app: the strip carries the invite, and Dismiss and Install are wired", () => {
  assert.match(between("function readyHtml", "// The strip is redrawn"), /invite: \{ \.\.\.invitation\(\), name: state\.config\.shortName \}/);
  assert.match(appSource, /action === "dismiss-invite"\) \{ dismissInvite\(\)/);
  assert.match(appSource, /action === "install-app"\) \{ installApp\(\)/);
});

test("app: another screen starts with the detail closed and no invite line", () => {
  const render = between("function render()", "const turn = ++renderCount");
  assert.match(render, /readyKey/);
  assert.match(render, /readyOpen = false; quietInvite\(\)/);
});

test("app: the admin code is saved without counting as the person's first save", () => {
  assert.match(appSource, /savePacks\(\["admin"\], \{ explicit: false \}\)/);
  assert.ok(!/savePacks\(\["admin"\]\)/.test(appSource));
});

test("app: the automatic save on a parade open is not the person's first save, a pick and the strip's Save are", () => {
  const auto = appSource.split("\n").find((l) => l.includes('route.view === "parade") savePacks('));
  assert.ok(auto, "the parade-open save is there");
  assert.match(auto, /\}\), \{ explicit: false \}\);\s*$/);
  assert.match(between("function pickRegion", "// Home moves only"), /savePacks\(packsToSave\(\{ via: "pick", region: id, saved: offline\.saved \}\)\);/);
  assert.match(appSource, /savePacks\(\(el\.dataset\.packs \?\? ""\)\.split\(" "\)\.filter\(Boolean\)\)\.then/);
});
