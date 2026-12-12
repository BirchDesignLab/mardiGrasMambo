import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDist, isTextFile } from "../lib/check-dist.mjs";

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

// The corrections form is a flag (reports); the build says which flags were on in build.json.
const built = (flags, extra = {}) => JSON.stringify({ version: "v", flags, ...extra });
const withFlags = (flags, config, extra) => withConfig(config, {}, built(flags, extra));

test("rule 5: the reports flag needs the backend address, and a bot check key needs the flag", () => {
  const live = "https://api.example.test";
  assert.deepEqual(withFlags({ reports: false }, { live: null }), []);
  assert.deepEqual(withFlags({ reports: true }, { live }), []);
  const noLive = withFlags({ reports: true }, { live: null });
  assert.equal(noLive.length, 1);
  assert.match(noLive[0].problem, /reports/);
  assert.equal(noLive[0].where, "data/edition.json");
  assert.equal(withFlags({ reports: false }, { live, turnstileSiteKey: "k" }).length, 1);
  assert.deepEqual(withFlags({ reports: true }, { live, turnstileSiteKey: "k" }), []);
  assert.equal(withConfig({ live, turnstileSiteKey: "k" }).length, 1, "no build.json: no flag is on");
});

test("rule 5: an unreadable build.json is a finding, never read as no flags on", () => {
  const found = withConfig({ live: null }, {}, "{ not json");
  assert.equal(found.length, 1);
  assert.equal(found[0].where, "build.json");
  assert.equal(withConfig({ live: null }, {}, "null").length, 1, "null is not a build record either");
});

test("rule 5: a preview build turns every flag on and drops the backend, so the flag rules skip it", () => {
  assert.deepEqual(withFlags({ reports: true }, { live: null }, { preview: { pr: 3 } }), []);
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
