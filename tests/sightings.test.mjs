import { test } from "node:test";
import assert from "node:assert/strict";
import { markerText, ageText, sightingLabel, sightingText, pointAlong, snapSighting, acceptLink, keepSighting, freshSightings, smsText, SIGHT_MAX_OFF, SIGHT_WINDOW_MIN } from "../lib/sightings.mjs";
import { seenHash, parseHash } from "../lib/links.mjs";
import { sightingsView } from "../lib/views.mjs";

const legs = [
  { along: "Howard Avenue", lengthMiles: 1 },
  { along: "Beach Boulevard", lengthMiles: 1 },
];
const route = { legs, totalMiles: 2 };
const NOW = Date.UTC(2027, 0, 2, 0, 42); // 6:42 pm in Chicago on Jan 1
const min = (n) => n * 60000;
const front = (over = {}) => ({ parade: "p1", kind: "front", miles: 0.8, at: NOW - min(12), from: "you", ...over });

test("ageText: just now, minutes, hours", () => {
  assert.equal(ageText(0), "just now");
  assert.equal(ageText(0.5), "just now");
  assert.equal(ageText(1), "1 minute ago");
  assert.equal(ageText(12), "12 minutes ago");
  assert.equal(ageText(59), "59 minutes ago");
  assert.equal(ageText(60), "1 hour ago");
  assert.equal(ageText(65), "1 hour 5 minutes ago");
  assert.equal(ageText(121), "2 hours 1 minute ago");
});

test("sightingText: the brief's sentence, street from the leg, no times", () => {
  assert.equal(sightingText(front(), route, NOW, null), "Front seen about 0.8 miles along, on Howard Avenue, 12 minutes ago.");
  assert.equal(sightingText(front({ kind: "end", miles: 1.5, at: NOW }), route, NOW, null), "End seen about 1.5 miles along, on Beach Boulevard, just now.");
  assert.equal(sightingText(front(), { legs: [], totalMiles: 2 }, NOW, null), "Front seen about 0.8 miles along, 12 minutes ago.");
});

test("sightingText: against a saved spot", () => {
  assert.match(sightingText(front({ miles: 1.2 }), route, NOW, { miles: 1.0 }), / It had passed your spot\.$/);
  assert.match(sightingText(front({ miles: 0.8 }), route, NOW, { miles: 1.0 }), / It had not reached your spot yet\.$/);
  assert.ok(!/spot/.test(sightingText(front(), route, NOW, null)));
  assert.ok(!/spot/.test(sightingText(front({ miles: 1.2 }), route, NOW, { miles: 1.0 }, false)));
});

test("sightingLabel by source", () => {
  assert.equal(sightingLabel(front()), "You saw");
  assert.equal(sightingLabel(front({ from: "link" })), "A text link says");
  assert.equal(sightingLabel(front({ from: "crowd", count: 3 })), "3 people saw");
  assert.equal(sightingLabel(front({ from: "crowd", count: 1 })), "1 person saw");
});

const coords = [[-89, 30], [-89, 30.0145], [-88.9833, 30.0145]]; // about 1 mile north, then 1 mile east
test("pointAlong: ends and a middle point, clamped", () => {
  const lg = [{ along: "A", lengthMiles: 1 }, { along: "B", lengthMiles: 1 }];
  assert.deepEqual(pointAlong(coords, lg, 0), [-89, 30]);
  assert.deepEqual(pointAlong(coords, lg, 99), [-88.9833, 30.0145]);
  const mid = pointAlong(coords, lg, 1);
  assert.ok(Math.abs(mid[0] + 89) < 0.001 && Math.abs(mid[1] - 30.0145) < 0.001, String(mid));
});

test("snapSighting: on the route, and refused past 300 metres", () => {
  const lg = [{ along: "A", lengthMiles: 1 }, { along: "B", lengthMiles: 1 }];
  const ok = snapSighting(coords, lg, { lat: 30.0145, lon: -89 }, "front", "p1", NOW);
  assert.equal(ok.problem, undefined);
  assert.equal(ok.sighting.kind, "front");
  assert.equal(ok.sighting.from, "you");
  assert.equal(ok.sighting.parade, "p1");
  assert.equal(ok.sighting.at, NOW);
  assert.ok(Math.abs(ok.sighting.miles - 1) < 0.05);
  assert.equal(SIGHT_MAX_OFF, 300);
  const far = snapSighting(coords, lg, { lat: 30.0145, lon: -89.01 }, "end", "p1", NOW);
  assert.equal(far.problem, "You look to be more than 300 metres from the route.");
  assert.equal(far.sighting, undefined);
});

test("seenHash and parseHash round trip; malformed falls back to the parade", () => {
  const h = seenHash("os-night", "front", 0.8, 29_000_000);
  assert.equal(h, "#/p/os-night/seen/front/0.80/29000000");
  assert.deepEqual(parseHash(h), { view: "parade", id: "os-night", seen: { kind: "front", miles: 0.8, atMinutes: 29_000_000 } });
  assert.deepEqual(parseHash("#/p/os-night/seen/end/12.50/5"), { view: "parade", id: "os-night", seen: { kind: "end", miles: 12.5, atMinutes: 5 } });
  for (const bad of ["seen/middle/1.00/5", "seen/front/1/5", "seen/front/-1.00/5", "seen/front/1.00/x", "seen/front/1.00", "seen/", "seen/front/1.00/5/6", "seen/front/1.00/5.5"]) {
    assert.deepEqual(parseHash(`#/p/os-night/${bad}`), { view: "parade", id: "os-night" }, bad);
  }
  assert.deepEqual(parseHash("#/p/Bad_Id/seen/front/1.00/5"), { view: "list" });
});

test("acceptLink: kept, too old, bad", () => {
  const nowMin = Math.floor(NOW / 60000);
  const seen = { kind: "front", miles: 0.8, atMinutes: nowMin - 30 };
  const ok = acceptLink("p1", seen, NOW, 2);
  assert.deepEqual(ok.sighting, { parade: "p1", kind: "front", miles: 0.8, at: (nowMin - 30) * 60000, from: "link" });
  assert.equal(acceptLink("p1", { ...seen, atMinutes: nowMin - SIGHT_WINDOW_MIN - 1 }, NOW, 2).old, true);
  assert.equal(acceptLink("p1", { ...seen, atMinutes: nowMin - SIGHT_WINDOW_MIN }, NOW, 2).old, undefined);
  assert.equal(acceptLink("p1", { ...seen, miles: 5 }, NOW, 2).bad, true);
  assert.equal(acceptLink("p1", { ...seen, atMinutes: nowMin + 60 }, NOW, 2).bad, true);
});

test("keepSighting: latest per kind and source; stale dropped; freshSightings newest first", () => {
  const a = front({ at: NOW - min(30) });
  const b = front({ at: NOW - min(5), miles: 1.1 });
  const e = front({ kind: "end", at: NOW - min(20) });
  const l = front({ from: "link", at: NOW - min(10) });
  const old = front({ kind: "end", from: "link", at: NOW - min(SIGHT_WINDOW_MIN + 1) });
  let list = [];
  for (const s of [a, e, l, old, b]) list = keepSighting(list, s, NOW);
  assert.deepEqual(list, [e, l, b]);
  assert.deepEqual(freshSightings([a, e, l, b, old], NOW), [b, l, e, a]);
  assert.deepEqual(freshSightings(null, NOW), []);
  assert.deepEqual(freshSightings([{ nonsense: 1 }, "x"], NOW), []);
});

test("smsText: street, local time, link", () => {
  assert.equal(smsText(front({ at: NOW }), route, "https://x.test/#/p/p1/seen/front/0.80/1", "America/Chicago"),
    "Front passed Howard Avenue, 6:42 pm: https://x.test/#/p/p1/seen/front/0.80/1");
  assert.match(smsText(front({ kind: "end", miles: 1.5, at: NOW }), route, "L", "America/Chicago"), /^End passed Beach Boulevard, 6:42 pm: L$/);
  assert.match(smsText(front({ at: NOW }), { legs: [], totalMiles: 2 }, "L", "America/Chicago"), /^Front passed about 0\.8 miles along, 6:42 pm: L$/);
});

test("sightingsView: buttons only on the day, list newest first, escaped", () => {
  const items = [
    { kind: "front", send: true, label: "You saw", text: "Front seen about 0.8 miles along, on <b>Howard</b>, 12 minutes ago." },
    { kind: "end", label: "3 people saw", text: "End seen." },
  ];
  const day = sightingsView({ items, canSee: true });
  assert.match(day, /Where is the parade\?/);
  assert.match(day, /data-action="see-front"[^>]*>I see the front</);
  assert.match(day, /data-action="see-end"[^>]*>I see the end</);
  assert.match(day, /data-action="send-sighting" data-kind="front"[^>]*>Send it by text</);
  assert.ok(!/data-kind="end"/.test(day), "only your own get a send button");
  assert.ok(day.includes("&lt;b&gt;Howard"));
  assert.ok(day.indexOf("You saw") < day.indexOf("3 people saw"));
  assert.match(day, /data-sightings-list/);
  const other = sightingsView({ items, canSee: false });
  assert.ok(!other.includes("I see the front"));
  assert.equal(sightingsView({ items: [], canSee: false }), "");
  const none = sightingsView({ items: [], canSee: true });
  assert.match(none, /No sightings yet/);
  const note = sightingsView({ items: [], canSee: false, note: "This link is more than 6 hours old." });
  assert.match(note, /more than 6 hours old/);
});

test("markerText: crowd readings carry their count", () => {
  assert.equal(markerText(front({ from: "crowd", count: 3, at: NOW - min(6) }), NOW), "F 6m x3");
  assert.equal(markerText(front({ from: "crowd", count: 1, at: NOW }), NOW), "F now x1");
});

test("markerText: letter and short age", () => {
  assert.equal(markerText(front({ at: NOW }), NOW), "F now");
  assert.equal(markerText(front({ kind: "end", at: NOW - min(12) }), NOW), "E 12m");
  assert.equal(markerText(front({ at: NOW - min(65) }), NOW), "F 1h5m");
  assert.equal(markerText(front({ at: NOW - min(120) }), NOW), "F 2h");
});

test("browser wiring: the module ships, the page asks for sightings, the map takes markers", async () => {
  const { readFileSync } = await import("node:fs");
  const { BROWSER_LIBS } = await import("../lib/build-site.mjs");
  assert.ok(BROWSER_LIBS.includes("sightings.mjs"));
  const map = readFileSync(new URL("../site/map.mjs", import.meta.url), "utf8");
  assert.match(map, /setSightings/);
  const css = readFileSync(new URL("../site/app.css", import.meta.url), "utf8");
  assert.match(css, /\.map-sight/);
  assert.match(css, /:root\.night \.map-sight/);
  assert.match(css, /prefers-color-scheme: dark\)[^}]*\{[^]*?\.map-sight/);
});

// ---- Task 5: the crowd's sightings from the backend (the fetch is faked) ----
import { fetchCrowd, postCrowd, CROWD_WORDS } from "../lib/sightings.mjs";
import { sightingsList } from "../lib/views.mjs";

const LIVE = "https://live.example.test";
const body = (o) => ({ ok: true, status: 200, json: async () => o });
const good = { ok: true, front: { miles: 0.8, at: NOW - min(6), count: 3 }, end: null, count: 3 };

test("crowd sentence: count, kind, miles, street, age", () => {
  const c = { parade: "p1", kind: "front", miles: 0.8, at: NOW - min(6), from: "crowd", count: 3 };
  assert.equal(sightingText(c, route, NOW, null), "3 people saw the front about 0.8 miles along, on Howard Avenue, 6 minutes ago.");
  assert.equal(sightingText({ ...c, count: 1, kind: "end" }, route, NOW, null), "1 person saw the end about 0.8 miles along, on Howard Avenue, 6 minutes ago.");
  assert.match(sightingText(c, route, NOW, { miles: 0.5 }), / It had passed your spot\.$/);
});

test("fetchCrowd: asks for the parade, turns the pool into crowd sightings", async () => {
  const seen = [];
  const got = await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async (url, init) => { seen.push([url, init.signal instanceof AbortSignal]); return body(good); } });
  assert.deepEqual(seen, [[`${LIVE}/sightings?parade=p1`, true]]);
  assert.deepEqual(got, { sightings: [{ parade: "p1", kind: "front", miles: 0.8, at: NOW - min(6), from: "crowd", count: 3 }] });
  const empty = await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async () => body({ ok: true, front: null, end: null, count: 0 }) });
  assert.deepEqual(empty, { sightings: [] });
});

test("fetchCrowd: live null asks nothing", async () => {
  let called = 0;
  const got = await fetchCrowd(null, "p1", NOW, { fetchFn: async () => { called++; return body(good); } });
  assert.deepEqual(got, { sightings: [] });
  assert.equal(called, 0);
});

test("fetchCrowd: a timeout, a 5xx, a throw and a malformed body each say the words", async () => {
  const slow = (url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new Error("aborted"))));
  assert.deepEqual(await fetchCrowd(LIVE, "p1", NOW, { fetchFn: slow, limitMs: 20 }), { problem: CROWD_WORDS.unreachable });
  assert.deepEqual(await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async () => ({ ok: false, status: 503, json: async () => ({}) }) }), { problem: CROWD_WORDS.unreachable });
  assert.deepEqual(await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async () => { throw new TypeError("offline"); } }), { problem: CROWD_WORDS.unreachable });
  for (const bad of [null, "x", [], { ok: false }, { ok: true, front: { miles: "far", at: NOW, count: 2 } }, { ok: true, front: { miles: 1, at: NOW, count: 0 } }]) {
    assert.deepEqual(await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async () => body(bad) }), { problem: CROWD_WORDS.odd }, JSON.stringify(bad));
  }
  const notJson = { ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } };
  assert.deepEqual(await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async () => notJson }), { problem: CROWD_WORDS.odd });
  assert.match(CROWD_WORDS.unreachable, /Your own sightings still work\.$/);
  assert.ok(!CROWD_WORDS.unreachable.includes("\u2014"));
});

test("fetchCrowd: a stale or future reading is dropped, never shown without count and age", async () => {
  const got = await fetchCrowd(LIVE, "p1", NOW, { fetchFn: async () => body({ ok: true, front: { miles: 1, at: NOW - min(400), count: 4 }, end: { miles: 1, at: NOW + min(60), count: 2 } }) });
  assert.deepEqual(got, { sightings: [] });
});

test("postCrowd: one POST with parade, kind, miles; no retry; failures say so", async () => {
  const s = front({ miles: 0.83 });
  const calls = [];
  const ok = await postCrowd(LIVE, s, { fetchFn: async (url, init) => { calls.push([url, init.method, JSON.parse(init.body)]); return { ok: true, status: 201 }; } });
  assert.deepEqual(ok, { sent: true });
  assert.deepEqual(calls, [[`${LIVE}/sighting`, "POST", { parade: "p1", kind: "front", miles: 0.83 }]]);
  let n = 0;
  const fail = await postCrowd(LIVE, s, { fetchFn: async () => { n++; return { ok: false, status: 500 }; } });
  assert.deepEqual(fail, { problem: CROWD_WORDS.notSent });
  assert.equal(n, 1);
  assert.deepEqual(await postCrowd(LIVE, s, { fetchFn: async () => { throw new Error("x"); } }), { problem: CROWD_WORDS.notSent });
  const slow = (url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new Error("aborted"))));
  assert.deepEqual(await postCrowd(LIVE, s, { fetchFn: slow, limitMs: 20 }), { problem: CROWD_WORDS.notSent });
  assert.deepEqual(await postCrowd(LIVE, s, { fetchFn: async () => ({ ok: false, status: 429 }) }), { problem: CROWD_WORDS.slowDown });
  assert.deepEqual(await postCrowd(LIVE, s, { fetchFn: async () => ({ ok: false, status: 409 }) }), { problem: CROWD_WORDS.notToday });
  let called = 0;
  assert.deepEqual(await postCrowd(null, s, { fetchFn: async () => { called++; } }), { skipped: true });
  assert.equal(called, 0);
});

test("sightingsList: a crowd line has no separate label; a note shows with or without items", () => {
  const crowd = { kind: "front", label: "", text: "3 people saw the front about 0.8 miles along, 6 minutes ago." };
  const html = sightingsList({ items: [crowd], canSee: false, crowdNote: CROWD_WORDS.unreachable });
  assert.ok(!html.includes("<strong></strong>"));
  assert.match(html, /3 people saw the front/);
  assert.match(html, /Could not reach the sightings service/);
  assert.match(sightingsList({ items: [], canSee: true, crowdNote: "x y" }), /No sightings yet[^]*x y/);
  assert.equal(sightingsList({ items: [], canSee: false }), "");
});

// The page's wiring (the live address and the date gate, posting, the crowd line) is checked in
// real Chrome by scripts/ci/live.mjs. A hidden page is not driven there, so that stays here.
test("a hidden page does not ask the backend", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8");
  assert.match(app, /visibilityState === "hidden"/);
});

test("withoutYours: your own sent sighting is taken out of the crowd's count", async () => {
  const { withoutYours, sightingLabel, liveBase } = await import("../lib/sightings.mjs");
  const at = Date.UTC(2027, 1, 9, 19, 0);
  const crowd = [{ kind: "front", miles: 0.8, at, from: "crowd", count: 3 }, { kind: "end", miles: 0.2, at, from: "crowd", count: 1 }];
  const own = [{ kind: "front", miles: 0.85, at: at - 60000, from: "you", sent: true }, { kind: "end", miles: 0.2, at, from: "you", sent: true }];
  const out = withoutYours(crowd, own);
  assert.equal(out.length, 1);
  assert.equal(out[0].count, 2);
  assert.equal(sightingLabel(out[0]), "2 other people saw");
  assert.equal(withoutYours(crowd, [{ ...own[0], sent: false }]).length, 2, "not sent: the crowd does not include it");
  assert.equal(withoutYours(crowd, [{ ...own[0], miles: 2 }])[0].count, 3, "far off: someone else's");
  assert.equal(liveBase("https://x.example/"), "https://x.example");
});

test("keepSighting remembers a replaced sent sighting, so the crowd's count still leaves it out", async () => {
  const { withoutYours } = await import("../lib/sightings.mjs");
  const at = Date.UTC(2027, 1, 9, 19, 0);
  const sent = { parade: "p1", kind: "front", miles: 0.85, at: at - 60000, from: "you", sent: true };
  const later = { parade: "p1", kind: "front", miles: 0.8, at, from: "you" }; // tapped again, not sent (no signal)
  let list = keepSighting([], sent, at);
  list = keepSighting(list, later, at);
  assert.equal(list.length, 1);
  assert.equal(list[0].sent, undefined);
  assert.deepEqual(list[0].sentBefore, [{ miles: 0.85, at: at - 60000 }]);
  const crowd = [{ kind: "front", miles: 0.8, at, from: "crowd", count: 3 }];
  assert.equal(withoutYours(crowd, list)[0].count, 2, "the earlier sent tap is still yours");
  // The same sighting marked sent after it was kept is not remembered twice.
  const again = keepSighting(list, { ...later, sent: true }, at);
  assert.deepEqual(again[0].sentBefore, [{ miles: 0.85, at: at - 60000 }]);
  assert.equal(withoutYours(crowd, again)[0].count, 1, "two of the three are yours");
  assert.equal(withoutYours([{ ...crowd[0], count: 2 }], again).length, 0, "all of it was you");
  // Older than the window: forgotten.
  const stale = keepSighting([{ ...sent, at: at - min(SIGHT_WINDOW_MIN + 1) }], later, at);
  assert.equal(stale[0].sentBefore, undefined);
});

test("sightingsView: the note says what is sent when taps go to the sightings service", () => {
  const items = [];
  assert.match(sightingsView({ items, canSee: true }), /stays on this phone unless you send it by text/);
  const shared = sightingsView({ items, canSee: true, shared: true });
  assert.match(shared, /Only how far along the route you are goes to the sightings service, with no name/);
  assert.ok(!shared.includes("stays on this phone"));
});
