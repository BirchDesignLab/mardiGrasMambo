import { test } from "node:test";
import assert from "node:assert/strict";
import { findPages, findProposals, readIndexPages, sameHostLinks, newPagesLines } from "../lib/find-pages.mjs";
import { SOURCES as REAL_SOURCES } from "../lib/parsers/index.mjs";

const BASE = "https://www.news.example/topic/carnival/";
const page = (links) => `<html><body><nav><a href="/">Home</a></nav><main>${links.map(([href, text]) => `<a class="story" href="${href}">${text}</a>`).join("\n")}</main></body></html>`;
const opts = (over = {}) => ({ base: BASE, year: "2027", words: ["mardi gras", "parade"], ...over });

test("findPages: same-host links whose address or text holds the year and a word, absolute, in page order", () => {
  const html = page([
    ["/2026/12/20/official-2027-mardi-gras-parade-schedule/", "Schedule"],
    ["https://www.news.example/2026/12/21/weather-this-weekend/", "Weather for the 2027 Mardi Gras weekend"],
    ["/2026/12/22/2027-budget/", "Budget for 2027"],
    ["/2026/12/23/parade-season-opens/", "Parade season opens"],
  ]);
  assert.deepEqual(findPages(html, opts()), [
    "https://www.news.example/2026/12/20/official-2027-mardi-gras-parade-schedule/",
    "https://www.news.example/2026/12/21/weather-this-weekend/",
  ]);
});

test("findPages: hyphens, underscores and %20 in the address count as spaces; case does not matter", () => {
  const html = page([
    ["/a/Mardi_Gras_2027/", "One"],
    ["/b/mardi%20gras%202027/", "Two"],
    ["/c/MARDI-GRAS-2027", "Three"],
    ["/d/mardigras2027", "Four"],
  ]);
  assert.deepEqual(findPages(html, opts()), ["https://www.news.example/a/Mardi_Gras_2027/", "https://www.news.example/b/mardi%20gras%202027/", "https://www.news.example/c/MARDI-GRAS-2027"]);
});

test("findPages: the year must stand as its own digits", () => {
  const html = page([["/story/120275-parade/", "Story"], ["/story/2027-parade/", "Story"]]);
  assert.deepEqual(findPages(html, opts()), ["https://www.news.example/story/2027-parade/"]);
});

test("findPages: relative links resolve against the base; other hosts drop; a www. difference is the same host", () => {
  const html = page([
    ["parade-2027/", "Relative"],
    ["https://news.example/mardi-gras-2027/", "No www"],
    ["https://other.example/mardi-gras-2027/", "Elsewhere"],
    ["//cdn.news.example/parade-2027.jpg", "A subdomain"],
  ]);
  assert.deepEqual(findPages(html, opts()), ["https://www.news.example/topic/carnival/parade-2027/", "https://news.example/mardi-gras-2027/"]);
});

test("findPages: deduped with the fragment stripped, current pages left out, at most 5", () => {
  const html = page([
    ["/p/parade-2027-a/#top", "A"],
    ["/p/parade-2027-a/", "A again"],
    ["/p/parade-2027-b/", "B"],
    ["/p/parade-2027-c/", "C"],
    ["/p/parade-2027-d/", "D"],
    ["/p/parade-2027-e/", "E"],
    ["/p/parade-2027-f/", "F"],
    ["/p/parade-2027-g/", "G"],
  ]);
  const found = findPages(html, opts({ current: ["https://www.news.example/p/parade-2027-b/#x"] }));
  assert.deepEqual(found, ["a", "c", "d", "e", "f"].map((x) => `https://www.news.example/p/parade-2027-${x}/`));
});

test("findPages: a current page is left out whatever its scheme, www. or trailing slash", () => {
  const html = page([["/p/parade-2027-a/", "A"], ["/p/parade-2027-b", "B"]]);
  const current = ["http://news.example/p/parade-2027-a", "https://news.example/p/parade-2027-b/"];
  assert.deepEqual(findPages(html, opts({ current })), []);
});

test("findPages: pdf keeps only links whose path ends .pdf", () => {
  const html = page([["/files/Parade_Schedule_2027.pdf?v=3", "Schedule"], ["/events/parade-2027/", "Events"], ["/files/Parade_2027.PDF", "Upper"]]);
  assert.deepEqual(findPages(html, opts({ pdf: true })), ["https://www.news.example/files/Parade_Schedule_2027.pdf?v=3", "https://www.news.example/files/Parade_2027.PDF"]);
});

test("findPages: mailto, javascript and # links are ignored; a page with nothing gives []", () => {
  const html = page([["mailto:newsdesk?subject=parade 2027","Mardi Gras 2027 tips"], ["javascript:void(0)", "Mardi Gras 2027"], ["#parade-2027", "Mardi Gras 2027"]]);
  assert.deepEqual(findPages(html, opts()), []);
  assert.deepEqual(findPages("", opts()), []);
  assert.deepEqual(findPages("<p>No links at all, parade 2027.</p>", opts()), []);
});

test("findPages: link text is read through tags and entities; single-quoted and unquoted hrefs work", () => {
  const html = `<a href='/x/1'><span>Mardi&nbsp;Gras</span> <b>2027</b></a><a href=/x/2>Parade &amp; 2027</a><a data-x="1" href="/x/3?a=1&amp;b=2">parade 2027</a>`;
  assert.deepEqual(findPages(html, opts()), ["https://www.news.example/x/1", "https://www.news.example/x/2", "https://www.news.example/x/3?a=1&b=2"]);
});

test("sameHostLinks: every same-host link once, absolute, in page order", () => {
  const html = page([["/a", "A"], ["https://other.example/b", "B"], ["/a#c", "A again"], ["mailto:newsdesk", "Mail"]]);
  assert.deepEqual(sameHostLinks(html, BASE).map((l) => l.url), ["https://www.news.example/", "https://www.news.example/a"]);
  assert.equal(sameHostLinks(html, BASE)[1].text, "A");
});

const SOURCES = [
  { id: "news", url: "https://www.news.example/2025/12/26/official-2026-parade-schedule/", finder: { index: "https://www.news.example/topic/carnival/", words: ["mardi gras", "parade"] } },
  { id: "council", url: "https://city.example/news/parade-order-2026/", finder: { index: "https://city.example/news/", words: ["parade", "carnival"] } },
  { id: "plain", url: "https://plain.example/list" },
];

test("findProposals: each source with a finder gets its proposals, its own page left out; an Error is a failure", () => {
  const pages = {
    news: page([["/2025/12/26/official-2026-parade-schedule/", "Old"], ["/2026/12/22/official-2027-parade-schedule/", "New"]]),
    council: new Error("HTTP 503"),
  };
  assert.deepEqual(findProposals(SOURCES, pages, { year: "2027" }), [
    { id: "news", index: "https://www.news.example/topic/carnival/", proposals: ["https://www.news.example/2026/12/22/official-2027-parade-schedule/"] },
    { id: "council", index: "https://city.example/news/", failed: "HTTP 503" },
  ]);
});

test("findProposals: a source whose page was not fetched is left out", () => {
  assert.deepEqual(findProposals(SOURCES, {}, { year: "2027" }), []);
});

test("readIndexPages: a finder's `also` pages are read after its index and joined to it; any failure fails the finder", async () => {
  const listing = { id: "listing", url: "https://city.example/news/old/", finder: { index: "https://city.example/news/", also: ["https://city.example/news/?page=2"], words: ["parade"] } };
  const asked = [];
  const pages = await readIndexPages([listing], async (url) => (asked.push(url), url.endsWith("page=2") ? "<a href='/news/parade-2027/'>Parade 2027</a>" : "<a href='/news/budget/'>Budget</a>"));
  assert.deepEqual(asked, ["https://city.example/news/", "https://city.example/news/?page=2"]);
  assert.deepEqual(findProposals([listing], pages, { year: "2027" })[0].proposals, ["https://city.example/news/parade-2027/"]);
  const broken = await readIndexPages([listing], async (url) => {
    if (url.endsWith("page=2")) throw new Error("HTTP 500");
    return "";
  });
  assert.equal(broken.listing.message, "HTTP 500");
});

test("readIndexPages: fetches each finder's index with the given fetcher; a failure is an Error with a short why", async () => {
  const asked = [];
  const fetcher = async (url, format) => {
    asked.push([url, format]);
    if (url.includes("city")) throw Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } });
    return "<a href='/x'>x</a>";
  };
  const pages = await readIndexPages(SOURCES, fetcher);
  assert.deepEqual(asked, [["https://www.news.example/topic/carnival/", "html"], ["https://city.example/news/", "html"]]);
  assert.equal(pages.news, "<a href='/x'>x</a>");
  assert.ok(pages.council instanceof Error);
  assert.equal(pages.council.message, "network error (ENOTFOUND)");
  assert.equal("plain" in pages, false);
  const slow = await readIndexPages([SOURCES[0]], async () => {
    throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
  });
  assert.equal(slow.news.message, "timed out");
});

test("newPagesLines: a heading and one line per proposal; nothing when there are none", () => {
  const lines = newPagesLines([{ id: "news", url: "https://www.news.example/a" }]);
  assert.deepEqual(lines, ["## New pages found", "", "- New page found for news: https://www.news.example/a. To use it, set `url` for `news` in `lib/parsers/index.mjs`, in a pull request.", ""]);
  assert.deepEqual(newPagesLines([]), []);
  assert.deepEqual(newPagesLines(undefined), []);
});

test("nola-council finder: an item titled for the season's Mardi Gras, slug cut short, is proposed", () => {
  const council = REAL_SOURCES.find((s) => s.id === "nola-council");
  const html = `<ul><li><a href="/news/january-2027/council-posts-details-about-the-2027-mardi-g/">Council Posts Details About the 2027 Mardi Gras Season</a></li><li><a href="/news/january-2027/budget-hearing-set/">Budget Hearing Set for 2027</a></li></ul>`;
  assert.deepEqual(findProposals([council], { "nola-council": html }, { year: "2027" }), [
    { id: "nola-council", index: council.finder.index, proposals: ["https://council.nola.gov/news/january-2027/council-posts-details-about-the-2027-mardi-g/"] },
  ]);
});
