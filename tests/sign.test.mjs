import { test } from "node:test";
import assert from "node:assert/strict";
import { qrMatrix, qrSvg } from "../lib/qr.mjs";
import { doorText } from "../lib/along.mjs";
import { parseHash, signHash, spotUrl } from "../lib/links.mjs";
import { signView, paradeView, pageTitle } from "../lib/views.mjs";

const EM = String.fromCharCode(0x2014);

// Codes were checked by decoding them with OpenCV for versions 1 to 10; these pin the structure.
test("qrMatrix: size grows with the text; finders in three corners; too long is null", () => {
  assert.equal(qrMatrix("A").length, 21);
  assert.equal(qrMatrix("https://example.org/#/p/os-downtown/at/30.4111,-88.8270").length, 33); // version 4
  assert.equal(qrMatrix("w".repeat(213)).length, 57); // version 10
  assert.equal(qrMatrix("w".repeat(214)), null);
  const m = qrMatrix("hello");
  const n = m.length;
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    assert.equal(m[r0][c0], true);
    assert.equal(m[r0 + 1][c0 + 1], false);
    assert.equal(m[r0 + 3][c0 + 3], true);
  }
  assert.equal(m[n - 8][8], true, "the dark module");
  assert.deepEqual(qrMatrix("same"), qrMatrix("same"));
});

test("qrSvg: quiet zone, label, nothing for text too long", () => {
  const svg = qrSvg("hello", { size: 120, label: "Code <x>" });
  assert.match(svg, /viewBox="0 0 29 29"/);
  assert.match(svg, /aria-label="Code &#60;x&#62;"/);
  assert.equal(qrSvg("w".repeat(300)), "");
});

const legs = [{ along: "Main Street", lengthMiles: 0.6 }, { along: "Howard Avenue", lengthMiles: 0.6 }];

test("doorText: along, ends, unknown direction, too far", () => {
  assert.equal(doorText({ miles: 0.8, offMetres: 15, leg: 1, totalMiles: 1.2 }, legs),
    "This door is about 0.8 miles along the route from the start (along Howard Avenue). The front passes the start first, then reaches here.");
  assert.match(doorText({ miles: 0, offMetres: 5, leg: 0, totalMiles: 1.2 }, legs), /at the start of the route/);
  assert.match(doorText({ miles: 1.2, offMetres: 5, leg: 1, totalMiles: 1.2 }, legs), /the front reaches it last/);
  assert.match(doorText({ miles: 0.3, offMetres: 5, leg: 0, totalMiles: 1.2 }, legs, false), /one way round, or 0\.9 miles the other/);
  assert.equal(doorText({ miles: 0.3, offMetres: 900, leg: 0, totalMiles: 1.2 }, legs), null);
});

test("links: the sign page", () => {
  assert.equal(signHash("jcca", 30.36789, -88.55551), "#/p/jcca/sign/30.3679,-88.5555");
  assert.deepEqual(parseHash("#/p/jcca/sign/30.3679,-88.5555"), { view: "sign", id: "jcca", spot: { lat: 30.3679, lon: -88.5555 } });
  assert.deepEqual(parseHash("#/p/jcca/sign/nonsense"), { view: "parade", id: "jcca" });
});

const row = { id: "jcca", name: "JCCA parade", city: "Pascagoula", dateText: "Sat, Feb 13, 2027", timeText: "12:00 pm", timeIsUsual: false,
  status: "confirmed", statusLabel: "Confirmed", statusMeaning: "Read on the organizer's or the city's page.",
  sourceLinks: [{ name: "City of Pascagoula", url: "https://example.org/x" }], checkedText: "Mon, Nov 23, 2026", tags: [], followedBy: [] };
const spot = { lat: 30.36, lon: -88.55 };
const door = "This door is about 0.8 miles along the route from the start (along Market Street). The front passes the start first, then reaches here.";

test("signView: date with label and source, the door, no guessed time, a code once there is an address", () => {
  const before = signView({ row, config: { name: "Parade Day", origin: null }, spot, door });
  assert.match(before, /<h1>JCCA parade<\/h1>/);
  assert.match(before, /Sat, Feb 13, 2027, 12:00 pm/);
  assert.match(before, /status-confirmed">Confirmed</);
  assert.match(before, /Source: City of Pascagoula\. Checked Mon, Nov 23, 2026\./);
  assert.match(before, /0\.8 miles along the route/);
  assert.match(before, /Check on the day/);
  assert.doesNotMatch(before, /Not official/i);
  assert.match(before, /once this page has its public address/);
  assert.doesNotMatch(before, /<svg/);
  assert.match(before, /data-action="print"/);
  assert.ok(!before.includes(EM));
  const after = signView({ row, config: { name: "Parade Day", origin: "https://example.org" }, spot, door });
  assert.match(after, /<div class="sign-code"><svg/);
  assert.match(after, /<p>example\.org\/p\/jcca<\/p>/);
  assert.equal(after.includes(qrSvg(spotUrl({ origin: "https://example.org" }, row.id, spot.lat, spot.lon), { size: 180, label: "Code that opens Parade Day at this spot" })), true, "the code encodes the spot address");
  assert.match(after, /aria-label="Code that opens Parade Day at this spot"/);
  assert.equal(pageTitle({ view: "sign" }, row, { name: "Parade Day" }), "Window sign: JCCA parade | Parade Day");
});

test("signView: too far from the route makes no sign", () => {
  const h = signView({ row, config: { name: "Parade Day", origin: "https://example.org" }, spot, door: null });
  assert.match(h, /too far from the route/);
  assert.doesNotMatch(h, /<svg|data-action="print"/);
});

test("parade page offers a sign only when it has a route line", () => {
  const line = { kind: "line", heading: "Route", lines: [], legs: [], lengthText: null, boxedIn: null };
  assert.match(paradeView({ row, routeInfo: line, config: {} }), /data-action="make-sign"/);
  assert.doesNotMatch(paradeView({ row, routeInfo: { ...line, kind: "none" }, config: {} }), /make-sign/);
});
