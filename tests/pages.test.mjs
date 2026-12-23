import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BROWSER_LIBS, contentSecurityPolicy, planBuild } from "../lib/build-site.mjs";
import { flat } from "../lib/data-files.mjs";
import { seasonRows } from "../lib/season.mjs";
import { isRolling } from "../lib/occurrences.mjs";
import { isPageShell, pageFiles, staticLinks, zoneOffset } from "../lib/pages.mjs";
import { pageTitle } from "../lib/views.mjs";
import { edition, model, region, run, series } from "./fixtures/build.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NAME = 'Krewe <A> & "B"';
const ESCAPED_NAME = "Krewe &lt;A&gt; &amp; &quot;B&quot;";
const ORIGIN = "https://example.test";
const CHECKED = "2026-11-23";
const base = { sources: ["org"], checked: CHECKED };

const events = () => [
  series({ id: "conf", name: NAME, place: "Biloxi", region: "ms-coast", organiser: "krewe-one", seasons: { 2027: { runs: [run({ date: "2027-01-23", time: "14:00", ...base })] } } }),
  series({ id: "confnotime", name: "Confirmed no time", place: "Biloxi", region: "ms-coast", usualTime: null, seasons: { 2027: { runs: [run({ date: "2027-01-30", time: null, ...base })] } } }),
  series({ id: "rep", name: "Reported", place: "Gulfport", region: "ms-coast", usualTime: "13:00", seasons: { 2027: { runs: [run({ date: "2027-02-02", time: null, evidence: "reported", sources: ["news"], checked: CHECKED })] } } }),
  series({ id: "exp", name: "Expected", place: "Gulfport", region: "ms-coast", seasons: {} }),
  series({ id: "canc", name: "Cancelled one", place: "Pascagoula", region: "ms-coast", seasons: { 2027: { runs: [run({ date: "2027-02-04", time: null, state: "cancelled", ...base })] } } }),
  series({ id: "moved", name: "Moved one", place: "Pascagoula", region: "ms-coast", seasons: { 2027: { runs: [run({ date: "2027-02-06", time: "10:00", state: "moved", movedFrom: "2027-02-05", ...base })] } } }),
  series({ id: "post", name: "Postponed one", place: "Waveland", region: "ms-coast", seasons: { 2027: { runs: [run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-05", ...base })] } } }),
  series({ id: "nh", name: "Not held", place: "Waveland", region: "ms-coast", seasons: { 2027: { runs: [run({ date: null, time: null, state: "not-held", note: "Skipping this year.", ...base })] } } }),
  series({ id: "ret", name: "Retired one", place: "Lizana", region: "ms-coast", seasons: {}, retired: { since: "2027", note: "Ended.", sources: ["org"], checked: CHECKED } }),
  series({ id: "two", name: "Two runs", place: "Biloxi", region: "ms-coast", follows: "conf", seasons: { 2027: { runs: [run({ date: "2027-01-23", time: "18:00", ...base }), run({ date: "2027-02-08", time: "18:00", ...base })] } } }),
  series({ id: "talk", name: "A talk", kind: "talk", place: "Biloxi", region: "ms-coast", seasons: { 2027: { runs: [run({ date: "2027-02-01", ...base })] } } }),
];

function build({ flags = { events: false }, previewFiles = { "og/site.png": new Uint8Array([1]) }, list = events(), origin } = {}) {
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, `export const x = "${n}";\n`]));
  const ed = edition({ kinds: ["parade", "talk"], name: "Parade Day", ...(origin === undefined ? {} : { origin }) });
  const m = model({ events: list, regions: [region({ id: "ms-coast", slug: "coast", name: "Gulf Coast", title: "Every parade on the Coast" })], edition: ed });
  const inputs = {
    siteFiles: {
      "index.html": read("site/index.html"), "app.css": "body{}", "app.mjs": "export {};", "theme.js": "", "icon.svg": "<svg/>",
      "sw.js": "const V = /*VERSION*/; const P = /*PREFIX*/;", "manifest.webmanifest": "{}",
    },
    libFiles, model: flat(m), routeFeatures: {}, edition: m.edition, builtIso: "2026-12-14T12:00:00.000Z", flags, previewFiles,
  };
  return { ...planBuild(inputs), edition: m.edition };
}

const meta = (html, key) => new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`).exec(html)?.[1];
const main = (html) => /<main id="app"[^>]*>([\s\S]*)<\/main>/.exec(html)[1];
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test("one page per series and per region; a flagged kind only with its flag on", () => {
  const off = build().files;
  for (const id of ["conf", "confnotime", "rep", "exp", "canc", "moved", "post", "nh", "ret", "two"]) assert.ok(off.has(`p/${id}/index.html`), id);
  assert.ok(!off.has("p/talk/index.html"));
  assert.ok(off.has("mississippi/coast/index.html"));
  assert.ok(off.has("mississippi/index.html"), "the state's page");
  assert.match(off.get("mississippi/index.html"), /<a class="region-pick" href="\/mississippi\/coast\/"><strong>Gulf Coast<\/strong> <span class="sub">\d+ parades<\/span><\/a>/);
  assert.ok(build({ flags: { events: true } }).files.has("p/talk/index.html"));
});

test("the head of a confirmed parade: title, description, canonical, Open Graph and X, all escaped", () => {
  const html = build().files.get("p/conf/index.html");
  assert.match(html, new RegExp(`<title>${ESCAPED_NAME} \\| Parade Day</title>`));
  const description = `${ESCAPED_NAME}, Biloxi. Confirmed: Sat, Jan 23, 2027, 2:00 pm. Source: Org, checked Mon, Nov 23, 2026.`;
  assert.equal(meta(html, "description"), description);
  assert.equal((html.match(/<meta name="description"/g) ?? []).length, 1);
  assert.match(html, /<link rel="canonical" href="https:\/\/example\.test\/p\/conf\/">/);
  assert.equal(meta(html, "og:type"), "website");
  assert.equal(meta(html, "og:site_name"), "Parade Day");
  assert.equal(meta(html, "og:title"), `${ESCAPED_NAME}, Biloxi`);
  assert.equal(meta(html, "og:description"), description);
  assert.equal(meta(html, "og:url"), `${ORIGIN}/p/conf/`);
  assert.equal(meta(html, "og:image"), `${ORIGIN}/og/site.png`);
  assert.equal(meta(html, "og:image:width"), "1200");
  assert.equal(meta(html, "og:image:height"), "630");
  assert.match(meta(html, "og:image:alt"), /^Krewe &lt;A&gt;/);
  assert.equal(meta(html, "twitter:card"), "summary_large_image");
  assert.ok(!html.includes("<A>") && !html.includes("{{"));
});

test("the picture is the parade's, else the region's, else the site's", () => {
  const png = new Uint8Array([1]);
  const files = build({ previewFiles: { "og/p/conf.png": png, "og/r/ms-coast.png": png, "og/site.png": png } }).files;
  assert.equal(meta(files.get("p/conf/index.html"), "og:image"), `${ORIGIN}/og/p/conf.png`);
  assert.equal(meta(files.get("p/rep/index.html"), "og:image"), `${ORIGIN}/og/r/ms-coast.png`);
  assert.equal(meta(files.get("mississippi/coast/index.html"), "og:image"), `${ORIGIN}/og/r/ms-coast.png`);
  assert.equal(meta(build().files.get("p/rep/index.html"), "og:image"), `${ORIGIN}/og/site.png`);
});

test("a missing preview leaves out the image tags and event image, even on a partial build", () => {
  const files = build({ previewFiles: { "og/p/rep.png": new Uint8Array([1]) } }).files;
  for (const path of ["index.html", "mississippi/coast/index.html", "p/conf/index.html"]) {
    assert.doesNotMatch(files.get(path), /og:image|summary_large_image/, path);
    assert.ok(meta(files.get(path), "og:url"));
  }
  assert.ok(!("image" in jsonLd(files.get("p/conf/index.html"))[0]));
  assert.equal(meta(files.get("p/rep/index.html"), "og:image"), ORIGIN + "/og/p/rep.png");
});

test("every case's description carries its label, source and checked date, and says the state", () => {
  const files = build().files;
  const d = (id) => meta(files.get(`p/${id}/index.html`), "description");
  const tail = "Source: Org, checked Mon, Nov 23, 2026.";
  assert.equal(d("confnotime"), `Confirmed no time, Biloxi. Confirmed: Sat, Jan 30, 2027, Time not published. ${tail}`);
  assert.equal(d("rep"), "Reported, Gulfport. Expected: Tue, Feb 2, 2027, Time not published (historically 1:00 pm). Source: News, checked Mon, Nov 23, 2026.");
  assert.match(d("exp"), /^Expected, Gulfport\. Expected: Sat, Feb 6, 2027, 12:00 pm \(usual time\)\. No source has published this date yet\.$/);
  assert.equal(d("canc"), `Cancelled one, Pascagoula. Canceled for 2027. ${tail}`);
  assert.equal(d("moved"), `Moved one, Pascagoula. Confirmed: Sat, Feb 6, 2027, 10:00 am. Moved from Fri, Feb 5. ${tail}`);
  assert.equal(d("post"), `Postponed one, Waveland. Postponed from Fri, Feb 5. No new date published yet. ${tail}`);
  assert.equal(d("nh"), `Not held, Waveland. Not rolling in 2027. ${tail}`);
  assert.equal(d("ret"), `Retired one, Lizana. No longer rolls (since 2027). ${tail}`);
  assert.ok(!/Confirmed|scheduled/i.test(d("canc")));
  for (const id of ["conf", "canc", "moved", "post", "nh", "ret", "rep", "exp"]) assert.equal(meta(files.get(`p/${id}/index.html`), "og:description"), d(id), id);
});

test("event data only for confirmed runs and for cancelled, moved and postponed ones", () => {
  const files = build().files;
  const ld = (id) => jsonLd(files.get(`p/${id}/index.html`));
  for (const id of ["rep", "exp", "nh", "ret"]) assert.deepEqual(ld(id), [], id);
  const [conf] = ld("conf");
  assert.equal(conf["@type"], "Event");
  assert.equal(conf.name, NAME);
  assert.equal(conf.startDate, "2027-01-23T14:00:00-06:00");
  assert.equal(conf.eventStatus, "https://schema.org/EventScheduled");
  assert.equal(conf.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
  assert.deepEqual(conf.location, { "@type": "Place", name: "Biloxi", address: { "@type": "PostalAddress", addressLocality: "Biloxi", addressRegion: "MS", addressCountry: "US" } });
  assert.deepEqual(conf.organizer, { "@type": "Organization", name: "Krewe One" });
  assert.equal(conf.url, `${ORIGIN}/p/conf/`);
  assert.equal(conf.image, `${ORIGIN}/og/site.png`);
  assert.equal(conf.description, "Krewe <A> & \"B\", Biloxi. Confirmed: Sat, Jan 23, 2027, 2:00 pm. Source: Org, checked Mon, Nov 23, 2026.");
  assert.equal(ld("confnotime")[0].startDate, "2027-01-30");
  assert.ok(!("organizer" in ld("confnotime")[0]));
  assert.equal(ld("two").length, 2);
  const [canc] = ld("canc");
  assert.equal(canc.eventStatus, "https://schema.org/EventCancelled");
  assert.equal(canc.startDate, "2027-02-04");
  const [moved] = ld("moved");
  assert.equal(moved.eventStatus, "https://schema.org/EventRescheduled");
  assert.equal(moved.startDate, "2027-02-06T10:00:00-06:00");
  assert.equal(moved.previousStartDate, "2027-02-05");
  const [post] = ld("post");
  assert.equal(post.eventStatus, "https://schema.org/EventPostponed");
  assert.equal(post.startDate, "2027-02-05");
  assert.ok(!("previousStartDate" in post));
});

test("event data cannot close its script element", () => {
  const html = build().files.get("p/conf/index.html");
  const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.ok(!block.includes("<"));
  assert.ok(block.includes("\\u003c"));
  assert.equal((html.match(/<\/script/g) ?? []).length, build().files.get("index.html").match(/<\/script/g).length + 1);
});

test("the offset is the region's zone on that date", () => {
  assert.equal(zoneOffset("2027-01-23", "14:00", "America/Chicago"), "-06:00");
  assert.equal(zoneOffset("2027-07-04", "12:00", "America/Chicago"), "-05:00");
  assert.equal(zoneOffset("2027-03-14", "01:00", "America/Chicago"), "-06:00");
  assert.equal(zoneOffset("2027-03-14", "03:00", "America/Chicago"), "-05:00");
  assert.equal(zoneOffset("2027-01-23", "14:00", "UTC"), "+00:00");
});

test("the body has no relative time, no map and no hash links to parades, and keeps the warning", () => {
  const files = build().files;
  for (const id of ["conf", "confnotime", "rep", "exp", "canc", "moved", "post", "nh", "ret", "two"]) {
    const body = main(files.get(`p/${id}/index.html`));
    assert.ok(body.length > 200, id);
    assert.ok(!/daysAway|days to the next parade|In \d+ days?|Tomorrow|Today|data-map-block/.test(body), id);
    assert.ok(!/href="#\/p\/[^/"]*"/.test(body), id);
    assert.ok(!/href="#\/r\/[^/"]*"/.test(body), id);
    if (id !== "ret" && id !== "nh") assert.match(body, /Parades get moved and rained out/);
  }
  assert.match(main(files.get("p/two/index.html")), /href="\/p\/conf\/"/);
  assert.match(main(files.get("p/conf/index.html")), /href="\/p\/two\/"/);
  assert.match(main(files.get("p/ret/index.html")), /No longer rolls/);
  assert.match(files.get("p/conf/index.html"), /<noscript>/);
});

test("only parade and region pages have static addresses, app actions keep their hash routes", () => {
  for (const action of ["card", "fix", "krewe-card", "add-place"]) {
    const link = `<a href="#/p/a-1/${action}">open</a>`;
    assert.equal(staticLinks(link), link);
  }
  assert.equal(staticLinks('<a href="#/p/a-1">x</a><a href="#/r/mississippi/coast">y</a><a href="#/s/mississippi">s</a><a href="#/p/a-1/card">c</a><a href="#/about">z</a>'),
    '<a href="/p/a-1/">x</a><a href="/mississippi/coast/">y</a><a href="/mississippi/">s</a><a href="#/p/a-1/card">c</a><a href="#/about">z</a>');
});

test("a region page: title, description from the season's rolling parades, canonical, and the date groups", () => {
  const { files, edition: config } = build();
  const html = files.get("mississippi/coast/index.html");
  const [region] = JSON.parse(files.get("data/regions.json")).regions;
  assert.equal(/<title>([^<]+)<\/title>/.exec(html)[1], pageTitle({ view: "list" }, null, config, region));
  const rows = seasonRows({ events: events().filter((e) => e.kind === "parade") }, "2027").filter(isRolling);
  const dates = rows.map((r) => r.date).sort();
  const text = meta(html, "description");
  assert.match(text, new RegExp(`^${rows.length} parades, \\w{3}, \\w{3} \\d+ to \\w{3}, \\w{3} \\d+\\. Every date says Confirmed or Expected, with its source\\.$`));
  assert.ok(rows.length > 1 && dates[0] === "2027-01-23");
  assert.match(html, /<link rel="canonical" href="https:\/\/example\.test\/mississippi\/coast\/">/);
  assert.equal(meta(html, "og:url"), `${ORIGIN}/mississippi/coast/`);
  assert.equal(meta(html, "og:title"), "Every parade on the Coast, 2027");
  assert.equal(meta(html, "og:image"), `${ORIGIN}/og/site.png`);
  assert.ok(!html.includes("http-equiv"));
  const body = main(html);
  assert.match(body, /day-group/);
  assert.match(body, /href="\/p\/conf\/"/);
  assert.ok(!/days to the next parade|In \d+ days?|Tomorrow|Today|class="away"|href="#\/p\/[^/"]*"/.test(body));
  assert.match(body, /Parades get moved and rained out/);
});

test("the shell is the root page's: the import map and its one CSP hash are unchanged", () => {
  const { files, edition: ed } = build();
  const root = files.get("index.html");
  const importMap = /<script type="importmap">[\s\S]*?<\/script>/.exec(root)[0];
  for (const path of ["p/conf/index.html", "p/ret/index.html", "mississippi/coast/index.html"]) {
    assert.ok(files.get(path).includes(importMap), path);
  }
  const csp = contentSecurityPolicy({ html: root, config: ed });
  assert.equal((csp.match(/'sha256-/g) ?? []).length, 1);
  const strip = (h) => h.replace(/<title>[^<]*<\/title>\n?/, "").replace(/<meta name="description"[^>]*>\n?/, "")
    .replace(/<link rel="canonical"[^>]*>\n?|<meta (?:property|name)="(?:og|twitter):[^>]*>\n?|<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g, "")
    .replace(/(<main id="app"[^>]*>)[\s\S]*?(<\/main>)/, "$1$2");
  for (const path of ["p/conf/index.html", "p/ret/index.html", "mississippi/coast/index.html"]) assert.equal(strip(files.get(path)), strip(root), path);
});

test("every pre-drawn page has an empty place to say the app did not load, and it is hidden until then", () => {
  const { files } = build();
  for (const path of ["p/conf/index.html", "mississippi/coast/index.html", "mississippi/index.html"]) {
    assert.match(main(files.get(path)), /^\n<div id="boot" hidden><p role="status"><\/p><\/div>\n</, path);
  }
});

test("the root page head holds the canonical address and the site's picture", () => {
  const root = build().files.get("index.html");
  assert.match(root, /<link rel="canonical" href="https:\/\/example\.test\/">/);
  assert.equal(meta(root, "og:image"), `${ORIGIN}/og/site.png`);
  assert.equal(meta(root, "og:url"), `${ORIGIN}/`);
  assert.equal(meta(root, "twitter:card"), "summary_large_image");
  assert.equal((root.match(/<meta name="description"/g) ?? []).length, 1);
  assert.ok(!root.includes("{{"));
});

test("the real shell has every place a page changes, and a stub shell gets no pages", () => {
  assert.ok(isPageShell(read("site/index.html")));
  assert.ok(!isPageShell("<title>{{name}}</title>"));
});

const locs = (xml) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
const sitemapOf = (options) => build({ ...options, origin: ORIGIN }).files.get("sitemap.xml");

test("sitemap: well-formed, one absolute https address per page, nothing else", () => {
  const xml = build({ origin: ORIGIN }).files.get("sitemap.xml");
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n/);
  assert.match(xml, /<\/urlset>\n$/);
  const found = locs(xml);
  assert.deepEqual([...found].sort(), [
    `${ORIGIN}/`, `${ORIGIN}/mississippi/`, `${ORIGIN}/mississippi/coast/`,
    ...["conf", "confnotime", "rep", "exp", "canc", "moved", "post", "nh", "ret", "two"].map((id) => `${ORIGIN}/p/${id}/`),
  ].sort());
  assert.equal((xml.match(/<url>/g) ?? []).length, 13);
  assert.ok(found.every((u) => u.startsWith("https://")));
  assert.ok(!/changefreq|priority/.test(xml));
});

test("sitemap: lastmod is the newest checked date among the current season's runs, else left out", () => {
  const list = events();
  list[0] = series({ id: "conf", name: "C", place: "Biloxi", region: "ms-coast", seasons: { 2027: { runs: [run({ date: "2027-01-23", time: "14:00", sources: ["org"], checked: "2026-11-01" }), run({ date: "2027-02-08", time: "14:00", sources: ["org"], checked: "2026-11-23" })] } } });
  const xml = sitemapOf({ list });
  const entry = (id) => new RegExp(`<url><loc>${ORIGIN}/p/${id}/</loc>(<lastmod>[^<]*</lastmod>)?</url>`).exec(xml);
  assert.equal(entry("conf")[1], "<lastmod>2026-11-23</lastmod>");
  assert.equal(entry("exp")[1], undefined);
  assert.equal(entry("ret")[1], undefined);
  assert.ok(!xml.includes(`<loc>${ORIGIN}/</loc><lastmod>`));
});

test("sitemap: a kind that is flagged off is not listed, and is when its flag is on", () => {
  assert.ok(!sitemapOf().includes("/p/talk/"));
  assert.ok(build({ flags: { events: true }, origin: ORIGIN }).files.get("sitemap.xml").includes(`${ORIGIN}/p/talk/`));
});

test("a missing address has a page of its own: the way back, no app code, not for search engines", () => {
  const page = build().files.get("404.html");
  assert.match(page, /We could not find that page\./);
  assert.match(page, /<a class="go primary" href="\/">Browse all parades<\/a>/);
  assert.match(page, /<base href="\/">/);
  assert.match(page, /noindex/);
  assert.ok(!page.includes("app.mjs"));
});

test("robots: the text is exact, and with no origin there is no sitemap line and no sitemap file", () => {
  const withOrigin = build({ origin: ORIGIN }).files;
  assert.equal(withOrigin.get("robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  const none = build({ origin: null }).files;
  assert.equal(none.get("robots.txt"), "User-agent: *\nAllow: /\n");
  assert.ok(!none.has("sitemap.xml"));
});

test("old one-segment region addresses redirect to the nested ones; nothing else is kept", () => {
  const files = pageFiles({ data: { ...flat(model({ regions: [region({ id: "ms-coast", slug: "coast" })], events: [series({ region: "ms-coast" })], edition: edition({ oldPaths: { coast: "ms-coast", gone: "nowhere" } }) })) }, config: { origin: ORIGIN }, built: "2026-12-14T12:00:00.000Z" });
  assert.equal(files._redirects, "/coast/ /mississippi/coast/ 301\n/coast /mississippi/coast/ 301\n");
});
