import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reportParking, parkingSpots, ageParking, parkingOpacity, parkingLine, PARK_WORDS, PARK_MAX_M, PARK_LABEL } from "../lib/parking-reports.mjs";
import { pack } from "../lib/wire.mjs";
import { LIVE_WORDS } from "../lib/live-words.mjs";
import { parkingLive } from "../lib/live-views.mjs";

const LIVE = "https://live.example.test";
const NOW = Date.UTC(2027, 0, 2, 0, 42);
const min = (n) => n * 60000;
// A straight east-west route near 30.39 N; one degree of latitude is about 111 km.
const coords = [[-89.0, 30.39], [-88.99, 30.39]];
const north = (m) => 30.39 + m / 111320;
const body = (o) => ({ ok: true, status: 200, json: async () => o });
const spot = (over = {}) => ({ lat: north(300), lon: -88.995, state: "full", at: NOW - min(12), ...over });
const O = "p1@2027-01-01";
const slow = (url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new Error("aborted"))));

test("reportParking: refuses past 1.5 km from the route, sends nothing", async () => {
  let n = 0;
  const got = await reportParking(LIVE, coords, O, { lat: north(PARK_MAX_M + 200), lon: -88.995 }, "full", { fetchFn: async () => { n++; return body({}); } });
  assert.deepEqual(got, { problem: "Parking reports are for near the route." });
  assert.equal(n, 0);
});

test("reportParking: rounds to about 300 feet, posts state and place, names what it sent", async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push([url, init.method, JSON.parse(init.body)]); return { ok: true, status: 201 }; };
  const got = await reportParking(LIVE, coords, O, { lat: north(300) + 0.00004, lon: -88.99512345 }, "spaces", { fetchFn });
  assert.deepEqual(got, { sent: "Sent: spaces, near here, rounded to about 300 feet.", cell: "30.393,-88.995" });
  assert.deepEqual(calls, [[`${LIVE}/v1/parking`, "POST", JSON.parse(pack("parking", { o: O, cell: "30.393,-88.995", state: "spaces" }))]]);
  const full = await reportParking(LIVE, coords, O, { lat: north(300), lon: -88.995 }, "full", { fetchFn });
  assert.equal(full.sent, "Sent: full, near here, rounded to about 300 feet.");
});

test("reportParking: no backend, a bad state, 429, 5xx, a throw and a timeout", async () => {
  const at = { lat: north(300), lon: -88.995 };
  assert.deepEqual(await reportParking(null, coords, O, at, "full"), { skipped: true });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "maybe", { fetchFn: async () => body({}) }), { problem: PARK_WORDS.notSent });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "full", { fetchFn: async () => ({ ok: false, status: 429 }) }), { problem: PARK_WORDS.slowDown });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "full", { fetchFn: async () => ({ ok: false, status: 500 }) }), { problem: PARK_WORDS.notSent });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "full", { fetchFn: async () => ({ ok: false, status: 423 }) }), { problem: LIVE_WORDS.paused });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "full", { fetchFn: async () => ({ ok: false, status: 503 }) }), { problem: LIVE_WORDS.resting });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "full", { fetchFn: async () => { throw new Error("x"); } }), { problem: PARK_WORDS.notSent });
  assert.deepEqual(await reportParking(LIVE, coords, O, at, "full", { fetchFn: slow, limitMs: 20 }), { problem: PARK_WORDS.notSent });
});

const cellAt = (metresNorth, lon = -88.995) => `${north(metresNorth).toFixed(3)},${lon.toFixed(3)}`;
const cellOf = (over = {}) => ({ cell: "30.393,-88.995", state: "full", count: 2, age: 11 * 60, ...over });
// The answer came a minute ago; ages are the server's plus that minute.
const spotsOf = (cells, mine = []) => parkingSpots({ cells, receivedAt: NOW - min(1), now: NOW, coords, mine });

test("parkingSpots: a cell's words, from the live read", () => {
  assert.deepEqual(spotsOf([cellOf()]).map((s) => s.text), ["2 reports: full, about 0.2 miles from the route, 12 minutes ago."]);
  assert.deepEqual(spotsOf([cellOf({ state: "spaces", count: 3 })]).map((s) => s.text), ["3 reports: spaces, about 0.2 miles from the route, 12 minutes ago."]);
  assert.deepEqual(spotsOf([cellOf({ state: "mixed", count: 4 })]).map((s) => s.text), ["Mixed reports: about 0.2 miles from the route, 12 minutes ago."]);
  const [one] = spotsOf([cellOf()]);
  assert.equal(one.lat, 30.393);
  assert.equal(one.lon, -88.995);
  assert.equal(one.state, "full");
  assert.ok(one.opacity < 1 && one.opacity >= 0.3);
});

test("parkingSpots: your own report shows on your phone only, until someone agrees", () => {
  const mine = [{ cell: "30.391,-88.995", state: "full", at: NOW - min(3) }];
  assert.deepEqual(spotsOf([], mine).map((s) => s.text), ["Your report: full, about 350 feet from the route, 3 minutes ago. It shows to others once someone else agrees."]);
  assert.deepEqual(spotsOf([cellOf({ cell: "30.391,-88.995" })], mine).map((s) => s.text), ["2 reports: full, about 350 feet from the route, 12 minutes ago."], "agreed: the cell's own words");
  assert.deepEqual(spotsOf([], [{ ...mine[0], at: NOW - min(31) }]), [], "faded after 30 minutes");
});

test("parkingSpots: nearest first, at most 8, nothing past 1,500 m or 30 minutes, a bad cell skipped", () => {
  const cells = [];
  for (let i = 9; i >= 0; i--) cells.push(cellOf({ cell: cellAt(100 + i * 111) }));
  cells.push(cellOf({ cell: cellAt(1560) }), cellOf({ cell: cellAt(150), age: 30 * 60 }), cellOf({ cell: "x" }));
  const got = spotsOf(cells);
  assert.equal(got.length, 8);
  assert.deepEqual(got.map((s) => s.metres), [...got.map((s) => s.metres)].sort((a, b) => a - b));
  assert.ok(got.every((s) => s.metres <= PARK_MAX_M));
  assert.equal(got[0].text, "2 reports: full, about 350 feet from the route, 12 minutes ago.");
  assert.ok(!spotsOf([cellOf({ cell: cellAt(1560) })]).length, "the page's own 1,500 m check stays");
});

test("parkingLine and opacity: words, distance rounding, fading with age", () => {
  assert.equal(parkingLine("full", 300, 12), "Full, about 1,000 feet from the route, 12 minutes ago.");
  assert.equal(parkingLine("spaces", 1240, 1), "Spaces, about 0.75 miles from the route, 1 minute ago.");
  assert.equal(parkingLine("spaces", 10, 0), "Spaces, about 30 feet from the route, just now.");
  assert.equal(parkingOpacity(0), 1);
  assert.ok(parkingOpacity(15) < parkingOpacity(5));
  assert.equal(parkingOpacity(30), 0.3);
  assert.equal(parkingOpacity(90), 0.3);
  for (const w of Object.values(PARK_WORDS)) assert.ok(!w.includes(String.fromCharCode(0x2014)));
  assert.equal(PARK_LABEL, "Reports from other people, not checked. They fade after 30 minutes.");
});

test("parkingLive: buttons only when reporting is on; list, label and note", () => {
  const spots = [{ text: "Full, about 0.2 miles from the route, 12 minutes ago." }];
  const on = parkingLive({ canReport: true, spots, note: "" });
  assert.match(on, /data-action="park-report" data-state="full">Full here/);
  assert.match(on, /data-action="park-report" data-state="spaces">Spaces here/);
  assert.match(on, /<p class="note">Reports from other people, not checked\. They fade after 30 minutes\.<\/p>/);
  assert.match(on, /Full, about 0.2 miles from the route, 12 minutes ago\./);
  assert.ok(!parkingLive({ canReport: false, spots: [], note: "" }).includes("park-report"));
  assert.match(parkingLive({ canReport: true, spots: [], note: "words here" }), /words here/);
});

test("parkingNote: a failed live read says so in the parking words, never the sightings words", async () => {
  const { parkingNote } = await import("../lib/parking-reports.mjs");
  const { CROWD_WORDS } = await import("../lib/live-words.mjs");
  assert.equal(parkingNote(CROWD_WORDS.unreachable), "Could not reach the parking reports service. The rest of this page still works.");
  assert.equal(parkingNote(CROWD_WORDS.odd), "The parking reports service sent something this page could not read. The rest of this page still works.");
  assert.equal(parkingNote(LIVE_WORDS.resting), LIVE_WORDS.resting, "resting names no service");
  assert.equal(parkingNote(""), "");
});

// The page's wiring (gating, posting, the list, the map call) is checked in real Chrome by
// scripts/ci/live.mjs. The map is not in CI builds, so its side stays checked here.
test("map side: parking dots fade, with a colour each", () => {
  const map = readFileSync(new URL("../site/map.mjs", import.meta.url), "utf8");
  assert.match(map, /setParking/);
  assert.match(map, /opacity/);
  const css = readFileSync(new URL("../site/app.css", import.meta.url), "utf8");
  assert.match(css, /\.map-park-full/);
  assert.match(css, /\.map-park-spaces/);
});

test("ageParking: ages, text and opacity follow the clock; reports past 30 minutes drop", () => {
  const spots = spotsOf([cellOf()]);
  const later = ageParking(spots, NOW + min(10));
  assert.equal(later[0].ageMinutes, 22);
  assert.equal(later[0].text, "2 reports: full, about 0.2 miles from the route, 22 minutes ago.");
  assert.ok(later[0].opacity < spots[0].opacity);
  assert.deepEqual(ageParking(spots, NOW + min(19)), []);
  assert.deepEqual(ageParking([], NOW), []);
});
