import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptLink, keepSighting, freshSightings, SIGHT_WINDOW_MIN } from "../lib/sightings.mjs";
import { markerText, ageText, sightingLabel, sightingText, smsText } from "../lib/live-words.mjs";
import { pointAlong, snapSighting, SIGHT_MAX_OFF } from "../lib/route-geometry.mjs";
import { seenHash, seenUrl, parseHash } from "../lib/links.mjs";
import { sightingsView } from "../lib/live-views.mjs";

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
  assert.equal(sightingText(front(), route, NOW, null, false), "Front seen on this stretch, on Howard Avenue, 12 minutes ago.");
});

test("sightingLabel by source", () => {
  assert.equal(sightingLabel(front()), "You saw");
  assert.equal(sightingLabel(front({ from: "link" })), "A text link says");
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
  assert.equal(far.problem, "You look to be about 1,000 feet or more from the route.");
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
  assert.match(none, /<p>No one has reported this parade yet\. Most parades get no reports\. Check the source for delays\.<\/p>/);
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
  for (const name of ["sightings.mjs", "live-words.mjs", "live-fetch.mjs", "live-outbox.mjs", "live-poll.mjs", "route-geometry.mjs"]) assert.ok(BROWSER_LIBS.includes(name), name);
  const map = readFileSync(new URL("../site/map.mjs", import.meta.url), "utf8");
  assert.match(map, /setSightings/);
  const css = readFileSync(new URL("../site/app.css", import.meta.url), "utf8");
  assert.match(css, /\.map-sight/);
  assert.match(css, /prefers-color-scheme: dark\)[^}]*\{[^]*?\.map-sight/);
});

import { sightingsList } from "../lib/live-views.mjs";
import { CROWD_WORDS } from "../lib/live-words.mjs";

test("sightingsList: a crowd line has no separate label; a note shows with or without items", () => {
  const crowd = { kind: "front", label: "", text: "3 people saw the front about 0.8 miles along, 6 minutes ago." };
  const html = sightingsList({ items: [crowd], canSee: false, crowdNote: CROWD_WORDS.unreachable });
  assert.ok(!html.includes("<strong></strong>"));
  assert.match(html, /3 people saw the front/);
  assert.match(html, /Could not reach the sightings service/);
  assert.match(sightingsList({ items: [], canSee: true, crowdNote: "x y" }), /x y/);
  assert.ok(!sightingsList({ items: [], canSee: true, crowdNote: "x y" }).includes("No one has reported"), "a note in place of none yet");
  assert.equal(sightingsList({ items: [], canSee: false }), "");
});

// The page's wiring (the live address and the date gate, posting, the crowd line) is checked in
// real Chrome by scripts/ci/live.mjs. A hidden page is not driven there, so that stays here.
test("a hidden page does not ask the backend", async () => {
  const { readFileSync } = await import("node:fs");
  const live = readFileSync(new URL("../site/live.mjs", import.meta.url), "utf8");
  assert.match(live, /visibilityState === "hidden"/);
});

test("withoutYours: your own sent sighting is taken out of the crowd's count", async () => {
  const { withoutYours } = await import("../lib/sightings.mjs");
  const { sightingLabel } = await import("../lib/live-words.mjs");
  const { liveBase } = await import("../lib/live-fetch.mjs");
  const at = Date.UTC(2027, 1, 9, 19, 0);
  const crowd = [{ kind: "front", miles: 0.8, at, from: "crowd", count: 3 }, { kind: "end", miles: 0.2, at, from: "crowd", count: 1 }];
  const own = [{ kind: "front", miles: 0.85, at: at - 60000, from: "you", sent: true }, { kind: "end", miles: 0.2, at, from: "you", sent: true }];
  const out = withoutYours(crowd, own);
  assert.equal(out.length, 1);
  assert.equal(out[0].count, 2);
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

test("sightingsView: an old reading shows under Last report on the first draw too, not none yet", () => {
  const last = [{ text: "Front about 0.8 miles along, 1 hour 5 minutes ago." }];
  const html = sightingsView({ items: [], last, canSee: true });
  assert.match(html, /<h3>Last report<\/h3>\n<p class="note">Front about 0\.8 miles along, 1 hour 5 minutes ago\.<\/p>/);
  assert.ok(!html.includes("No one has reported"));
  assert.equal(html.match(/<div data-sightings-list role="status">\n([^]*)\n<\/div>/)[1], sightingsList({ items: [], last, canSee: true }), "the same list the refresh writes");
});

// ---- version 1: one live read, its sentences, the outbox ----
import { readdirSync, readFileSync as readText } from "node:fs";
import { withoutYours } from "../lib/sightings.mjs";
import { readingLines, LIVE_WORDS, TRUSTED_WORDS, TRUSTED_DEFAULT } from "../lib/live-words.mjs";
import { fetchLive, readLive } from "../lib/live-fetch.mjs";
import { postSighting, keepOutbox, flushOutbox } from "../lib/live-outbox.mjs";
import { routeIsAmbiguous } from "../lib/route-geometry.mjs";
import { pack } from "../lib/wire.mjs";
import { POOL_MILES, POOL_MS } from "../lib/live.mjs";

// Every module the old lib/sightings.mjs became, so a text guard over it still covers all of it.
const SIGHTING_LIBS = ["../lib/sightings.mjs", "../lib/live-words.mjs", "../lib/live-fetch.mjs", "../lib/live-outbox.mjs", "../lib/live-poll.mjs", "../lib/route-geometry.mjs"];
const LIVE = "https://live.example.test";
const O = "p1@2027-01-01";
const sec = (m) => m * 60;
const reading = (over = {}) => ({ miles: 0.8, count: 3, age: sec(5), basis: "crowd", ...over });
const answer = (over = {}) => ({ ok: true, v: 1, o: O, status: null, front: reading(), end: null, parking: [], poll: 90, rest: null, at: NOW, ...over });
// The answer arrived a minute ago: the server's age plus that minute.
const lines = (over = {}, opts = {}) => readingLines({ answer: answer(over), receivedAt: NOW - 60000, now: NOW, route, spot: null, loop: false, own: [], ...opts });
const textOf = (got) => got.items.map((i) => i.text);

test("live sentences: crowd, single and trusted, with the server's age plus the time since the answer", () => {
  assert.deepEqual(textOf(lines()), ["3 reports: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.equal(lines().items[0].muted, false);
  assert.deepEqual(textOf(lines({ front: null, end: reading({ miles: 1.5, count: 2, age: 0 }) })), ["2 reports: end about 1.5 miles along, on Beach Boulevard, 1 minute ago."]);
  const single = lines({ front: reading({ count: 1, basis: "single" }) }, { spot: { miles: 1.0 } });
  assert.deepEqual(textOf(single), ["1 report, not confirmed: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.equal(single.items[0].muted, true, "one report is muted, and makes no claim about your spot");
  assert.deepEqual(textOf(lines({ front: reading({ count: 1, basis: "trusted", label: "organiser" }) })), ["From the parade's organizers: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.deepEqual(textOf(lines({ front: reading({ count: 1, basis: "trusted", label: "city" }) })), ["From a city source: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.deepEqual(textOf(lines({ front: reading({ count: 1, basis: "trusted", label: "volunteer" }) })), ["From a volunteer on the route: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.deepEqual(textOf(lines({ front: reading({ count: 1, basis: "trusted" }) })), [`${TRUSTED_DEFAULT}: front about 0.8 miles along, on Howard Avenue, 6 minutes ago.`]);
  assert.deepEqual(TRUSTED_WORDS, { organiser: "From the parade's organizers", city: "From a city source", volunteer: "From a volunteer on the route" });
});

test("live sentences: your saved spot, under 45 minutes, only for agreed readings", () => {
  assert.deepEqual(textOf(lines({}, { spot: { miles: 0.5 } })), ["3 reports: front about 0.8 miles along, on Howard Avenue, 6 minutes ago. It had passed your spot."]);
  assert.deepEqual(textOf(lines({}, { spot: { miles: 1.0 } })), ["3 reports: front about 0.8 miles along, on Howard Avenue, 6 minutes ago. It had not reached your spot yet."]);
});

test("live sentences: the age bands", () => {
  const at = (minutes, opts) => lines({ front: reading({ age: sec(minutes) - 60 }) }, opts);
  assert.equal(at(14).items[0].muted, false);
  const band = at(15, { spot: { miles: 1.0 } });
  assert.deepEqual(textOf(band), ["3 reports: front about 0.8 miles along, on Howard Avenue, 15 minutes ago. It had not reached your spot yet. It may have moved since."]);
  assert.equal(band.items[0].muted, true);
  assert.deepEqual(textOf(at(45)), ["3 reports: front about 0.8 miles along, on Howard Avenue, 45 minutes ago. It may have moved since."]);
  const old = at(65, { spot: { miles: 1.0 } });
  assert.deepEqual(old.items, [], "over 45 minutes: no headline");
  assert.deepEqual(old.last.map((l) => l.text), ["Front about 0.8 miles along, 1 hour 5 minutes ago."]);
});

test("live sentences: a loop or out-and-back route says on this stretch and makes no claim", () => {
  assert.deepEqual(textOf(lines({}, { loop: true, spot: { miles: 0.5 } })), ["3 reports: front on this stretch, on Howard Avenue, 6 minutes ago."]);
  assert.deepEqual(lines({ front: reading({ age: sec(64) }) }, { loop: true }).last.map((l) => l.text), ["Front on this stretch, 1 hour 5 minutes ago."]);
});

test("live sentences: your own sent readings are left out of the count", () => {
  const own = [{ parade: "p1", kind: "front", miles: 0.85, at: NOW - min(5), from: "you", sent: true }];
  assert.deepEqual(textOf(lines({}, { own })), ["2 reports: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.deepEqual(textOf(lines({ front: reading({ count: 2 }) }, { own })), ["1 report, not confirmed: front about 0.8 miles along, on Howard Avenue, 6 minutes ago."]);
  assert.deepEqual(lines({ front: reading({ count: 1, basis: "single" }) }, { own }).items, [], "only you: not shown as anyone's report");
  assert.equal(lines({ front: reading({ count: 1, basis: "trusted" }) }, { own }).items.length, 1, "a trusted reading is never yours");
});

test("withoutYours pools as the backend does: POOL_MILES and POOL_MS", () => {
  const at = NOW;
  const crowd = [{ kind: "front", miles: 1.0, at, count: 3 }];
  const near = (dm, dt) => [{ kind: "front", miles: 1.0 + dm, at: at - dt, from: "you", sent: true }];
  assert.equal(withoutYours(crowd, near(POOL_MILES - 0.01, POOL_MS - 60000))[0].count, 2);
  assert.equal(withoutYours(crowd, near(POOL_MILES + 0.01, 0))[0].count, 3);
  assert.equal(withoutYours(crowd, near(0, POOL_MS + 60000))[0].count, 3);
  for (const f of SIGHTING_LIBS) assert.ok(!/CLUSTER_/.test(readText(new URL(f, import.meta.url), "utf8")), f);
});

test("the state words, exactly", () => {
  assert.deepEqual(LIVE_WORDS, {
    noneYet: "No one has reported this parade yet. Most parades get no reports. Check the source for delays.",
    noRoute: "This route has no map yet, so live reports are off.",
    beforeWindow: "Live reports from people on the route show here from 90 minutes before the start.",
    paused: "Live reports are paused for this parade.",
    resting: "Live reports are resting. Everything else on this page works.",
    noSignal: "No signal. Your sighting is saved and will be sent if you get signal within 20 minutes.",
  });
  for (const w of Object.values(LIVE_WORDS)) assert.ok(!w.includes("\u2014") && !/\d:\d\d|\b[ap]m\b/.test(w), w);
});

// A straight line about 1.9 km east; an out-and-back on the same street; a square loop of about 1 km sides.
const line = (coords) => ({ geometry: { type: "LineString", coordinates: coords }, properties: {} });
test("routeIsAmbiguous: straight, out-and-back, closed loop", () => {
  assert.equal(routeIsAmbiguous(line([[-89, 30], [-88.98, 30]])), false);
  assert.equal(routeIsAmbiguous(line([[-89, 30], [-88.98, 30], [-89, 30.0001]])), true);
  assert.equal(routeIsAmbiguous(line([[-89, 30], [-88.99, 30], [-88.99, 30.009], [-89, 30.009], [-89, 30]])), false);
  assert.equal(routeIsAmbiguous(line([[-89, 30]])), false);
  assert.equal(routeIsAmbiguous(null), false);
});

test("routeIsAmbiguous runs on every traced route and answers true or false", (t) => {
  const dir = new URL("../data/routes/", import.meta.url);
  const names = readdirSync(dir).filter((n) => n.endsWith(".geojson"));
  let yes = 0;
  for (const n of names) {
    const got = routeIsAmbiguous(JSON.parse(readText(new URL(n, dir), "utf8")));
    assert.equal(typeof got, "boolean", n);
    if (got) yes++;
  }
  t.diagnostic(`routeIsAmbiguous: ${yes} of ${names.length} route files read as a loop or out-and-back`);
});

const reply = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
const notJson = (status = 200) => ({ ok: status < 400, status, json: async () => { throw new SyntaxError("<html>"); } });

test("fetchLive: one GET of /v1/live built by the wire, and a good answer read", async () => {
  const seen = [];
  const got = await fetchLive(LIVE, O, { fetchFn: async (url, init) => { seen.push([url, init.cache, init.signal instanceof AbortSignal, init.method]); return reply(answer({ parking: [{ cell: "30.393,-88.995", state: "full", count: 2, age: 60 }] })); } });
  assert.deepEqual(seen, [[`${LIVE}/v1/live${pack("live", { o: O })}`, "no-store", true, undefined]]);
  assert.deepEqual(got.answer, { o: O, status: null, front: reading(), end: null, parking: [{ cell: "30.393,-88.995", state: "full", count: 2, age: 60 }], poll: 90, rest: null });
  const st = await fetchLive(LIVE, O, { fetchFn: async () => reply(answer({ status: { state: "delayed", note: "Rain", source: "City", at: new Date(NOW).toISOString() }, rest: "paused", front: null })) });
  assert.equal(st.answer.status.state, "delayed");
  assert.equal(st.answer.rest, "paused");
  const paused = await fetchLive(LIVE, O, { fetchFn: async () => reply(answer({ rest: "paused", front: null, end: null, parking: null })) });
  assert.deepEqual(paused.answer, { o: O, status: null, front: null, end: null, parking: [], poll: 90, rest: "paused" }, "paused sends front, end and parking null");
});

test("fetchLive: a malformed answer is refused with the quiet words", async () => {
  const bads = [null, [], "x", { ok: false }, answer({ v: 2 }), answer({ o: "p2@2027-01-01" }), answer({ front: { miles: -1, count: 1, age: 0, basis: "crowd" } }),
    answer({ front: reading({ basis: "guess" }) }), answer({ front: reading({ count: 0 }) }), answer({ front: reading({ age: -5 }) }), answer({ end: "far" }),
    answer({ parking: [{ cell: "30.3931,-88.995", state: "full", count: 2, age: 0 }] }), answer({ parking: [{ cell: "30.393,-88.995", state: "huge", count: 2, age: 0 }] }), answer({ parking: null }),
    answer({ poll: "soon" }), answer({ rest: "asleep" }), answer({ front: reading({ basis: "trusted", label: "mayor" }) })];
  for (const bad of bads) assert.deepEqual(await fetchLive(LIVE, O, { fetchFn: async () => reply(bad) }), { problem: CROWD_WORDS.odd }, JSON.stringify(bad));
  assert.equal(readLive(answer(), O).o, O);
  assert.equal(readLive(answer(), "p2@2027-01-01"), null);
});

test("fetchLive: resting, a page that is not the backend's, and no signal", async () => {
  const at = (fetchFn, online = true) => fetchLive(LIVE, O, { fetchFn, online });
  assert.deepEqual(await at(async () => reply({ ok: false, error: "resting" }, 503)), { problem: LIVE_WORDS.resting });
  assert.deepEqual(await at(async () => notJson(200)), { problem: LIVE_WORDS.resting }, "an answer that is not JSON, online");
  assert.deepEqual(await at(async () => notJson(429)), { problem: LIVE_WORDS.resting }, "an error page with its status readable");
  assert.deepEqual(await at(async () => { throw new TypeError("Failed to fetch"); }), { problem: LIVE_WORDS.resting }, "a page with no CORS headers fails the fetch while online");
  assert.deepEqual(await at(async () => { throw new TypeError("Failed to fetch"); }, false), { problem: CROWD_WORDS.unreachable });
  let asked = 0;
  assert.deepEqual(await at(async () => { asked++; return reply(answer()); }, false), { problem: CROWD_WORDS.unreachable });
  assert.equal(asked, 0, "offline: nothing is asked");
  const slow = (url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
  assert.deepEqual(await fetchLive(LIVE, O, { fetchFn: slow, limitMs: 20 }), { problem: CROWD_WORDS.unreachable });
  assert.deepEqual(await at(async () => reply({ ok: false, error: "none" }, 404)), { problem: CROWD_WORDS.odd });
  assert.deepEqual(await fetchLive(null, O, { fetchFn: async () => assert.fail("no backend, no ask") }), { answer: null });
});

test("postSighting: the public call only, built by the wire; a server answer and no answer told apart", async () => {
  const calls = [];
  const ok = await postSighting(LIVE, { o: O, what: "front", miles: 0.83 }, { fetchFn: async (url, init) => { calls.push([url, init.method, init.body, init.headers]); return { ok: true, status: 201 }; } });
  assert.deepEqual(ok, { sent: true });
  assert.deepEqual(calls, [[`${LIVE}/v1/sighting`, "POST", pack("sighting", { o: O, what: "front", miles: 0.83 }), { "content-type": "application/json" }]]);
  await postSighting(LIVE, { o: O, what: "end", miles: 1, seenAgo: 300 }, { fetchFn: async (url, init) => { calls.push(JSON.parse(init.body)); return { ok: true, status: 201 }; } });
  assert.deepEqual(calls[1], { o: O, what: "end", miles: 1, seenAgo: 300 });
  const err = (status, error) => async () => reply({ ok: false, error }, status);
  const post = (fetchFn) => postSighting(LIVE, { o: O, what: "front", miles: 1 }, { fetchFn });
  assert.deepEqual(await post(err(429, "busy")), { problem: CROWD_WORDS.slowDown });
  assert.deepEqual(await post(err(409, "not-open")), { problem: CROWD_WORDS.notToday });
  assert.deepEqual(await post(err(423, "paused")), { problem: LIVE_WORDS.paused });
  assert.deepEqual(await post(err(503, "resting")), { problem: LIVE_WORDS.resting });
  assert.deepEqual(await post(err(400, "invalid")), { problem: CROWD_WORDS.notSent });
  assert.deepEqual(await post(async () => notJson(503)), { problem: LIVE_WORDS.resting });
  assert.deepEqual(await post(async () => { throw new TypeError("x"); }), { unsent: true });
});

test("the public page never calls the admin sighting route, even with an admin key saved on the phone", async () => {
  for (const f of ["../site/live.mjs", ...SIGHTING_LIBS, "../lib/parking-reports.mjs", "../lib/live-views.mjs"]) {
    const src = readText(new URL(f, import.meta.url), "utf8");
    assert.ok(!/admin|authorization|bearer/i.test(src), f);
  }
  const saved = new Map([["mambo-admin-key", "mk_test"]]);
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null };
  try {
    const calls = [];
    await postSighting(LIVE, { o: O, what: "front", miles: 1 }, { fetchFn: async (url, init) => { calls.push([url, init.headers]); return { ok: true, status: 201 }; } });
    assert.deepEqual(calls, [[`${LIVE}/v1/sighting`, { "content-type": "application/json" }]]);
  } finally { delete globalThis.localStorage; }
});

test("outbox: kept with seenAt, sent with its real age under 20 minutes, dropped after", async () => {
  const entry = (minutesAgo, over = {}) => ({ parade: "p1", o: O, what: "front", miles: 0.8, seenAt: NOW - min(minutesAgo), ...over });
  let box = keepOutbox([], entry(5));
  box = keepOutbox(box, entry(25, { what: "end" }));
  box = keepOutbox(box, { nonsense: true });
  assert.deepEqual(box, [entry(5), entry(25, { what: "end" })]);
  const sent = [];
  const got = await flushOutbox(LIVE, box, NOW, { fetchFn: async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 201 }; } });
  assert.deepEqual(sent, [{ o: O, what: "front", miles: 0.8, seenAgo: 300 }]);
  assert.deepEqual(got, { left: [], sent: [entry(5)], answered: [entry(5)], dropped: [entry(25, { what: "end" })] });
  const odd = await flushOutbox(LIVE, [entry(5.5)], NOW, { fetchFn: async (url, init) => { sent.push(JSON.parse(init.body).seenAgo); return reply({ ok: false, error: "busy" }, 429); } });
  assert.equal(sent.at(-1), 330, "whole seconds");
  assert.deepEqual(odd.left, [], "removed on any server answer");
  assert.deepEqual(odd.answered, [entry(5.5)]);
  const none = await flushOutbox(LIVE, [entry(1), entry(2)], NOW, { fetchFn: async () => { throw new TypeError("offline"); } });
  assert.deepEqual(none.left, [entry(1), entry(2)], "still no signal: kept, and the rest not tried");
  assert.equal((await flushOutbox(LIVE, [entry(19.99)], NOW, { fetchFn: async () => ({ ok: true, status: 201 }) })).sent.length, 1);
  assert.equal((await flushOutbox(LIVE, [entry(20)], NOW, { fetchFn: async () => assert.fail("too old") })).dropped.length, 1);
});

test("seenUrl: the page address with the sighting after the #; no origin keeps the hash form", () => {
  assert.equal(seenUrl({ origin: "https://x.test/" }, "os-night", "front", 0.8, 29_000_000), "https://x.test/p/os-night/#seen=front/0.80/29000000");
  assert.equal(seenUrl({ origin: null }, "os-night", "front", 0.8, 29_000_000), seenHash("os-night", "front", 0.8, 29_000_000));
});
