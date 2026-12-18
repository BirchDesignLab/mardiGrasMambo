import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { facts, readme } from "../lib/facts.mjs";
import { aboutView } from "../lib/views.mjs";
import { aboutCounts } from "../lib/view-model.mjs";
import { checkData } from "../lib/check-data.mjs";
import { flat } from "../lib/data-files.mjs";
import { model, region, run, series } from "./fixtures/build.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = join(ROOT, "scripts", "facts.mjs");

const fixture = () => model({
  regions: [region({ id: "r", name: "Region One", places: ["A", "B", "C"] }), region({ id: "s", slug: "s", name: "Region Two", places: ["D"] })],
  events: [
    series({ id: "p1", region: "r", seasons: { 2027: { runs: [run({ evidence: "confirmed" })] } } }),
    series({ id: "p2", region: "r", seasons: { 2027: { runs: [run({ evidence: "expected", time: null })] } } }),
    series({ id: "p3", region: "s", seasons: { 2027: { runs: [run({ evidence: "confirmed" }), run({ evidence: "expected", date: "2027-02-07", state: "cancelled" })] } } }),
    series({ id: "q1", kind: "other", region: "s", seasons: { 2027: { runs: [run()] } } }),
  ],
});
const feature = (review) => ({ type: "Feature", properties: { review } });
const inputs = (over = {}) => {
  const data = flat(fixture());
  data.events = data.events.filter((e) => e.kind === "parade");
  return { data, routes: { a: feature("developer-reviewed"), b: feature("unreviewed"), c: feature("developer-reviewed") }, coreBytes: 150 * 1024 + 300, built: "2026-12-14T17:26:10.400Z", today: "2026-12-14", ...over };
};

test("facts: counts from the data, the routes and the build", () => {
  const f = facts(inputs());
  assert.equal(f.series, 3);
  assert.equal(f.regions.count, 2);
  assert.deepEqual(f.regions.names, ["Region One", "Region Two"]);
  assert.equal(f.places, 4);
  assert.equal(f.routesTraced, 3);
  assert.equal(f.routesReviewed, 2);
  assert.equal(f.season, "2027");
  assert.equal(f.confirmed, 2);
  assert.equal(f.expected, 1);
  assert.equal(f.coreKB, 150);
  assert.equal(f.builtDate, "2026-12-14");
  assert.deepEqual(f.byRegion.map((r) => [r.id, r.name, r.total, r.confirmed, r.expected]), [["r", "Region One", 2, 1, 1], ["s", "Region Two", 1, 1, 0]]);
});

test("reported dates count as Expected both in facts and in the local fallback", () => {
  const data = flat(model({ events: [series({ seasons: { 2027: { runs: [run({ evidence: "reported" })] } } })] }));
  const f = facts(inputs({ data }));
  assert.deepEqual([f.confirmed, f.expected, f.byRegion[0].expected], [0, 1, 1]);
  assert.deepEqual(aboutCounts([{ status: "reported" }]), { total: 1, confirmed: 0, expected: 1 });
});

test("About can select the displayed season even with later data and after the last written season", () => {
  const data = flat(model({ events: [series({ seasons: {
    2027: { runs: [run()] }, 2028: { runs: [run({ date: "2028-02-26", evidence: "reported" })] },
  } })] }));
  const f = facts(inputs({ data, today: "2028-01-01" }));
  assert.equal(f.bySeason["2027"][0].confirmed, 1);
  assert.equal(f.bySeason["2028"][0].expected, 1);
  assert.equal(f.bySeason["2029"][0].expected, 1);
});

test("facts: a build with no size or date yet leaves them null", () => {
  const f = facts(inputs({ coreBytes: null, built: null }));
  assert.equal(f.coreKB, null);
  assert.equal(f.builtDate, null);
});

test("readme: the core to the nearest 5 KB, tests to the hundred below", () => {
  const at = (bytes, tests) => readme(facts(inputs({ coreBytes: bytes })), tests);
  assert.equal(at(149 * 1024, 734).core, "about 150 KB");
  assert.equal(at(147 * 1024, 734).core, "about 145 KB");
  assert.equal(at(152 * 1024, 734).core, "about 150 KB");
  assert.equal(at(153 * 1024, 734).core, "about 155 KB");
  assert.equal(at(150 * 1024, 734).tests, "more than 700");
  assert.equal(at(150 * 1024, 799).tests, "more than 700");
  assert.equal(at(150 * 1024, 800).tests, "more than 700");
  assert.equal(at(150 * 1024, 801).tests, "more than 800");
  assert.equal(at(150 * 1024, undefined).tests, undefined);
});

test("readme: parades, towns and traced route groups to the ten below", () => {
  const f = facts(inputs());
  assert.deepEqual([readme(f).parades, readme(f).routes], ["more than 0", "more than 0"]);
  assert.deepEqual([readme({ ...f, series: 326, routesTraced: 77 }).parades, readme({ ...f, series: 326, routesTraced: 77 }).routes], ["more than 320", "more than 70"]);
  assert.equal(readme({ ...f, series: 330 }).parades, "more than 320");
  assert.equal(readme({ ...f, series: 331 }).parades, "more than 330");
  assert.equal(readme({ ...f, places: 115 }).places, "more than 110");
});

// A temp root with a README and the how-it-works page, and a tiny fake build.
function tempRoot(readmeText, { minified = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mambo-facts-"));
  mkdirSync(join(dir, "docs"));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "README.md"), readmeText);
  writeFileSync(join(dir, "docs", "how-it-works.md"), "Budget <!-- facts:budget -->200 KB<!-- /facts -->.\n");
  writeFileSync(join(dir, "dist", "core.js"), randomBytes(6000));
  writeFileSync(join(dir, "dist", "build.json"), JSON.stringify({ minified, packs: { core: { files: [["core.js", "h", 2000]] } } }));
  return dir;
}
const facts_ = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, "--root", dir, "--dist", join(dir, "dist"), ...args], { encoding: "utf8" });

test("scripts/facts.mjs: --check names a stale span and exits 1; --write fixes it; --check then exits 0", () => {
  const promise = JSON.parse(readFileSync(join(ROOT, "data", "edition.json"), "utf8")).about.promise;
  const dir = tempRoot(`Small: <!-- facts:core -->about 999 KB<!-- /facts -->. Promise: <!-- facts:promise -->${promise}<!-- /facts -->.\n`);
  try {
    const stale = facts_(dir, "--check");
    assert.equal(stale.status, 1, stale.stdout + stale.stderr);
    assert.match(stale.stdout + stale.stderr, /README\.md: facts:core/);
    assert.doesNotMatch(stale.stdout + stale.stderr, /facts:promise/);
    const written = facts_(dir, "--write");
    assert.equal(written.status, 0, written.stdout + written.stderr);
    assert.match(readFileSync(join(dir, "README.md"), "utf8"), /<!-- facts:core -->about 5 KB<!-- \/facts -->/);
    const clean = facts_(dir, "--check");
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scripts/facts.mjs: an unminified build leaves the core span alone and says why", () => {
  const dir = tempRoot("Small: <!-- facts:core -->about 999 KB<!-- /facts -->.\n", { minified: false });
  try {
    const written = facts_(dir, "--write");
    assert.equal(written.status, 0, written.stdout + written.stderr);
    assert.match(readFileSync(join(dir, "README.md"), "utf8"), /about 999 KB/);
    const check = facts_(dir, "--check");
    assert.equal(check.status, 0, check.stdout + check.stderr);
    assert.doesNotMatch(check.stdout, /facts:core says/);
    assert.match(check.stdout + check.stderr, /not minified/);
    assert.match(check.stdout + check.stderr, /npm ci --prefix tools\/minify --ignore-scripts/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scripts/facts.mjs: --tap sets the tests span", () => {
  const dir = tempRoot("Tests: <!-- facts:tests -->more than 100<!-- /facts -->.\n");
  try {
    const tap = join(dir, "t.tap");
    writeFileSync(tap, "TAP version 13\n# tests 905\n# pass 903\n# fail 0\n");
    assert.equal(facts_(dir, "--check", "--tap", tap).status, 1);
    assert.equal(facts_(dir, "--write", "--tap", tap).status, 0);
    assert.match(readFileSync(join(dir, "README.md"), "utf8"), /more than 900/);
    assert.equal(facts_(dir, "--check", "--tap", tap).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const ABOUT = { maker: { text: "Made by Someone", url: "https://maker.example/" }, source: { text: "The code is open", url: "https://github.com/x/y" }, promise: "Free, no ads, no accounts.", tip: null };
const COUNTS = { total: 3, confirmed: 2, expected: 1 };
const REGIONS = [{ id: "r", name: "Region One", total: 2, confirmed: 1, expected: 1 }, { id: "s", name: "Region Two", total: 1, confirmed: 1, expected: 0 }];
const about = (over = {}) => aboutView({ config: { name: "Mambo", tagline: "T", timeZone: "America/Chicago", origin: "https://m.example" }, build: { built: "2026-11-23" }, counts: COUNTS, about: ABOUT, regionCounts: REGIONS, ...over });

test("About: the promise, maker, source and feed lines come from the edition's about block", () => {
  const html = about();
  assert.match(html, /<p>Free, no ads, no accounts\.<\/p>/);
  assert.match(html, /<a href="https:\/\/maker\.example\/">Made by Someone<\/a>/);
  assert.match(html, /<a href="https:\/\/github\.com\/x\/y">The code is open<\/a>/);
  assert.match(html, /<a href="https:\/\/github\.com\/x\/y\/blob\/main\/docs\/feed\.md">Data for other sites and programs<\/a>/);
});

test("About: the subscribe link only with an address, the tip link only when set", () => {
  assert.doesNotMatch(about(), /Subscribe to this season/);
  assert.match(about({ subscribe: "webcal://m.example/feed/v1/r/season.ics" }), /<a href="webcal:\/\/m\.example\/feed\/v1\/r\/season\.ics">Subscribe to this season's calendar<\/a>/);
  assert.doesNotMatch(about(), /tip\.example/);
  const tipped = about({ about: { ...ABOUT, tip: { text: "Buy a coffee", url: "https://tip.example/me" } } });
  assert.match(tipped, /<a href="https:\/\/tip\.example\/me">Buy a coffee<\/a>/);
  assert.ok(tipped.indexOf("The code is open") < tipped.indexOf("Buy a coffee"), "after the source line");
});

test("About: one count line per region, and none of the old single line", () => {
  const html = about();
  assert.match(html, /<p>Region One: 2 parades, 1 confirmed, 1 expected<\/p>/);
  assert.match(html, /<p>Region Two: 1 parade, 1 confirmed, 0 expected<\/p>/);
});

test("About: with no about block or region counts it still renders the old lines", () => {
  const html = about({ about: null, regionCounts: null });
  assert.match(html, /3 parades: 2 confirmed, 1 expected/);
  assert.doesNotMatch(html, /Made by/);
});

test("the edition checker accepts about with a null tip or a good one, and refuses the rest", () => {
  const withAbout = (about) => { const m = fixture(); m.edition.about = about; return checkData(m).filter((p) => p.where === "edition"); };
  assert.deepEqual(withAbout(ABOUT), []);
  assert.deepEqual(withAbout({ ...ABOUT, tip: { text: "Tip", url: "https://tip.example/" } }), []);
  const bad = (about, re) => assert.ok(withAbout(about).some((p) => re.test(p.problem)), JSON.stringify(about));
  bad({ ...ABOUT, tip: { text: "Tip", url: "http://tip.example/" } }, /tip/);
  bad({ ...ABOUT, tip: { text: "", url: "https://tip.example/" } }, /tip/);
  bad({ ...ABOUT, tip: undefined }, /tip/);
  bad({ ...ABOUT, promise: "" }, /promise/);
  bad({ ...ABOUT, maker: { text: "x", url: "http://m.example/" } }, /maker/);
});
