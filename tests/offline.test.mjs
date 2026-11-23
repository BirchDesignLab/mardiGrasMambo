import { test } from "node:test";
import assert from "node:assert/strict";
import { installHint, needsReload } from "../lib/offline.mjs";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

test("installHint: iPhone and iPad Safari in a tab", () => {
  assert.equal(installHint({ userAgent: IPHONE, standalone: false }), "ios");
  assert.equal(installHint({ userAgent: IPAD, standalone: undefined }), "ios");
});

test("installHint: nothing once on the home screen", () => {
  assert.equal(installHint({ userAgent: IPHONE, standalone: true }), null);
});

test("installHint: nothing on Android or desktop", () => {
  assert.equal(installHint({ userAgent: ANDROID, standalone: false }), null);
  assert.equal(installHint({ userAgent: DESKTOP, standalone: false }), null);
  assert.equal(installHint({ userAgent: undefined, standalone: false }), null);
});

test("needsReload", () => {
  assert.equal(needsReload({ currentVersion: "a", fetchedVersion: "b" }), true);
  assert.equal(needsReload({ currentVersion: "a", fetchedVersion: "a" }), false);
  assert.equal(needsReload({ currentVersion: "a", fetchedVersion: null }), false);
  assert.equal(needsReload({ currentVersion: undefined, fetchedVersion: "b" }), false);
  assert.equal(needsReload({ currentVersion: "", fetchedVersion: "b" }), false);
});

test("sw: build.json goes network-first only for the no-store update check", async () => {
  const { readFileSync } = await import("node:fs");
  const vm = await import("node:vm");
  const src = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8")
    .replace("/*VERSION*/", '"v1"').replace("/*PRECACHE*/", "[]").replace("/*EXTRA*/", "[]");
  let handler;
  const origin = "https://example.test";
  const cached = new Response("cached");
  const fetched = new Response("network");
  const sandbox = {
    URL, Response,
    self: { location: { origin, href: origin + "/sw.js" }, addEventListener: (t, f) => { if (t === "fetch") handler = f; } },
    caches: { match: async () => cached },
    fetch: async () => fetched,
  };
  vm.runInNewContext(src, sandbox);
  const ask = async (cache) => {
    let p;
    handler({ request: { method: "GET", url: origin + "/build.json", cache, mode: "cors" }, respondWith: (x) => { p = x; } });
    return p;
  };
  assert.equal(await ask("no-store"), fetched);
  assert.equal(await ask("default"), cached);
});
