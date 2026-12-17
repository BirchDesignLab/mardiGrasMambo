import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDist, isTextFile, jsStrings, docsProblems } from "../lib/check-dist.mjs";

const DASH = String.fromCharCode(0x2014);
const goodConfig = { name: "Parade Day", origin: "https://example.test", corrections: null, turnstileSiteKey: null };
const goodIndex = "<p>Check the source.</p>";
const mk = (extra = {}, over = {}) =>
  checkDist({
    files: new Map([["index.html", goodIndex], ...Object.entries(extra)]),
    patterns: [],
    config: goodConfig,
    ...over,
  });
const withConfig = (config, over = {}, buildJson) => checkDist({ files: new Map([["index.html", goodIndex], ...(buildJson ? [["build.json", buildJson]] : [])]), patterns: [], config: { ...goodConfig, ...config }, ...over });

test("a clean site has no problems", () => {
  assert.deepEqual(mk(), []);
});

test("rule 1: em dash is reported with line, but not under vendor/", () => {
  const r = mk({ "app.css": `a\nb ${DASH} c` });
  assert.equal(r.length, 1);
  assert.equal(r[0].where, "app.css:2");
  assert.match(r[0].problem, /em dash/i);
  assert.equal(mk({ "vendor/x.js": DASH }).length, 0);
});

test("rule 2: word list match reports where, never the matched text", () => {
  const secret = "zorbleflux";
  const r = mk({ "app.mjs": `ok\nthe ${secret} here` }, { patterns: [new RegExp(secret, "i")] });
  assert.equal(r.length, 1);
  assert.equal(r[0].where, "app.mjs:2");
  assert.ok(!JSON.stringify(r).toLowerCase().includes(secret));
  assert.deepEqual(mk({ "app.mjs": "fine" }, { patterns: [/zorbleflux/] }), []);
});

test("rule 2: a missing og:image file never echoes a word-list match", () => {
  const page = '<head>\n<meta property="og:image" content="/og/zorbleflux.png">';
  const found = mk({ "index.html": page }, { requirePreviews: true, patterns: [/zorbleflux/i] });
  assert.ok(!JSON.stringify(found).includes("zorbleflux"));
  assert.deepEqual(found.find((p) => p.problem.includes("og:image")), {
    where: "index.html:2", problem: "missing og:image file",
  });
});

test("rule 2 and 3 and 4 skip vendor/ by default, and the prefix is an option", () => {
  const email = ["someone", "example.test"].join("@");
  const files = { "vendor/LICENSE.txt": `${email} zorbleflux ${"C:" + "\\Users\\x"}` };
  assert.deepEqual(mk(files, { patterns: [/zorbleflux/] }), []);
  assert.ok(mk(files, { patterns: [/zorbleflux/], skipPrefixes: [] }).length >= 3);
});

test("rule 3: email addresses", () => {
  const r = mk({ "a.html": `mail ${["someone", "example.test"].join("@")} now` });
  assert.equal(r.length, 1);
  assert.equal(r[0].where, "a.html:1");
  assert.ok(!r[0].problem.includes("example.test"));
  assert.deepEqual(mk({ "a.mjs": "import x from 'pkg@1.2.3'; @media (a) {}" }), []);
});

test("rule 3: US-style phone numbers, not versions, coordinates or dates", () => {
  const phone = ["228", "555", "0100"].join("-");
  assert.equal(mk({ "a.html": `call ${phone}` }).length, 1);
  assert.equal(mk({ "a.html": `call (228) 555-0100` }).length, 1);
  assert.equal(mk({ "a.html": `call 228.555.0100` }).length, 1);
  const quiet = "2026-11-23 v1.2.3 [-89.123456, 30.456789] 1700000000000 sw-12345-6789 #123456";
  assert.deepEqual(mk({ "a.json": quiet }), []);
});

test("rule 4: local file paths", () => {
  assert.equal(mk({ "a.js": "x = '" + "C:" + "\\Users\\someone\\file'" }).length, 1);
  assert.equal(mk({ "a.js": "x = '" + "d:" + "/work/file'" }).length, 1);
  assert.equal(mk({ "a.js": "x = '/" + "Users/someone/file'" }).length, 1);
  assert.equal(mk({ "a.js": "x = '/" + "home/someone/file'" }).length, 1);
  assert.deepEqual(mk({ "a.js": "fetch('https://example.test/a/b'); a:b; 'c:'" }), []);
});

test("rule 5: origin", () => {
  assert.deepEqual(withConfig({ origin: "https://example.test/" }), []);
  for (const origin of [null, "http://example.test", "https://example.test/app", "example.test", 5, "https://"]) {
    const r = withConfig({ origin });
    assert.equal(r.length, 1, String(origin));
    assert.match(r[0].problem, /origin/);
    assert.equal(r[0].where, "data/edition.json");
  }
  assert.deepEqual(withConfig({ origin: null }, { allowUnsetOrigin: true }), []);
  assert.equal(withConfig({ origin: "http://x.test" }, { allowUnsetOrigin: true }).length, 1);
});

test("rule 5: name", () => {
  for (const name of ["", "  ", null, undefined, 3]) assert.equal(withConfig({ name }).length, 1);
});

// The build says in build.json whether it is a preview.
const built = (extra = {}) => JSON.stringify({ version: "v", flags: {}, ...extra });
const withBuild = (config, extra) => withConfig(config, {}, built(extra));

test("rule 5: a bot check key needs the backend address", () => {
  const live = "https://api.example.test";
  assert.deepEqual(withBuild({ live: null }), []);
  assert.deepEqual(withBuild({ live, turnstileSiteKey: "k" }), []);
  const noLive = withBuild({ live: null, turnstileSiteKey: "k" });
  assert.equal(noLive.length, 1);
  assert.match(noLive[0].problem, /turnstileSiteKey/);
  assert.equal(noLive[0].where, "data/edition.json");
  assert.equal(withConfig({ live: null, turnstileSiteKey: "k" }).length, 1, "no build.json: still a finding");
});

test("rule 5: an unreadable build.json is a finding, never read as a preview build", () => {
  const found = withConfig({ live: null }, {}, "{ not json");
  assert.equal(found.length, 1);
  assert.equal(found[0].where, "build.json");
  assert.equal(withConfig({ live: null }, {}, "null").length, 1, "null is not a build record either");
});

test("rule 5: a preview build drops the backend, so the backend rule skips it", () => {
  assert.deepEqual(withBuild({ live: null, turnstileSiteKey: "k" }, { preview: { pr: 3 } }), []);
});

test("rule 6: index.html must be there", () => {
  const r = checkDist({ files: new Map([["index.html", "<p>hello</p>"]]), patterns: [], config: goodConfig });
  assert.equal(r.length, 0);
  const r2 = checkDist({ files: new Map(), patterns: [], config: goodConfig });
  assert.equal(r2.length, 1);
});

test("rule 5: live is null or an https address with no path", () => {
  assert.deepEqual(withConfig({ live: null }), []);
  assert.deepEqual(withConfig({ live: "https://live.example.test" }), []);
  for (const live of ["http://live.example.test", "https://live.example.test/api", "live.example.test", 5]) {
    const r = withConfig({ live });
    assert.equal(r.length, 1, String(live));
    assert.match(r[0].problem, /live/);
  }
});

test("isTextFile: reads _headers, which has no extension, and skips binaries", () => {
  for (const f of ["_headers", "index.html", "app.mjs", "data/edition.json", "card/x.svg"]) assert.ok(isTextFile(f), f);
  for (const f of ["map/band.pmtiles", "vendor/fonts/a.pbf", "x_headers.png", "my_headers"]) assert.ok(!isTextFile(f), f);
});

// Issue 251 rule: a person reads feet and miles and American spelling, never metres, km, "N m", centre, colour, neighbour.
const units = (files) => checkDist({ files: new Map([["index.html", goodIndex], ...Object.entries(files)]), patterns: [], config: goodConfig }).filter((p) => /units|spelling/.test(p.problem));

test("units rule: code that only uses metres inside is fine; strings a person reads are not", () => {
  assert.deepEqual(units({ "app.mjs": "const offMetres = 5; // metres, centre of the map\nconst metres = d * 1000; /* colour */\nexport const km = 1;" }), []);
  assert.deepEqual(units({ "app.mjs": 'const row = `<p class="organiser">${name}</p>`;' }), []);
  assert.deepEqual(units({ "data/r.json": JSON.stringify({ metres: 80, bridgeGapsMetres: 30, note: "about 300 feet from the route" }) }), []);
  assert.equal(units({ "app.mjs": 'const s = "You are 300 metres from the route";' }).length, 1);
  assert.equal(units({ "app.mjs": "const s = `good to about ${m} m.`;" }).length, 1);
  assert.equal(units({ "app.mjs": "const s = `${n} km away`;" }).length, 1);
  assert.equal(units({ "app.mjs": "const s = 'the centre of town';" }).length, 1);
  assert.equal(units({ "app.mjs": 'const s = "Pick a colour";' }).length, 1);
  assert.equal(units({ "app.mjs": 'const s = "Good neighbours";' }).length, 1);
  assert.equal(units({ "data/r.json": JSON.stringify({ note: "within 17 m of the line" }) }).length, 1);
  assert.equal(units({ "data/r.json": JSON.stringify({ lots: [{ name: "Ten metres Lot" }] }) }).length, 1);
});

test("spelling rule: -ise words are British too; a bare data token is not reader text", () => {
  assert.equal(units({ "app.mjs": 'const s = "From the parade\'s organisers";' }).length, 1);
  assert.equal(units({ "about.html": "<p>Read on the organiser's page.</p>" }).length, 1);
  assert.equal(units({ "app.mjs": 'const s = "We normalise and recognise it, then summarise";' }).length, 1);
  assert.equal(units({ "data/r.json": JSON.stringify({ note: "the organisation of the day" }) }).length, 1);
  assert.deepEqual(units({ "app.mjs": 'const kinds = ["organiser", "city"], s = "From the parade\'s organizers";' }), []);
  assert.deepEqual(units({ "data/r.json": JSON.stringify({ kind: "organiser", organiser: "organisers", id: "st-pauls-tow-organiser" }) }), []);
});

test("spelling rule: canceled, gray, defense, license; the run state and iCalendar's CANCELLED are not prose", () => {
  for (const s of ["Cancelled.", "Canceled or cancelled", "a grey sky", "the only defence", "their licence texts", "labelled", "travelled", "whilst"]) {
    assert.equal(units({ "app.mjs": `const s = ${JSON.stringify(s)};` }).length, 1, s);
  }
  assert.equal(units({ "p/x/index.html": "<p>Cancelled for 2027.</p>" }).length, 1);
  assert.deepEqual(units({ "app.mjs": 'const s = "Canceled.", t = "gray", u = row.state === "cancelled";' }), []);
  assert.deepEqual(units({ "data/r.json": JSON.stringify({ state: "cancelled", cancellation: "Canceled for rain" }) }), []);
  assert.deepEqual(units({ "feed/v1/x/season.ics": "BEGIN:VEVENT\r\nSUMMARY:Canceled: Night Parade\r\nSTATUS:CANCELLED\r\nEND:VEVENT" }), []);
  assert.equal(units({ "feed/v1/x/season.ics": "SUMMARY:Cancelled: Night Parade" }).length, 1);
  assert.equal(docsProblems("docs/x.md", "A parade that was cancelled.").length, 1);
  assert.deepEqual(docsProblems("docs/x.md", 'Set `"state": "cancelled"`; the page says canceled.'), []);
});

test("units rule: page text is read too, tags and scripts are told apart", () => {
  assert.equal(units({ "about.html": "<p>Rounded to about 100 metres.</p>" }).length, 1);
  assert.equal(units({ "about.html": '<p class="centre">Fine</p><script>const metres = 3;</script>' }).length, 0);
  assert.equal(units({ "about.html": '<script>const s = "5 km";</script>' }).length, 1);
});

test("units rule: minutes, miles, feet and American words pass; the line is reported, not the file", () => {
  assert.deepEqual(units({ "app.mjs": 'const a = "12m ago", b = `${h}h${m}m`, c = "0.4 miles", d = "300 feet", e = "center", f = "color", g = "neighbor", h = "3 mi along";' }), []);
  const r = units({ "app.mjs": 'const ok = 1;\nconst s = "300 metres";' });
  assert.equal(r[0].where, "app.mjs:2");
  assert.equal(units({ "vendor/lib.js": 'const s = "300 metres, colour";' }).length, 0);
  assert.equal(units({ "app.css": '.a::before { content: "5 m"; }' }).length, 0);
});

test("the map style's tile schema values are not words a person reads, but a notice with the same word is", () => {
  const style = JSON.stringify({ layers: [{ id: "places_subplace", filter: ["in", "kind", "neighbourhood", "macrohood"] }] });
  assert.deepEqual(units({ "map/layers-light.json": style, "map/layers-dark.json": style }), []);
  assert.equal(units({ "data/notice.json": style }).length, 1);
});

test("jsStrings: nested template literals, comments, regex literals and holes", () => {
  const code = 'const a = `x ${b ? `nested ${c} m` : "q"} y`; // "no"\nconst r = /a"b/g, s = \'z\'; /* "no" */';
  assert.deepEqual(jsStrings(code).map((t) => t.text), ["`x \u0001 y`", "`nested \u0001 m`", '"q"', "'z'"]);
});

test("units rule: a nested template and a number glued to m are read; plain minutes are not", () => {
  assert.equal(units({ "app.mjs": "const s = `You are ${far ? `about ${n} m` : 'close'} away`;" }).length, 1);
  assert.equal(units({ "app.mjs": 'const s = "good to 5m";' }).length, 1);
  assert.equal(units({ "app.mjs": 'const s = "about 12.5m from the route";' }).length, 1);
  assert.deepEqual(units({ "app.mjs": 'const a = "12m ago", b = "5m left", c = "1h30m", d = `${h}h${m}m`, e = "r2m", f = "step-3m";' }), []);
});

test("docsProblems: the spelling rule on hand-written prose, not on code spans, fences or addresses", () => {
  const md = ["The organiser publishes it.", "Use `organiser` or `data/organisers.json`: [x](https://example.org/organiser)", "```", "organiser", "```", "Summarise it."].join("\n");
  assert.deepEqual(docsProblems("README.md", md).map((p) => p.where), ["README.md:1", "README.md:6"]);
  assert.deepEqual(docsProblems("README.md", "The organizer publishes it."), []);
  assert.equal(docsProblems("docs/x.md", "Roads within 2 km of the route, at 80 m a minute, thinned to a metre.").length, 1, "a line is reported once");
  assert.deepEqual(docsProblems("docs/x.md", "The key `bridgeGapsMetres` holds `metres: 60`. About 200 feet, 5m ago."), []);
});

test("the units check reads a large text file in linear time and still reports the right line", () => {
  const lines = Array.from({ length: 60000 }, (_, i) => `<p>Line ${i} is fine.</p>`);
  lines[41999] = "<p>Rounded to about 100 metres.</p>";
  const started = Date.now();
  const r = units({ "big.html": lines.join("\n") });
  assert.equal(r.length, 1);
  assert.equal(r[0].where, "big.html:42000");
  assert.ok(Date.now() - started < 3000, "no quadratic scan");
});

test("feed geometry, sitemap and redirects are checked as text", () => {
  for (const path of ["feed/v1/r/routes.geojson", "sitemap.xml", "_redirects"]) assert.ok(isTextFile(path), path);
});

test("the distribution check includes feed problems from the built files", () => {
  const issue = { where: "feed/v1/regions.json", problem: "missing region" };
  const files = new Map([["index.html", goodIndex], [issue.where, "[]"]]);
  assert.deepEqual(checkDist({ files, config: goodConfig, checkFeed: (built) => {
    assert.equal(built, files);
    return [issue];
  } }), [issue]);
});

test("only a required preview check reports missing og:image files on any page", () => {
  const pages = {
    "index.html": '<meta property="og:image" content="https://example.test/og/site.png">',
    "p/x/index.html": "<meta content='/og/p/x.png?v=1' property='og:image'>",
  };
  assert.deepEqual(mk(pages), []);
  const required = { requirePreviews: true };
  const found = mk(pages, required);
  assert.equal(found.length, 2);
  assert.match(found[0].where, /^index\.html/);
  assert.match(found[0].problem, /og\/site\.png/);
  assert.match(found[1].where, /^p\/x\/index\.html/);
  assert.match(found[1].problem, /og\/p\/x\.png/);
  assert.deepEqual(mk({ ...pages, "og/site.png": Buffer.from([1]), "og/p/x.png": Buffer.from([2]) }, required), []);
});

test("a required og:image must use the configured origin even when the file exists", () => {
  const pages = {
    "index.html": '<head>\n<meta property="og:image" content="https://wrong.invalid/og/site.png">',
    "og/site.png": null,
  };
  const found = mk(pages, { requirePreviews: true });
  assert.equal(found.length, 1);
  assert.equal(found[0].where, "index.html:2");
  assert.match(found[0].problem, /og:image.*origin/);
  assert.deepEqual(mk(pages, { requirePreviews: true, allowUnsetOrigin: true, config: { ...goodConfig, origin: null } }), []);
  const invalid = mk(pages, { requirePreviews: true, config: { ...goodConfig, origin: "https://example.test/app" } });
  assert.deepEqual(invalid.map((p) => p.where), ["data/edition.json"]);
});

test("relative and same-origin og:image addresses accept a trailing slash on the origin", () => {
  const pages = {
    "index.html": '<meta property="og:image" content="og/site.png">',
    "p/x/index.html": '<meta property="og:image" content="https://example.test/og/site.png">',
    "og/site.png": null,
  };
  assert.deepEqual(mk(pages, { requirePreviews: true, config: { ...goodConfig, origin: "https://example.test/" } }), []);
});

test("the words 'Not official' fail in any HTML, JS, JSON or calendar file, in any letter case", () => {
  for (const [path, text] of [["about/index.html", "<p>Not official.</p>"], ["app.mjs", 'const s = "not official";'], ["data.json", '{"t":"NOT OFFICIAL"}'], ["cal/x.ics", "SUMMARY:Not  official"]]) {
    const found = mk({ [path]: text });
    assert.equal(found.length, 1, path);
    assert.equal(found[0].where, `${path}:1`);
    assert.match(found[0].problem, /not official/i);
  }
  assert.deepEqual(mk({ "a.html": "<p>Officially open, not an official feed of anyone, not officially announced.</p>" }), []);
  assert.deepEqual(mk({ "vendor/x.js": "not official" }), []);
});
