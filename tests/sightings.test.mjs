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
