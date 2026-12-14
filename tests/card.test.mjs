import { test } from "node:test";
import assert from "node:assert/strict";
import { routeCardSvg, cardFiles, cardLines } from "../lib/card.mjs";
import { planBuild, BROWSER_LIBS } from "../lib/build-site.mjs";
import { parseHash, cardHash } from "../lib/links.mjs";
import { cardView, cardSnippet, paradeView, pageTitle } from "../lib/views.mjs";
import { flat } from "../lib/data-files.mjs";
import { edition, model, run, series } from "./fixtures/build.mjs";

const EM = String.fromCharCode(0x2014);
const feature = (over = {}) => ({
  type: "Feature",
  properties: { group: "g", year: 2026, review: "developer-reviewed", directionKnown: true, lengthMiles: 1,
    legs: [{ along: "Main Street", to: "Oak Street", lengthMiles: 0.8 }, { along: "Oak Street", to: "Elm Street", lengthMiles: 0.2 }], ...over },
  geometry: { type: "LineString", coordinates: [[-88.9, 30.4], [-88.89, 30.4], [-88.89, 30.405]] },
});

test("routeCardSvg: names, start and end, arrows, labels, honesty lines, no date", () => {
  const svg = routeCardSvg({ name: "Krewe of <Test>", town: "Biloxi", feature: feature(), siteName: "Parade Day" });
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /Krewe of &lt;Test&gt;/);
  assert.match(svg, />Start</);
  assert.match(svg, />End</);
  assert.equal((svg.match(/rotate\(/g) ?? []).length, 3);
  assert.match(svg, />Main Street</);
  assert.match(svg, />Oak Street</, "a leg of 20 percent is labeled");
  assert.doesNotMatch(svg, /Not official/i);
  assert.match(svg, /Dates, closures and parking: Parade Day/);
  assert.match(svg, /OpenStreetMap contributors/);
  assert.doesNotMatch(svg, /20\d\d-\d\d-\d\d|Confirmed|Expected/);
  assert.ok(!svg.includes(EM));
});

test("routeCardSvg: with an address, the footer names the page's address in words", () => {
  const svg = routeCardSvg({ name: "X", town: "Y", feature: feature(), siteName: "Parade Day", origin: "https://example.org/", id: "jcca" });
  assert.match(svg, />Dates, closures and parking: example\.org\/p\/jcca</);
  assert.doesNotMatch(svg, /https:/);
  const files = cardFiles({ events: [series({ id: "a", name: "A", place: "Biloxi", route: { status: "text", group: "g", note: "" } })], routeFeatures: { g: feature() }, siteName: "Parade Day", origin: "https://example.org", season: "2027" });
  assert.match(files["card/a.svg"], /parking: example\.org\/p\/a</);
});

test("the longest printed address has its own line clear of the map credit", () => {
  const svg = routeCardSvg({ name: "X", town: "Y", feature: feature({ review: "unreviewed" }),
    origin: "https://mardigrasmambo.app", id: "mlk-business-and-civic-organization" });
  const baseline = (text) => Number(new RegExp('<text [^>]*y="(\\d+)"[^>]*>' + text).exec(svg)[1]);
  assert.ok(Math.abs(baseline("Dates, closures and parking") - baseline("Map data")) >= 15);
});

test("routeCardSvg: loops say start and end; unknown direction draws no arrows; unreviewed said", () => {
  const loop = feature({ directionKnown: false, review: "unreviewed" });
  loop.geometry.coordinates.push([-88.9, 30.4]);
  const svg = routeCardSvg({ name: "X", town: "Y", feature: loop, siteName: "Parade Day" });
  assert.match(svg, />Start and end</);
  assert.doesNotMatch(svg, />End</);
  assert.doesNotMatch(svg, /rotate\(/);
  assert.match(svg, /Not yet checked by someone who knows the route\./);
  assert.deepEqual(cardLines(feature(), "map-seen"), ["Traced from the 2026 published map."]);
});

test("cardLines: a route written in words never claims a published map", () => {
  assert.deepEqual(cardLines(feature(), "text"), ["Traced from the route as written in 2026, not from a published map."]);
  for (const status of ["text", "image-reported", undefined]) {
    assert.doesNotMatch(cardLines(feature(), status)[0], /from the 2026 published map/, String(status));
  }
});

test("cardFiles: one card per series with a traced route", () => {
  const events = [
    series({ id: "a", name: "A", place: "Biloxi", route: { status: "text", group: "g", note: "" } }),
    series({ id: "b", name: "B", place: "Gulfport", route: { status: "text", group: "none", note: "" } }),
    series({ id: "c", name: "C", place: "Biloxi" }),
  ];
  assert.deepEqual(Object.keys(cardFiles({ events, routeFeatures: { g: feature() }, siteName: "Parade Day", season: "2027" })), ["card/a.svg"]);
});

test("cardFiles: the season's own route wins over the series'", () => {
  const own = series({ id: "a", place: "Biloxi", seasons: { 2027: { runs: [run()], route: { status: "map-seen", group: "g", note: "" } } } });
  assert.deepEqual(Object.keys(cardFiles({ events: [own], routeFeatures: { g: feature() }, siteName: "P", season: "2027" })), ["card/a.svg"]);
  assert.deepEqual(Object.keys(cardFiles({ events: [own], routeFeatures: { g: feature() }, siteName: "P", season: "2026" })), []);
});

test("cardFiles: each card says what its parade's route was traced from", () => {
  const events = [
    series({ id: "m", name: "M", place: "Biloxi", route: { status: "map-seen", group: "g", note: "" } }),
    series({ id: "t", name: "T", place: "Biloxi", route: { status: "text", group: "g", note: "" } }),
  ];
  const files = cardFiles({ events, routeFeatures: { g: feature() }, siteName: "Parade Day", season: "2027" });
  assert.match(files["card/m.svg"], /Traced from the 2026 published map\./);
  assert.match(files["card/t.svg"], /as written in 2026, not from a published map\./);
  assert.doesNotMatch(files["card/t.svg"], /2026 published map/);
});

test("planBuild: cards are written but never saved by the phone", () => {
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, `export const x = 1;\n`]));
  const { files } = planBuild({
    siteFiles: { "index.html": "<p>{{name}}</p>", "app.css": "", "app.mjs": "", "sw.js": "const P = /*PREFIX*/;", "manifest.webmanifest": "{}", "icon.svg": "<svg/>" },
    libFiles,
    model: flat(model({ events: [series({ id: "a", name: "A", place: "Biloxi", route: { status: "text", group: "g", note: "" } })] })),
    routeFeatures: { g: feature() },
    edition: edition({ name: "Parade Day", tagline: "t" }),
    builtIso: "2026-11-24T00:00:00Z",
  });
  assert.ok(files.has("card/a.svg"));
  assert.ok(!JSON.stringify(JSON.parse(files.get("build.json")).packs).includes("card/"));
});

test("links: the card page", () => {
  assert.equal(cardHash("jcca"), "#/p/jcca/card");
  assert.deepEqual(parseHash("#/p/jcca/card"), { view: "card", id: "jcca" });
  assert.deepEqual(parseHash("#/p/JC/card"), { view: "list" });
});

const row = { id: "jcca", name: "JCCA parade", city: "Pascagoula" };

test("cardView: the picture, and the code once the page has its address", () => {
  const before = cardView({ row, config: { name: "Parade Day", origin: null } });
  assert.match(before, /<img class="route-card" src="card\/jcca.svg"/);
  assert.match(before, /once this page has its public address/);
  assert.doesNotMatch(before, /textarea/);
  assert.equal(cardSnippet({ origin: null }, row), null);
  const config = { name: "Parade Day", origin: "https://example.org/" };
  assert.equal(cardSnippet(config, row),
    `<a href="https://example.org/p/jcca/"><img src="https://example.org/card/jcca.svg" alt="Route of JCCA parade, Pascagoula. Dates, closures and parking on Parade Day." width="600" height="400" style="max-width:100%;height:auto"></a>`);
  const after = cardView({ row, config });
  assert.match(after, /<textarea class="card-code" readonly/);
  assert.match(after, /&lt;a href=&quot;https:\/\/example.org\/p\/jcca\/&quot;&gt;/);
  assert.match(after, /data-action="copy-card"/);
  assert.equal(pageTitle({ view: "card" }, row, config), "Route card: JCCA parade | Parade Day");
});

test("parade page links to its card only when it has a route line", () => {
  const full = { ...row, tags: [], dateText: "d", timeText: "t", status: "confirmed", statusLabel: "Confirmed", statusMeaning: "", sourceLinks: [], checkedText: null, followedBy: [] };
  const line = { kind: "line", heading: "Route", lines: [], legs: [], lengthText: null, boxedIn: null, sun: null };
  assert.match(paradeView({ row: full, routeInfo: line, config: {} }), /href="#\/p\/jcca\/card"/);
  assert.doesNotMatch(paradeView({ row: full, routeInfo: { ...line, kind: "none" }, config: {} }), /\/card"/);
});
