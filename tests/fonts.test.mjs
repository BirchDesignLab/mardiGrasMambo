import { test } from "node:test";
import { minifyCss } from "../lib/minify-css.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { BROWSER_LIBS, FONT_CSS, FONT_FILES, FONT_LICENCES, planBuild } from "../lib/build-site.mjs";
import { checkDist } from "../lib/check-dist.mjs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { FONTS, LICENCES, latinWoff2Url } from "../scripts/fetch-fonts.mjs";

const EM = String.fromCharCode(0x2014);
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// The shape of the Google Fonts CSS API's answer: one block per subset, each after a comment.
const SAMPLE = `/* cyrillic */
@font-face {
  font-family: 'Hepta Slab';
  font-style: normal;
  font-weight: 900;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/heptaslab/v24/cyrillic.woff2) format('woff2');
  unicode-range: U+0301, U+0400-045F;
}
/* latin-ext */
@font-face {
  font-family: 'Hepta Slab';
  src: url(https://fonts.gstatic.com/s/heptaslab/v24/latin-ext.woff2) format('woff2');
  unicode-range: U+0100-02BA;
}
/* latin */
@font-face {
  font-family: 'Hepta Slab';
  font-style: normal;
  font-weight: 900;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/heptaslab/v24/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131;
}
`;

test("latinWoff2Url picks the plain latin block, not latin-ext", () => {
  assert.equal(latinWoff2Url(SAMPLE), "https://fonts.gstatic.com/s/heptaslab/v24/latin.woff2");
});

test("latinWoff2Url reads quoted urls and returns null when there is no latin block or the host is not gstatic", () => {
  assert.equal(latinWoff2Url(`/* latin */\n@font-face { src: url("https://fonts.gstatic.com/s/a/b.woff2") format("woff2"); }`), "https://fonts.gstatic.com/s/a/b.woff2");
  assert.equal(latinWoff2Url(SAMPLE.replace("/* latin */", "/* vietnamese */")), null);
  assert.equal(latinWoff2Url(""), null);
  assert.equal(latinWoff2Url(`/* latin */\n@font-face { src: url(https://example.org/a.woff2) format('woff2'); }`), null);
  assert.equal(latinWoff2Url(`/* latin */\n@font-face { src: url(https://fonts.gstatic.com/s/a/b.ttf) format('truetype'); }`), null);
});

test("the fetch list and the build list name the same files", () => {
  assert.deepEqual(FONTS.map((f) => `fonts/${f.file}`), FONT_FILES);
  assert.deepEqual(LICENCES.map((f) => `fonts/${f.file}`), FONT_LICENCES);
  for (const f of FONTS) assert.match(f.css, /^https:\/\/fonts\.googleapis\.com\/css2\?/);
  for (const f of LICENCES) assert.match(f.url, /^https:\/\/raw\.githubusercontent\.com\/google\/fonts\//);
});

function build(fontFiles) {
  const siteFiles = {};
  for (const n of ["index.html", "app.css", "app.mjs", "sw.js", "manifest.webmanifest", "icon.svg"]) siteFiles[n] = read(`site/${n}`);
  const libFiles = Object.fromEntries(BROWSER_LIBS.map((n) => [n, read(`lib/${n}`)]));
  const routeFeatures = {};
  for (const f of readdirSync(new URL("../data/routes/", import.meta.url)).filter((f) => f.endsWith(".geojson"))) {
    routeFeatures[f.replace(/\.geojson$/, "")] = JSON.parse(read(`data/routes/${f}`));
  }
  return planBuild({
    siteFiles, libFiles, routeFeatures, fontFiles,
    model: flat(readModel(fileURLToPath(new URL("..", import.meta.url)))),
    edition: JSON.parse(read("data/edition.json")),
    builtIso: "2026-12-10T12:00:00.000Z",
  });
}
const precacheOf = (files) => JSON.parse(files.get("build.json")).packs.core.files.map(([p]) => p);

test("without fonts: no @font-face added, no fonts folder, none in the offline list", () => {
  const { files } = build({});
  assert.ok(!files.get("app.css").includes(FONT_CSS));
  assert.ok(!files.get("app.css").includes("fonts/hepta-slab-900.woff2"));
  assert.ok(![...files.keys()].some((p) => p.startsWith("fonts/")));
  assert.ok(!precacheOf(files).some((p) => p.startsWith("fonts/")));
});

test("with only one of the two woff2 files, the build behaves as without fonts", () => {
  const { files } = build({ [FONT_FILES[0]]: Buffer.from("x"), [FONT_LICENCES[0]]: "licence" });
  assert.ok(!files.get("app.css").includes("@font-face"));
  assert.ok(![...files.keys()].some((p) => p.startsWith("fonts/")));
});

test("with both fonts: copied with the licences, listed for offline, rules appended to the built app.css only", () => {
  const without = build({});
  const given = Object.fromEntries([...FONT_FILES.map((p) => [p, Buffer.from([0x77, 0x4f, 0x46, 0x32])]), ...FONT_LICENCES.map((p) => [p, "licence text"])]);
  const { files, version } = build(given);
  for (const p of [...FONT_FILES, ...FONT_LICENCES]) assert.ok(files.has(p), p);
  const css = files.get("app.css");
  assert.ok(css.endsWith(minifyCss(FONT_CSS)));
  assert.equal(css, minifyCss(read("site/app.css").replace(/\n*$/, "\n") + FONT_CSS));
  assert.equal(FONT_CSS.split("\n").filter(Boolean).length, 2);
  assert.ok(!read("site/app.css").includes("hepta-slab-900.woff2"), "site/app.css must not carry the rules");
  const list = precacheOf(files);
  for (const p of FONT_FILES) assert.ok(list.includes(p), p); // part of the offline core
  for (const p of FONT_LICENCES) assert.ok(!list.includes(p), p); // the licences are not saved on the phone
  assert.notEqual(version, without.version);
  for (const [path, text] of files) if (typeof text === "string") assert.ok(!text.includes(EM), `em dash in ${path}`);
});

test("the go-live check leaves dist/fonts alone, licence text included", () => {
  const licence = `Copyright ${["someone", "example.test"].join("@")} ${EM} zorbleflux`;
  const files = new Map([["index.html", "<p>x</p>"], ["fonts/OFL-hepta-slab.txt", licence]]);
  const config = { name: "N", origin: "https://example.test", corrections: null };
  assert.deepEqual(checkDist({ files, patterns: [/zorbleflux/], config }), []);
});
