import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripCommentLines } from "../lib/strip-comments.mjs";
import { BROWSER_LIBS } from "../lib/build-site.mjs";
import { flat, readModel } from "../lib/data-files.mjs";

const lib = (n) => readFileSync(new URL(`../lib/${n}`, import.meta.url), "utf8");

test("comment-only lines go; code, strings and templates stay", () => {
  const src = [
    "// a comment",
    "const a = 1; // trailing stays",
    "  // indented comment",
    "/* one-line block */",
    "/*",
    " * block body",
    " */",
    "const s = '// not a comment';",
    "const t = `first",
    "// inside a template",
    "/* also inside */",
    "${a}`;",
    "const r = /[`'\"]\\/\\//g; // a regex with quotes and a backtick",
    "// after the regex",
    "const u = `x ${ `nested",
    "// nested template line",
    "` } y`;",
    "// last",
  ].join("\n");
  const out = stripCommentLines(src).split("\n");
  assert.deepEqual(out, [
    "const a = 1; // trailing stays",
    "const s = '// not a comment';",
    "const t = `first",
    "// inside a template",
    "/* also inside */",
    "${a}`;",
    "const r = /[`'\"]\\/\\//g; // a regex with quotes and a backtick",
    "const u = `x ${ `nested",
    "// nested template line",
    "` } y`;",
  ]);
});

test("a division is not taken for a regex", () => {
  const src = "const h = (a) / 2; const w = n / 3 / `x`.length;\n// gone\nconst k = `keep\n// this\n`;";
  assert.equal(stripCommentLines(src), "const h = (a) / 2; const w = n / 3 / `x`.length;\nconst k = `keep\n// this\n`;");
});

test("an unbalanced file is refused rather than stripped wrong", () => {
  assert.throws(() => stripCommentLines("const t = `open\n// x\n"), /unbalanced/);
});

test("every browser module keeps its templates and strings when stripped", () => {
  // Every line the strip removes must start with // or belong to a /* */ comment, or be blank; a kept
  // line may lose its indent. A template or string line would show up here as something else.
  for (const name of [...BROWSER_LIBS.map((n) => `lib/${n}`), "site/app.mjs", "site/live.mjs", "site/report.mjs", "site/map.mjs"]) {
    const src = readFileSync(new URL(`../${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const out = stripCommentLines(src).split("\n");
    const kept = new Set(out);
    let inBlock = false;
    for (const line of src.split("\n")) {
      const t = line.trim();
      if (kept.has(line) || kept.has(line.trimStart())) continue;
      const ok = inBlock || t === "" || t.startsWith("//") || t.startsWith("/*");
      assert.ok(ok, `${name}: removed a line that is not a comment: ${line}`);
      if (t.startsWith("/*") && !t.includes("*/")) inBlock = true;
      if (inBlock && t.includes("*/")) inBlock = false;
    }
  }
});

// esbuild from tools/minify, as the build uses it; CI installs it, a desk may not have it.
let esbuild = null;
try { esbuild = createRequire(new URL("../tools/minify/package.json", import.meta.url))("esbuild"); } catch { /* not installed */ }
const minified = (text) => esbuild.transformSync(text, { loader: "js", format: "esm", minify: true, charset: "utf8", legalComments: "none" }).code;

test("stripped modules load and render the same pages", () => sameRender(stripCommentLines));

test("stripped and minified modules load and render the same pages", { skip: !esbuild && !process.env.CI && "esbuild is not installed in tools/minify" }, () => {
  assert.ok(esbuild, "CI installs esbuild in tools/minify");
  return sameRender((text) => minified(stripCommentLines(text)));
});

async function sameRender(transform) {
  const dir = mkdtempSync(join(tmpdir(), "strip-"));
  try {
    for (const n of BROWSER_LIBS) {
      mkdirSync(dirname(join(dir, n)), { recursive: true });
      writeFileSync(join(dir, n), transform(lib(n)));
    }
    const vmA = await import("../lib/view-model.mjs");
    const vA = await import("../lib/views.mjs");
    const vmB = await import(pathToFileURL(join(dir, "view-model.mjs")).href);
    const vB = await import(pathToFileURL(join(dir, "views.mjs")).href);
    const fixA = (await import("../lib/report-form.mjs")).fixView;
    const fixB = (await import(pathToFileURL(join(dir, "report-form.mjs")).href)).fixView;
    for (const n of BROWSER_LIBS) await import(pathToFileURL(join(dir, n)).href);

    const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
    const config = JSON.parse(readFileSync(new URL("../data/edition.json", import.meta.url), "utf8"));
    const filters = { city: null, tags: [], showPast: false };
    const render = (vm, v, fixView) => {
      const rows = vm.paradeRows(data, "2027", "2026-12-09");
      const pages = [v.listView({ rows, cities: vm.cityList(rows), tags: vm.tagList(rows), filters, year: 2027, config })];
      for (const d of [...new Set(rows.map((r) => r.date))]) pages.push(v.dayView({ day: vm.dayInfo(rows, d), config }));
      for (const row of rows) {
        const file = readdirSync(new URL("../data/routes/", import.meta.url)).find((f) => f === `${row.routeGroup}.geojson`);
        const feature = file ? JSON.parse(readFileSync(new URL(`../data/routes/${file}`, import.meta.url), "utf8")) : null;
        pages.push(v.paradeView({ row, routeInfo: vm.routeInfo(row, feature, "2027"), config, spot: null }));
        pages.push(fixView({ row, config }));
      }
      pages.push(v.aboutView({ config, build: { version: "x", builtIso: "2026-12-09T00:00:00.000Z" }, counts: { parades: rows.length } , year: 2027 }));
      return pages;
    };
    assert.deepEqual(render(vmB, vB, fixB), render(vmA, vA, fixA));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("indents and blank lines go outside templates; a template keeps its own", () => {
  const src = "function f() {\n\n  if (x) {\n    return `a\n    b`;\n  }\n}\n";
  assert.equal(stripCommentLines(src), "function f() {\nif (x) {\nreturn `a\n    b`;\n}\n}\n");
});
