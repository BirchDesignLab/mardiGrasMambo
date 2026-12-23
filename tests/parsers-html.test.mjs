// The HTML source parsers, each on a few lines written here to mimic the source's layout.
// Names are made up; no copy of a source's page is kept in the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMardiGrasNola } from "../lib/parsers/mardigras-nola.mjs";
import { parseNewOrleansCom } from "../lib/parsers/neworleans-com.mjs";
import { parseNolaCouncil, parseLeg, routeKey } from "../lib/parsers/nola-council.mjs";
import { parseMobileMask } from "../lib/parsers/mobile-mask.mjs";
import { parseWlox } from "../lib/parsers/wlox.mjs";
import { parseWxxv, parseWxxvLine } from "../lib/parsers/wxxv.mjs";
import { parseTime, makeDate, htmlText, titleCase, bareTime } from "../lib/parsers/common.mjs";
import { SOURCES, runParser } from "../lib/parsers/index.mjs";
import { fileURLToPath } from "node:url";
import { readModel } from "../lib/data-files.mjs";

const pick = (list, keys) => list.map((c) => keys.map((k) => c[k]));

test("parseTime reads the forms the sources use", () => {
  const cases = { "7:30pm": "19:30", "5:00 p.m.": "17:00", "6:00 p m": "18:00", "12 p.m.": "12:00", "12:00 noon": "12:00", noon: "12:00", "10 a.m.": "10:00", "12 a.m.": "00:00", "11 a.m.-3 p.m.": "11:00", "1:30 on the road": null, follows: null };
  for (const [text, want] of Object.entries(cases)) assert.equal(parseTime(text), want, text);
  assert.equal(bareTime(5, 30), "17:30");
  assert.equal(bareTime(10, 0), "10:00");
  assert.equal(bareTime(12, 0), "12:00");
});

test("makeDate checks the day is real and on the stated weekday", () => {
  assert.deepEqual(makeDate({ year: 2027, month: 2, day: 9, weekday: "Tuesday" }), { date: "2027-02-09", problem: null });
  assert.equal(makeDate({ year: 2027, month: 2, day: 30 }).date, null);
  assert.match(makeDate({ year: 2027, month: 2, day: 9, weekday: "Mon" }).problem, /says mon/);
  assert.equal(makeDate({ year: null, month: 2, day: 9 }).date, null);
});

test("htmlText and titleCase tidy entities, quotes and capitals", () => {
  assert.equal(htmlText("<b>Soci&eacute;t&eacute;</b>&nbsp;des &rsquo;Tests&rsquo; &amp; Co"), "Societe des 'Tests' & Co");
  assert.equal(titleCase("D'IBERVILLE & ST. MARTIN"), "D'Iberville & St. Martin");
});

test("mardigrasneworleans.com: date blocks, places, times and follows", () => {
  const html = `
    <!-- Wednesday Jan 6 2027 (was Tuesday Jan 6 2026) -->
    <div class="dates green"><span class="day">Wednesday</span><span class="numerical">Jan 6 <strong>2027</strong></span></div>
    <ul class="parades green clearfix">
      <li class="listing-location">French Quarter</li>
      <li><a href="/p/a"><span class="parade">Krewe of Example</span><span class="time">7:30pm</span><span class="route">view&nbsp;map &rsaquo;</span></a></li>
      <li><a href="/p/b"><span class="parade">Krewe of Sample</span><span class="time">follows</span></a></li>
      <li class="listing-location">Metairie</li>
      <li><a href="/p/c"><span class="parade">Krewe of Trial</span><span class="time">TBD</span></a></li>
    </ul>
    <div class="dates"><span class="day">Monday</span><span class="numerical">Jan 9 <strong>2027</strong></span></div>
    <ul class="parades"><li class="listing-location">Kenner</li><li><span class="parade">Krewe of Wrong Day</span><span class="time">6:00pm</span></li></ul>`;
  const c = parseMardiGrasNola(html);
  assert.deepEqual(pick(c, ["date", "time", "place", "name", "follows"]), [
    ["2027-01-06", "19:30", "French Quarter", "Krewe of Example", null],
    ["2027-01-06", null, "French Quarter", "Krewe of Sample", "Krewe of Example"],
    ["2027-01-06", null, "Metairie", "Krewe of Trial", null],
    [null, "18:00", "Kenner", "Krewe of Wrong Day", null],
  ]);
  assert.match(c[2].note, /TBD/);
  assert.match(c[3].note, /says mon but 2027-01-09 is a sat/);
  assert.ok(c.every((x) => x.source === "mardigras-nola" && x.region === "la-nola"));
});

test("neworleans.com: one date and name per line, non-parades left out", () => {
  const item = (d, n) => `<div class="item"><span class="list-date">\n ${d}\n </span><span class="hyphen">- </span><a class="title" href="/event/x/1/">${n}</a></div>`;
  const html = item("01/06/2027", "Krewe of Example") + item("01/29/2027", "Parade Viewing Balcony Tickets") + item("02/30/2027", "Krewe of Bad Date");
  const c = parseNewOrleansCom(html);
  assert.deepEqual(pick(c, ["date", "time", "name"]), [
    ["2027-01-06", null, "Krewe of Example"],
    [null, null, "Krewe of Bad Date"],
  ]);
});

const councilHtml = `
<table border="1"><tbody>
  <tr><th><strong>Date of Parade</strong></th><th>Carnival Organization</th><th>Start Time</th><th>Route</th></tr>
  <tr><td rowspan="2">February 6, 2026</td><td>Example</td><td>5:00 p.m.</td><td>Uptown A</td></tr>
  <tr><td>Sample</td><td>Immediately follows Example</td><td>Uptown B</td></tr>
  <tr><td>February 14, 2026</td><td>Trial</td><td>10:45 a.m.</td><td>Westbank</td></tr>
</tbody></table>
<p>The Parade routes are as follows:</p>
<p><strong>Uptown Route A:</strong></p>
<ul><li>900 block through 1500 block of Sample Avenue</li><li>100 block through 4300 block of Example Street (passing through Test Circle)</li></ul>
<p><strong>Westbank Route:</strong></p>
<ul><li>100 block through 600, and 1200 through 1400 blocks of Trial Street</li><li>400 block of Short Street</li><li>Along the levee to the end</li></ul>`;

test("council page: the table with rowspan dates, follows and routes", () => {
  const { candidates, routes } = parseNolaCouncil(councilHtml);
  assert.deepEqual(pick(candidates, ["date", "time", "route", "name", "follows"]), [
    ["2026-02-06", "17:00", "Uptown A", "Example", null],
    ["2026-02-06", null, "Uptown B", "Sample", "Example"],
    ["2026-02-14", "10:45", "Westbank", "Trial", null],
  ]);
  assert.equal(routes.length, 2);
  assert.equal(routes[0].route, "Uptown A");
  assert.equal(routes[0].parsed, true);
  assert.deepEqual(routes[0].legs.map((l) => [l.street, l.blocks, l.note]), [
    ["Sample Avenue", [[900, 1500]], null],
    ["Example Street", [[100, 4300]], "passing through Test Circle"],
  ]);
  assert.equal(routes[1].route, "Westbank");
  assert.equal(routes[1].parsed, false, "one line does not read");
  assert.deepEqual(routes[1].legs[0].blocks, [[100, 600], [1200, 1400]]);
  assert.deepEqual(routes[1].legs[1], { street: "Short Street", blocks: [[400, 400]], note: null, text: "400 block of Short Street" });
  assert.equal(routes[1].legs[2].street, null);
});

test("council route names line up with the table's", () => {
  assert.equal(routeKey("Uptown Route G:"), "Uptown G");
  assert.equal(routeKey("Mid-City Route"), "Mid-City");
  assert.equal(parseLeg("1200 block through 1400 blocks of Girod Street").street, "Girod Street");
});

test("WLOX: day headings, town in bold, rolling time from the sub-list, non-parades left out", () => {
  const html = `<html><head><title>LIST: Official 2026 Mardi Gras parade schedule</title></head><body>
    <h3 class="header">Saturday, January 3</h3>
    <ul class="list"><li><span><b>EXAMPLE TOWN: </b><a href="#">The Sample Parade</a></span>
      <ul class="list"><li><span>11 a.m.- Parade lineup at the mall</span></li><li><span>2 p.m.- Parade rolls along Main Street</span></li></ul></li></ul>
    <figure><figcaption>Krewe of Caption Parade 2026</figcaption></figure>
    <h3 class="header">Monday, January 5</h3>
    <ul class="list"><li><span><b>EXAMPLE TOWN: </b>Twelfth Night Celebration , 5-9 p.m., City Hall</span></li></ul>
    <h3 class="header">Saturday, February 7</h3>
    <ul class="list"><li><span><b>D'IBERVILLE &amp; ST. MARTIN:</b> Krewe of Example "Big Theme," starts at the school</span>
      <ul><li><span>Parade start- 1:30 p.m.</span></li></ul></li>
      <li><span><b>TESTVILLE: </b>Two Krewes Parade (follow same route), 1 p.m., downtown</span></li></ul>
    <h3 class="header">Friday, February 8</h3>
    <ul class="list"><li><span><b>TESTVILLE: </b>Krewe of Wrong Weekday Parade, 6 p.m.</span></li></ul>
  </body></html>`;
  const c = parseWlox(html);
  assert.deepEqual(pick(c, ["date", "time", "place", "name", "note"]), [
    ["2026-01-03", "14:00", "Example Town", "The Sample Parade", null],
    ["2026-02-07", "13:30", "D'Iberville & St. Martin", "Krewe of Example", null],
    ["2026-02-07", "13:00", "Testville", "Two Krewes Parade", "follow same route"],
    [null, "18:00", "Testville", "Krewe of Wrong Weekday Parade", "the source says fri but 2026-02-08 is a sun"],
  ]);
  assert.equal(parseWlox(html, { year: 2027 })[0].date, null, "2027's January 3 is a Sunday");
});

test("WLOX: an entry that names the festivities first gives the time the parade rolls, and a host's name is not the event", () => {
  const html = `<title>Official 2027 South Mississippi Mardi Gras Parade Schedule</title><h3>Sunday, February 21</h3>
    <ul><li><b>TESTVILLE: </b>Krewe of Example Pet Parade , festivities begin at 1 p.m., parade rolls at 2 p.m.</li>
    <li><b>TESTVILLE: </b>7th annual Example Hop hosted by Testville Carnival Association , begins at 5:45 p.m.</li></ul>`;
  assert.deepEqual(pick(parseWlox(html), ["date", "time", "name"]), [["2027-02-21", "14:00", "Krewe of Example Pet Parade"]]);
});

test("WXXV: day lines, names, places, and a time with no am or pm", () => {
  const html = `<title>Mardi Gras 2026 Schedule</title>
    <p>Fat Tuesday is on February 17. Email the newsroom to add a parade.</p>
    <p>January 3:</p><ul><li>The Sample Parade- 2 p.m. in Example Town</li></ul>
    <p>January 5:</p><ul><li>Twelfth Night Celebration from 5 p.m. until 9 p.m. at City Hall</li></ul>
    <p>January 10:</p><ul><li>Krewe Rally festivities begin at 10 a.m. in Test Beach. Parade rolls at 6 p.m.</li></ul>
    <p>February 14:</p><ul><li>Annual Krewe of Example Night Parade at 5:30 in Bay St. Louis</li><li>Krewe of Trial at 11 a.m. at Point Sample</li></ul>
    <p>Categories : Local News</p><p>February 15:</p><ul><li>Krewe of After The End at 1 p.m.</li></ul>`;
  const c = parseWxxv(html);
  assert.deepEqual(pick(c, ["date", "time", "place", "name"]), [
    ["2026-01-03", "14:00", "Example Town", "The Sample Parade"],
    ["2026-01-10", "18:00", "Test Beach", "Krewe Rally"],
    ["2026-02-14", "17:30", "Bay St. Louis", "Annual Krewe of Example Night Parade"],
    ["2026-02-14", "11:00", "Point Sample", "Krewe of Trial"],
  ]);
  assert.match(c[2].note, /no am or pm/);
  assert.equal(parseWxxvLine("Second Example Club Parade in Testville").time, null);
});

test("every source is listed with a kind, region and https address; unread ones say why", () => {
  const kinds = new Set(["organiser", "city", "transit", "tourism", "news"]);
  const ids = new Set();
  for (const s of SOURCES) {
    assert.ok(!ids.has(s.id), s.id);
    ids.add(s.id);
    assert.ok(kinds.has(s.kind), s.id);
    assert.match(s.url, /^https:\/\//);
    assert.match(s.region, /^[a-z]{2}-[a-z-]+$/);
    assert.ok(s.parse || s.why, s.id);
  }
  const council = SOURCES.find((s) => s.id === "nola-council");
  const r = runParser(council, councilHtml);
  assert.equal(r.candidates.length, 3);
  assert.equal(r.routes.length, 2);
  assert.deepEqual(runParser(SOURCES.find((s) => !s.parse), ""), { candidates: [], routes: [] });
});

test("every source names a publisher in data/publishers.json and a region the data has", () => {
  const model = readModel(fileURLToPath(new URL("..", import.meta.url)));
  for (const s of SOURCES) {
    assert.ok(Object.hasOwn(model.publishers, s.publisher), `${s.id}: publisher ${s.publisher}`);
    assert.ok(Object.hasOwn(model.regions, s.region), `${s.id}: region ${s.region}`);
  }
});

// ---------------------------------------------------------------- City of Mobile (StoryMap data)

import { parseMobileCity, storyLines } from "../lib/parsers/mobile-city.mjs";

const STORY = {
  root: "n-root",
  nodes: {
    "n-root": { type: "story", children: ["n-1", "n-2", "n-3", "n-4", "n-5", "n-6", "n-7", "n-8"] },
    "n-1": { type: "text", data: { text: "<h2>2027 Mardi Gras Parade Schedule</h2>" } },
    "n-2": { type: "text", data: { text: "Click on a parade time to view the route map. All parades run on Route A unless otherwise specified." } },
    "n-3": { type: "text", data: { text: "<p>Saturday, February 6</p>" } },
    "n-4": { type: "text", data: { text: "<p>12:00 noon - Floral Parade (Route I)</p>" } },
    "n-5": { type: "text", data: { text: "<p>2:00 pm - Joy of Life</p>" } },
    "n-6": { type: "text", data: { text: "<p>Monday, February 8 - LUNDI GRAS</p>" } },
    "n-7": { type: "text", data: { text: "<p>11:30 am - King Felix III &amp; Floral Parade (Route I)</p>" } },
    "n-8": { type: "text", data: { text: "Route A" } },
  },
};

test("City of Mobile: the StoryMap's schedule, in story order, with the default route and each override", () => {
  assert.equal(storyLines(STORY)[0], "2027 Mardi Gras Parade Schedule");
  const out = parseMobileCity(JSON.stringify(STORY), { read: "2026-12-09" });
  assert.deepEqual(
    out.map((c) => [c.source, c.date, c.time, c.name, c.route, c.place]),
    [
      ["mobile-city", "2027-02-06", "12:00", "Floral Parade", "I", "Mobile"],
      ["mobile-city", "2027-02-06", "14:00", "Joy of Life", "A", "Mobile"],
      ["mobile-city", "2027-02-08", "11:30", "King Felix III & Floral Parade", "I", "Mobile"],
    ],
  );
  assert.equal(out[2].note, "LUNDI GRAS");
});

test("Mobile Mask: day headings, one line per start, two names on a line, the city left to its own schedule", () => {
  const html = `<title>Schedule</title><h2>2027 Mobile Area Mardi Gras Parades</h2>
    <h3>Saturday, Jan. 16</h3><p><strong>6:30 p.m. &#8211;</strong> Krewe of Example (Spanish Fort)</p>
    <h3>Saturday, Feb. 6</h3><p><strong>Noon</strong> <strong>&#8211;</strong> Krewe of One, Two Carnival Association (Prichard)</p>
    <p>Noon &#8211; Floral Parade, Knights of Example (Mobile, Route A)</p>
    <h3>Friday, Feb. 7</h3><p>3 p.m. &#8211; Order of Wrong Weekday (Pirates Cove, Elberta)</p>`;
  assert.deepEqual(pick(parseMobileMask(html), ["date", "time", "place", "name"]), [
    ["2027-01-16", "18:30", "Spanish Fort", "Krewe of Example"],
    ["2027-02-06", "12:00", "Prichard", "Krewe of One"],
    ["2027-02-06", "12:00", "Prichard", "Two Carnival Association"],
    [null, "15:00", "Elberta", "Order of Wrong Weekday"],
  ]);
});
