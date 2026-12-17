// Louisiana tourism parsers, each on a few lines written here to mimic the page's layout.
// Names are made up; no copy of a source's page is kept in the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVisitBatonRouge } from "../lib/parsers/visit-baton-rouge.mjs";
import { parseCajunCoast } from "../lib/parsers/cajun-coast.mjs";
import { parseLafourcheTourism } from "../lib/parsers/lafourche-tourism.mjs";
import { readSources } from "../lib/read-sources.mjs";
import { healthOf } from "../lib/source-health.mjs";
import { agree } from "../lib/agree.mjs";
import { flat } from "../lib/data-files.mjs";
import { writtenRuns } from "../lib/occurrences.mjs";
import { model, region, series } from "./fixtures/build.mjs";
import { parseMonroeCvb } from "../lib/parsers/monroe-cvb.mjs";
import { SOURCES, runParser } from "../lib/parsers/index.mjs";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const pick = (list, keys) => list.map((c) => keys.map((k) => c[k]));

const related = '<section><h2>Related</h2><h3>Example Floats</h3><small>Jan 30, 2027</small><p>4 pm</p></section>';
const paradePage = (name, text = "") => `<section><h1 class="main__heading">${name}</h1>
  <small class="grid__row__heading-sub highlight">Feb 06, 2027</small>
  <nav>Parades</nav>${text}</section>${related}`;

test("lafourche tourism: the heading date wins over stale prose and related parades", () => {
  const html = paradePage("Krewe of Stars &amp; Stripes", `<p class="main__intro main__intro--fluid">Carnival 2027 | Testburg - 2:30PM</p>
    <p>Join us in 2026 at 2:30 pm.</p>`);
  const got = parseLafourcheTourism(html, { read: "2026-12-17" });
  assert.deepEqual(pick(got, ["name", "date", "time", "place", "read"]), [
    ["Krewe of Stars & Stripes", "2027-02-06", "14:30", "Testburg", "2026-12-17"],
  ]);
  assert.equal(got[0].region, "la-bayou");
  assert.equal(got[0].source, "lafourche-tourism");
});

test("lafourche tourism: only this parade can supply a date or time", () => {
  assert.deepEqual(parseLafourcheTourism("<h1>Sample Parade</h1><p>Feb 3, 2027</p>" + related), []);
  const [bare] = parseLafourcheTourism(paradePage("Sample Parade"));
  assert.equal(bare.time, null);
  assert.equal(bare.place, null);
  const [detail] = parseLafourcheTourism(paradePage("Sample Parade",
    '<p>Rolls at 10&nbsp;a.m.</p><aside><span class="bl-label__val">Sampletown, LA</span></aside>'));
  assert.equal(detail.time, "10:00");
  assert.equal(detail.place, "Sampletown");
});

test("lafourche tourism: read distinct parade pages together and cite each page in agreement", async () => {
  const s = SOURCES.find((x) => x.id === "lafourche-tourism");
  const page = (slug) => ({ url: s.url + slug, publisher: s.publisher, kind: s.kind });
  const sources = {
    stars: page("stars"), duplicate: page("stars"), unavailable: page("unavailable"), stripes: page("stripes"),
    listing: page(""), other: { ...page("other"), publisher: "other" }, outside: { ...page(""), url: "https://example.org/" },
  };
  const events = ["stars", "stripes"].map((id) => series({ id, name: "Krewe of " + id, region: s.region,
    slot: { type: "offset", days: -3 }, seasons: {} }));
  const input = model({ sources, events, regions: [region({ id: s.region })] });
  const seen = [];
  const fetcher = async (url) => {
    seen.push(url);
    if (url === sources.unavailable.url) throw new Error("unavailable");
    return paradePage("Krewe of " + url.split("/").pop());
  };
  const today = "2026-12-17";
  const opts = { sources: [s], data: flat(input), today, fetcher };
  const results = await readSources(opts);
  assert.deepEqual(seen, [sources.stars.url, sources.unavailable.url, sources.stripes.url]);
  assert.equal(results[0].matched, 2);
  assert.ok(healthOf(results, { year: 2027 })[0].flags.includes("failed"));
  const out = agree({ model: input, results, read: today, at: today + "T12:00:00Z", by: "agree-test" });
  for (const event of out.model.regions[s.region].events) {
    const [run] = writtenRuns(event, "2027");
    assert.deepEqual(run.sources, [event.id]);
    assert.equal(run.evidence, "reported");
  }
  seen.length = 0;
  await readSources({ ...opts, url: sources.stars.url });
  assert.deepEqual(seen, [sources.stars.url]);
});

test("visit baton rouge: one line per parade, name and full date, nothing else", () => {
  const html = `<p>Mark your calendars for these 2027 parade dates:<strong><br /></strong></p>
    <ul><li><strong>Krewe of Examples - Sunday, January 24, 2027</strong></li>
    <li><strong>Sample Mardi Gras Parade -Friday, February 5, 2027</strong></li>
    <li><strong>Krewe of Oneday - Saturday, February 6, 2027</strong></li>
    <li><a href="/things-to-do/">Things to do</a></li></ul>
    <ul><li>Krewe of Examples - Sunday, January 24, 2027</li></ul>`;
  const got = parseVisitBatonRouge(html, { read: "2026-12-16" });
  assert.deepEqual(pick(got, ["name", "date", "time", "place"]), [
    ["Krewe of Examples", "2027-01-24", null, null],
    ["Sample Mardi Gras Parade", "2027-02-05", null, null],
    ["Krewe of Oneday", "2027-02-06", null, null],
  ]);
  assert.equal(got[0].source, "visit-baton-rouge");
  assert.equal(got[0].region, "la-capital");
  assert.equal(got[0].read, "2026-12-16");
});

test("visit baton rouge: a weekday that does not fit the date gives no date, and says why", () => {
  const [c] = parseVisitBatonRouge("<ul><li>Krewe of Examples - Monday, February 5, 2027</li></ul>");
  assert.equal(c.date, null);
  assert.match(c.note, /says mon/);
  assert.equal(c.asWritten, "Krewe of Examples - Monday, February 5, 2027");
});

test("cajun coast: date, name, town and time; a parade that follows another says so", () => {
  const html = `<p><strong>PARADES &#8211; Print the 2027 schedule</strong></p>
    <p><strong>February 5, 2027</strong> &#8211; Krewe of Alpha. Exampleville. First krewe of the season. Begins on 1st Street and ends at the hall; 7 pm</p>
    <p><strong>February 6, 2027</strong> &#8211; Sample Mardi Gras Parade. Testburg. Begins on Main St.; 1 pm</p>
    <p><strong>February 6, 2027</strong> &#8211; Krewe of Beta Parade, Sampletown. The procession lines up on Oak St.; 2 pm</p>
    <p><strong>February 7, 2027</strong> &#8211; Krewe of Gamma, Exampleville's first children's krewe, will follow Krewe of Delta Parade; 2:30 pm</p>
    <p><strong>February 7, 2027</strong> &#8211; Krewe of Epsilon will follow Krewe of Gamma Parade; 2:45 pm</p>
    <p><strong>February 8, 2027</strong> &#8211; Krewe of Zeta Parade begins at the school and goes down Main St.; 7 pm</p>`;
  const got = parseCajunCoast(html);
  assert.deepEqual(pick(got, ["name", "date", "time", "place", "follows"]), [
    ["Krewe of Alpha", "2027-02-05", "19:00", "Exampleville", null],
    ["Sample Mardi Gras Parade", "2027-02-06", "13:00", "Testburg", null],
    ["Krewe of Beta Parade", "2027-02-06", "14:00", "Sampletown", null],
    ["Krewe of Gamma", "2027-02-07", "14:30", null, "Krewe of Delta Parade"],
    ["Krewe of Epsilon", "2027-02-07", "14:45", null, "Krewe of Gamma Parade"],
    ["Krewe of Zeta Parade", "2027-02-08", "19:00", null, null],
  ]);
  assert.equal(got[0].source, "cajun-coast");
  assert.equal(got[0].region, "la-acadiana");
});

test("cajun coast: a paragraph with no bold date, or an impossible one, is not a parade", () => {
  const got = parseCajunCoast(`<p><strong>Mardi Gras Brochure 2027</strong> with all the routes</p>
    <p><strong>February 30, 2027</strong> &#8211; Krewe of Nowhere. Testburg; 1 pm</p>`);
  assert.equal(got.length, 1);
  assert.equal(got[0].date, null);
  assert.match(got[0].note, /not a real day/);
});

test("monroe cvb: only dated carnival parades, once per name and date", () => {
  const date = `<div class="card__date"><div class="cal-date">
    <span class="cal-date__month" aria-hidden="true">Feb</span><span class="cal-date__day">6</span>
    <span class="cal-date__year">2027</span></div></div>`;
  const card = (name, when = date, details = "") => `<article id="sample" class="card card--listing card--info">
    ${when}<h1 class="card__heading"><a data-dms-partner-name="${name}">${name}</a></h1>
    ${details}<span class="card__address">Parade Grounds<br>Testburg, LA</span></article>`;
  const parade = card("Krewe of Stars &amp; Stripes Parade", date, '<span class="card__region">Sampletown</span>');
  const html = parade + card("Krewe of Stars Ball") + card("Spring Parade") + card("Mardi Gras Run")
    + card("Carnival Parade", "") + card("Mardi Gras Parade", date.replace(">6<", ">30<"))
    + card("Example Carnival Parade", date, '<span class="card__time">3 pm</span>') + parade;
  const got = parseMonroeCvb(html, { read: "2026-12-17" });
  assert.deepEqual(pick(got, ["name", "date", "time", "place", "asWritten"]), [
    ["Krewe of Stars & Stripes Parade", "2027-02-06", null, "Sampletown", "Feb 6 2027"],
    ["Example Carnival Parade", "2027-02-06", "15:00", "Testburg", "Feb 6 2027"],
  ]);
  assert.equal(got[0].source, "monroe-cvb");
  assert.equal(got[0].region, "la-north");
  assert.equal(got[0].read, "2026-12-17");
});

test("the sources are listed with publishers the data knows, and run through runParser", () => {
  const model = JSON.parse(readFileSync(fileURLToPath(new URL("../data/publishers.json", import.meta.url)), "utf8"));
  const publishers = model.publishers ?? model;
  for (const id of ["visit-baton-rouge", "cajun-coast", "lafourche-tourism", "monroe-cvb"]) {
    const s = SOURCES.find((x) => x.id === id);
    assert.ok(s, id);
    assert.equal(s.publisher, id === "monroe-cvb" ? "monroe-west-monroe-cvb" : id);
    assert.ok(publishers[s.publisher], `publisher ${s.publisher}`);
    assert.equal(s.kind, "tourism");
    assert.equal(runParser(s, "<p>nothing</p>").candidates.length, 0);
  }
});
