import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reportParking, fetchParking, ageParking, parkingOpacity, parkingLine, PARK_WORDS, PARK_MAX_M, PARK_LABEL } from "../lib/parking-reports.mjs";
import { parkingLive } from "../lib/views.mjs";

const LIVE = "https://live.example.test";
const NOW = Date.UTC(2027, 0, 2, 0, 42);
const min = (n) => n * 60000;
// A straight east-west route near 30.39 N; one degree of latitude is about 111 km.
const coords = [[-89.0, 30.39], [-88.99, 30.39]];
const north = (m) => 30.39 + m / 111320;
const body = (o) => ({ ok: true, status: 200, json: async () => o });
const spot = (over = {}) => ({ lat: north(300), lon: -88.995, state: "full", at: NOW - min(12), ...over });
const slow = (url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new Error("aborted"))));

test("reportParking: refuses past 1.5 km from the route, sends nothing", async () => {
  let n = 0;
  const got = await reportParking(LIVE, coords, { lat: north(PARK_MAX_M + 200), lon: -88.995 }, "full", { fetchFn: async () => { n++; return body({}); } });
  assert.deepEqual(got, { problem: "Parking reports are for near the route." });
  assert.equal(n, 0);
});

test("reportParking: rounds to about 100 metres, posts state and place, names what it sent", async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push([url, init.method, JSON.parse(init.body)]); return { ok: true, status: 201 }; };
  const got = await reportParking(LIVE, coords, { lat: north(300) + 0.00004, lon: -88.99512345 }, "spaces", { fetchFn });
  assert.deepEqual(got, { sent: "Sent: spaces, near here, rounded to about 100 metres." });
  assert.deepEqual(calls, [[`${LIVE}/parking`, "POST", { lat: Number(north(300).toFixed(3)), lon: -88.995, state: "spaces" }]]);
  const full = await reportParking(LIVE, coords, { lat: north(300), lon: -88.995 }, "full", { fetchFn });
  assert.equal(full.sent, "Sent: full, near here, rounded to about 100 metres.");
});

test("reportParking: no backend, a bad state, 429, 5xx, a throw and a timeout", async () => {
  const at = { lat: north(300), lon: -88.995 };
  assert.deepEqual(await reportParking(null, coords, at, "full"), { skipped: true });
  assert.deepEqual(await reportParking(LIVE, coords, at, "maybe", { fetchFn: async () => body({}) }), { problem: PARK_WORDS.notSent });
  assert.deepEqual(await reportParking(LIVE, coords, at, "full", { fetchFn: async () => ({ ok: false, status: 429 }) }), { problem: PARK_WORDS.slowDown });
  assert.deepEqual(await reportParking(LIVE, coords, at, "full", { fetchFn: async () => ({ ok: false, status: 500 }) }), { problem: PARK_WORDS.notSent });
  assert.deepEqual(await reportParking(LIVE, coords, at, "full", { fetchFn: async () => { throw new Error("x"); } }), { problem: PARK_WORDS.notSent });
  assert.deepEqual(await reportParking(LIVE, coords, at, "full", { fetchFn: slow, limitMs: 20 }), { problem: PARK_WORDS.notSent });
});

test("fetchParking: nearest first, at most 8, beyond 30 minutes or 1.5 km dropped, one line each", async () => {
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push(spot({ lat: north(100 + i * 100), lon: -88.995 + i * 1e-4, at: NOW - min(i) }));
  rows.push(spot({ lat: north(50), lon: -88.9951, at: NOW - min(31) }), spot({ lat: north(5000), lon: -88.9952 }));
  const seen = [];
  const got = await fetchParking(LIVE, coords, NOW, { fetchFn: async (url, init) => { seen.push([url, init.signal instanceof AbortSignal]); return body({ ok: true, spots: rows }); } });
  assert.deepEqual(seen, [[`${LIVE}/parking`, true]]);
  assert.equal(got.spots.length, 8);
  assert.deepEqual(got.spots.map((s) => s.metres), [...got.spots.map((s) => s.metres)].sort((a, b) => a - b));
  assert.equal(got.spots[0].text, "Full, about 100 m from the route, just now.");
  assert.ok(got.spots.every((s) => s.opacity >= 0.3 && s.opacity <= 1));
});

test("fetchParking: live null asks nothing; failures say the words", async () => {
  let n = 0;
  assert.deepEqual(await fetchParking(null, coords, NOW, { fetchFn: async () => { n++; } }), { spots: [] });
  assert.equal(n, 0);
  assert.deepEqual(await fetchParking(LIVE, coords, NOW, { fetchFn: async () => ({ ok: false, status: 503 }) }), { problem: PARK_WORDS.unreachable });
  assert.deepEqual(await fetchParking(LIVE, coords, NOW, { fetchFn: async () => { throw new TypeError("offline"); } }), { problem: PARK_WORDS.unreachable });
  const bads = [null, [], { ok: false }, { ok: true }, { ok: true, spots: [{ lat: "x", lon: 1, state: "full", at: NOW }] }, { ok: true, spots: [{ lat: 30.39, lon: -89, state: "huge", at: NOW }] }];
  for (const bad of bads) {
    assert.deepEqual(await fetchParking(LIVE, coords, NOW, { fetchFn: async () => body(bad) }), { problem: PARK_WORDS.odd }, JSON.stringify(bad));
  }
  assert.deepEqual(await fetchParking(LIVE, coords, NOW, { fetchFn: slow, limitMs: 20 }), { problem: PARK_WORDS.unreachable });
});

test("parkingLine and opacity: words, distance rounding, fading with age", () => {
  assert.equal(parkingLine("full", 300, 12), "Full, about 300 m from the route, 12 minutes ago.");
  assert.equal(parkingLine("spaces", 1240, 1), "Spaces, about 1.2 km from the route, 1 minute ago.");
  assert.equal(parkingLine("spaces", 10, 0), "Spaces, less than 50 m from the route, just now.");
  assert.equal(parkingOpacity(0), 1);
  assert.ok(parkingOpacity(15) < parkingOpacity(5));
  assert.equal(parkingOpacity(30), 0.3);
  assert.equal(parkingOpacity(90), 0.3);
  for (const w of Object.values(PARK_WORDS)) assert.ok(!w.includes(String.fromCharCode(0x2014)));
  assert.equal(PARK_LABEL, "Not checked, and your own reports show here too. They fade after 30 minutes.");
});

test("parkingLive: buttons only when reporting is on; list, label and note", () => {
  const spots = [{ text: "Full, about 300 m from the route, 12 minutes ago." }];
  const on = parkingLive({ canReport: true, spots, note: "" });
  assert.match(on, /data-action="park-report" data-state="full">Full here/);
  assert.match(on, /data-action="park-report" data-state="spaces">Spaces here/);
  assert.match(on, /Reports from people here in the last 30 minutes:/);
  assert.match(on, /Full, about 300 m from the route, 12 minutes ago\./);
  assert.match(on, /Not checked, and your own reports show here too. They fade after 30 minutes./);
  assert.ok(!parkingLive({ canReport: false, spots: [], note: "" }).includes("park-report"));
  assert.match(parkingLive({ canReport: true, spots: [], note: "words here" }), /words here/);
});

test("page wiring: gated by live and the parade's date, same rhythm, map dots fade", () => {
  const app = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8");
  for (const word of [/fetchParking/, /reportParking/, /park-report/, /setParking/]) assert.match(app, word);
  const map = readFileSync(new URL("../site/map.mjs", import.meta.url), "utf8");
  assert.match(map, /setParking/);
  assert.match(map, /opacity/);
  const css = readFileSync(new URL("../site/app.css", import.meta.url), "utf8");
  assert.match(css, /\.map-park-full/);
  assert.match(css, /\.map-park-spaces/);
});

test("ageParking: ages, text and opacity follow the clock; reports past 30 minutes drop", async () => {
  const got = await fetchParking(LIVE, coords, NOW, { fetchFn: async () => body({ ok: true, spots: [spot()] }) });
  const now0 = ageParking(got.spots, NOW);
  assert.equal(now0.length, 1);
  assert.equal(now0[0].ageMinutes, 12);
  const later = ageParking(got.spots, NOW + min(10));
  assert.equal(later[0].ageMinutes, 22);
  assert.match(later[0].text, /22 minutes ago/);
  assert.ok(later[0].opacity < now0[0].opacity);
  assert.deepEqual(ageParking(got.spots, NOW + min(19)), []);
  assert.deepEqual(ageParking([], NOW), []);
});
