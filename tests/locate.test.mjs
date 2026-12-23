import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// One position reading for every map (site/locate.mjs), against a phone that answers on cue.
test("a phone with Location off gets the steps; one that had a position and lost it does not", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "locate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "lib"));
  copyFileSync(new URL("../site/locate.mjs", import.meta.url), join(dir, "locate.mjs"));
  copyFileSync(new URL("../lib/location-help.mjs", import.meta.url), join(dir, "lib", "location-help.mjs"));
  let phone = null;
  const geolocation = { watchPosition: (ok, no) => { phone = { ok, no }; return 1; }, clearWatch() {} };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { visibilityState: "visible", addEventListener() {} } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { geolocation } });
  const { fix, locate } = await import(pathToFileURL(join(dir, "locate.mjs")));

  locate();
  assert.equal(fix.state, "asking");
  phone.no({ code: 2 });
  assert.equal(fix.state, "denied", "Android says 2 when Location is off");
  locate();
  phone.ok({ coords: { latitude: 30.4, longitude: -88.9, accuracy: 12 }, timestamp: 1 });
  assert.equal(fix.state, "ok");
  phone.no({ code: 2 });
  assert.equal(fix.state, "unavailable");
  assert.equal(fix.here.lat, 30.4, "the last position stays, with its age");
  phone.no({ code: 3 });
  assert.equal(fix.state, "slow");
  phone.no({ code: 1 });
  assert.equal(fix.state, "denied", "a refusal is always a refusal");
  locate();
  phone.no({ code: 2 });
  assert.equal(fix.state, "denied", "after a refusal, no position means Location may be off again");
});
