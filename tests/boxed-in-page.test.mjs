import { test } from "node:test";
import assert from "node:assert/strict";
import { routeInfo } from "../lib/view-model.mjs";
import { paradeView } from "../lib/views.mjs";
import { boxedInLayers, positionNote } from "../lib/map-data.mjs";
import { mapLegend, dropBoxedLegend } from "../lib/map-legend.mjs";
import { whereNote } from "../lib/boxed-in.mjs";

const EM = String.fromCharCode(0x2014);
const streets = [[[-88.8, 30.4], [-88.8, 30.41]]];
const route = [[-88.79, 30.4], [-88.79, 30.41]];
const feature = (props = {}) => ({
  type: "Feature",
  properties: { group: "g", year: 2027, review: "developer-reviewed", directionKnown: true, lengthMiles: 1, legs: [], boxedIn: { streets, metres: 500, review: "developer-reviewed" }, ...props },
  geometry: { type: "LineString", coordinates: route },
});
const parking = (items) => ({ year: 2027, empty: false, groups: [{ kind: "closure", heading: "Street closures", items }] });
const closure = (over = {}) => ({ text: "x", timeText: "3:00 pm", lastSeasonYear: null, reported: false, sourceLinks: [], checkedText: null, ...over });

const MAPPED = "The streets marked on the map are boxed in by the route. Parked there, you cannot drive out until the last float has passed and the streets reopen.";
const PLAIN = "Some streets are boxed in by the route: parked inside it, you cannot drive out until the last float has passed and the streets reopen.";
const NOTE = "Worked out from the route line and the street map. An estimate: a street may have a way out this page cannot see.";

test("routeInfo: no boxed-in streets means null", () => {
  assert.equal(routeInfo({}, feature({ boxedIn: undefined }), 2027, { hasMap: true }).boxedIn, null);
  assert.equal(routeInfo({}, undefined, 2027).boxedIn, null);
});

test("routeInfo: boxed-in text with and without a map, note, review", () => {
  const withMap = routeInfo({}, feature(), 2027, { hasMap: true }).boxedIn;
  assert.equal(withMap.text, MAPPED);
  assert.equal(withMap.note, NOTE);
  assert.equal(withMap.textNoMap, PLAIN);
  assert.equal(routeInfo({}, feature(), 2027).boxedIn.text, PLAIN);
  const un = routeInfo({}, feature({ boxedIn: { streets, metres: 5, review: "unreviewed" } }), 2027, { hasMap: true }).boxedIn;
  assert.equal(un.note, `${NOTE} Not yet checked by someone who knows the area.`);
});

test("routeInfo: closure time starts the text, only this season's", () => {
  const t = routeInfo({}, feature(), 2027, { hasMap: true, parking: parking([closure()]) }).boxedIn;
  assert.equal(t.text, `Streets close at 3:00 pm. ${MAPPED}`);
  assert.equal(t.textNoMap, `Streets close at 3:00 pm. ${PLAIN}`);
  const old = routeInfo({}, feature(), 2027, { hasMap: true, parking: parking([closure({ lastSeasonYear: 2026 })]) }).boxedIn;
  assert.equal(old.text, MAPPED);
  const none = routeInfo({}, feature(), 2027, { hasMap: true, parking: parking([closure({ timeText: null })]) }).boxedIn;
  assert.equal(none.text, MAPPED);
});

test("routeInfo: a reported closure time is labeled; a primary one wins", () => {
  const rep = routeInfo({}, feature(), 2027, { hasMap: true, parking: parking([closure({ reported: true })]) }).boxedIn;
  assert.equal(rep.text, `Reported: streets close at 3:00 pm. ${MAPPED}`);
  const both = routeInfo({}, feature(), 2027, { hasMap: true, parking: parking([closure({ reported: true, timeText: "1:00 pm" }), closure({ timeText: "4:00 pm" })]) }).boxedIn;
  assert.equal(both.text, `Streets close at 4:00 pm. ${MAPPED}`);
});

test("legend: the orange-streets sentence can be dropped", () => {
  const withIt = mapLegend(feature());
  const without = dropBoxedLegend(withIt);
  assert.ok(withIt.includes("Orange streets"));
  assert.ok(!without.includes("Orange"));
  assert.equal(without, mapLegend(feature({ boxedIn: undefined })));
});

test("views: the legend paragraph can be found to rewrite", () => {
  const info = routeInfo(row, feature(), 2027, { hasMap: true });
  assert.ok(paradeView({ row, routeInfo: info, config: cfg, spot: null, mapLegend: 'L"<' }).includes('<p class="map-legend" data-map-legend>L&quot;&lt;</p>'));
});

const row = { id: "a", name: "N", city: "C", organiser: null, tags: [], dateText: "d", timeText: "t", status: "confirmed", statusLabel: "Confirmed", statusMeaning: "m", date: "2027-01-30", sourceLinks: [], rollsBehind: null, followedBy: [] };
const cfg = { name: "N", corrections: null };

test("views: subheading, text and note, with and without the map", () => {
  const info = routeInfo(row, feature(), 2027, { hasMap: true });
  const withMap = paradeView({ row, routeInfo: info, config: cfg, spot: null, mapLegend: "L" });
  assert.ok(withMap.includes("<h3>Boxed in while it runs</h3>"));
  assert.ok(withMap.includes(MAPPED));
  assert.ok(withMap.includes(NOTE));
  const noMap = paradeView({ row, routeInfo: routeInfo(row, feature(), 2027), config: cfg, spot: null });
  assert.ok(noMap.includes("<h3>Boxed in while it runs</h3>"));
  assert.ok(noMap.includes(PLAIN));
  assert.ok(!paradeView({ row, routeInfo: routeInfo(row, feature({ boxedIn: undefined }), 2027), config: cfg, spot: null }).includes("Boxed in while"));
});

test("views: boxed-in words are escaped", () => {
  const info = routeInfo(row, feature(), 2027, { hasMap: true });
  info.boxedIn = { text: 'T <b>"q"</b>', textNoMap: 'N <i>"q"</i>', note: 'No <u>"q"</u>' };
  const h = paradeView({ row, routeInfo: info, config: cfg, spot: null, mapLegend: "L" });
  for (const raw of ["<b>", "<i>", "<u>", '"q"']) assert.ok(!h.includes(raw), raw);
  assert.ok(h.includes("T &lt;b&gt;&quot;q&quot;&lt;/b&gt;"));
  assert.ok(!h.includes(EM));
});

test("mapLegend names the orange streets only when there are some", () => {
  assert.ok(mapLegend(feature()).includes("Orange streets are boxed in while the parade runs (an estimate)."));
  assert.ok(!mapLegend(feature({ boxedIn: undefined })).includes("Orange"));
});

test("boxedInLayers: a wide orange line at partial opacity, readable in both themes", () => {
  for (const dark of [false, true]) {
    const layers = boxedInLayers({ source: "boxed", dark });
    assert.equal(layers.length, 1);
    const [l] = layers;
    assert.equal(l.type, "line");
    assert.equal(l.source, "boxed");
    assert.ok(l.paint["line-width"] >= 10);
    assert.ok(l.paint["line-opacity"] > 0 && l.paint["line-opacity"] < 1);
  }
  assert.notEqual(boxedInLayers({ source: "b", dark: true })[0].paint["line-color"], boxedInLayers({ source: "b", dark: false })[0].paint["line-color"]);
});

test("whereNote: inside, else a distance and a side, with rounding", () => {
  const on = [-88.8, 30.405];
  assert.equal(whereNote(streets, route, on), "You look to be on a boxed-in street: you cannot drive out until the route reopens. An estimate.");
  // about 300 m west of the route line: 0.00315 deg lon at this latitude
  const west = whereNote([], route, [-88.79 - 0.00315, 30.405]);
  assert.equal(west, "You are about 1,000 feet west of the route.");
  const far = whereNote([], route, [-88.79 - 0.0315, 30.405]);
  assert.match(far, /^You are about 1\.9 miles west of the route\.$/);
  assert.equal(whereNote([], route, [-88.79, 30.405]), "You are on the route.");
  assert.equal(whereNote(null, route, [-88.79 - 0.00315, 30.405]), "You are about 1,000 feet west of the route.");
});

test("positionNote adds the where sentence after the accuracy sentence, only inside the map", () => {
  const n = positionNote({ inside: true, accuracy: 12, where: "W." });
  assert.ok(n.endsWith("It never leaves your phone. W."));
  assert.ok(!positionNote({ inside: false, accuracy: 12, where: "W." }).includes("W."));
  assert.ok(!positionNote({ inside: true, accuracy: 12 }).includes("undefined"));
});
