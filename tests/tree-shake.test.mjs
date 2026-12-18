import { test } from "node:test";
import assert from "node:assert/strict";
import { coreImportsOutside, dropExports, strandedExports, unusedExports } from "../lib/tree-shake.mjs";

const files = new Map([
  ["app.mjs", `import { a, b as bee } from "./lib/x.mjs";\nimport * as all from "./lib/whole.mjs";\nconst m = await import("./lib/late.mjs");\nexport { c } from "./lib/y.mjs";`],
  ["lib/x.mjs", `export function a() { return helper(); }\nexport const b = 1;\nexport async function helper() {}\nexport class Gone {}\nexport let left = 2;`],
  ["lib/y.mjs", `export const c = 3;\nexport const d = 4;`],
  ["lib/whole.mjs", `export const w = 1;`],
  ["lib/late.mjs", `export const l = 1;`],
  ["admin/app.mjs", `import { d } from "./lib/y.mjs";`],
  ["admin/lib/y.mjs", `export const c = 3;\nexport const d = 4;`],
]);

test("unusedExports: names no phone file imports, resolved by path; a module read whole keeps all", () => {
  const out = unusedExports(files, ["lib/x.mjs", "lib/y.mjs", "lib/whole.mjs", "lib/late.mjs", "admin/lib/y.mjs", "lib/missing.mjs"]);
  assert.deepEqual(Object.fromEntries(out), { "lib/x.mjs": ["helper", "Gone", "left"], "lib/y.mjs": ["d"], "admin/lib/y.mjs": ["c"] });
});

test("dropExports: only the named declarations lose export; the code stays", () => {
  assert.equal(dropExports(files.get("lib/x.mjs"), ["helper", "Gone"]),
    `export function a() { return helper(); }\nexport const b = 1;\nasync function helper() {}\nclass Gone {}\nexport let left = 2;`);
});

const pack = (p) => (p === "map.mjs" ? "mapcode" : p.startsWith("admin/") ? "admin" : p === "lib/feat.mjs" ? "feature:f" : "core");

test("coreImportsOutside: a core file's static import of a file in another pack is listed; dynamic imports and bare names are not", () => {
  const code = new Map([
    ["app.mjs", `import { m } from "./map.mjs";\nimport "./admin/app.mjs";\nimport { ok } from "./lib/a.mjs";\nconst late = await import("./map.mjs");`],
    ["lib/a.mjs", `import * as all from "../map.mjs";\nexport { z } from "./feat.mjs";\nimport { ok } from "./b.mjs";\nimport x from "vendor-thing";`],
    ["lib/b.mjs", `export const ok = 1;\nconst s = { from: "./map.mjs" };`],
    ["lib/feat.mjs", `import { m } from "../map.mjs";`],
    ["map.mjs", `import { ok } from "./lib/b.mjs";`],
    ["admin/app.mjs", `import { ok } from "../lib/b.mjs";`],
  ]);
  assert.deepEqual(coreImportsOutside(code, pack), [
    { from: "app.mjs", imports: "map.mjs", pack: "mapcode" },
    { from: "app.mjs", imports: "admin/app.mjs", pack: "admin" },
    { from: "lib/a.mjs", imports: "map.mjs", pack: "mapcode" },
    { from: "lib/a.mjs", imports: "lib/feat.mjs", pack: "feature:f" },
  ]);
  assert.deepEqual(coreImportsOutside(new Map([["lib/b.mjs", `export const ok = 1;`]]), pack), []);
});

test("stranded: an export of a core module that only map or admin files import, and its own module does not use", () => {
  const code = new Map([
    ["lib/m.mjs", `export function draw() { return 1; }\nexport function both() { return draw(); }\nexport const own = 1;\nexport const shared = 2;\nexport const nobody = 3;\nexport const whole = 4;\nexport const useOwn = own + 1;
export const mapOnly = 5;`],
    ["lib/feat.mjs", `export const f = 1;`],
    ["lib/w.mjs", `export const x = 1;`],
    ["map.mjs", `import { draw, own, shared, useOwn, mapOnly } from "./lib/m.mjs";\nimport { f } from "./lib/feat.mjs";\nimport { x } from "./lib/w.mjs";`],
    ["admin/app.mjs", `import { shared } from "../lib/m.mjs";\nimport { both } from "../lib/m.mjs";`],
    ["app.mjs", `import { shared, useOwn } from "./lib/m.mjs";\nimport * as w from "./lib/w.mjs";`],
  ]);
  assert.deepEqual(Object.fromEntries(strandedExports(code, pack)), { "lib/m.mjs": ["both", "mapOnly"] });
});

test("coreImportsOutside: site-root paths and query or fragment suffixes are resolved to the file; bare names stay out", () => {
  const code = new Map([
    ["app.mjs", `import "/map.mjs";\nimport "./map.mjs?v=1";\nimport { a } from "./map.mjs#top";\nexport * from "/lib/feat.mjs?x=1";\nimport "//cdn.example/map.mjs";\nimport "https://example.test/map.mjs";\nimport "lib-thing";`],
  ]);
  assert.deepEqual(coreImportsOutside(code, pack), [
    { from: "app.mjs", imports: "map.mjs", pack: "mapcode" },
    { from: "app.mjs", imports: "map.mjs", pack: "mapcode" },
    { from: "app.mjs", imports: "map.mjs", pack: "mapcode" },
    { from: "app.mjs", imports: "lib/feat.mjs", pack: "feature:f" },
  ]);
});

test("coreImportsOutside: comments between tokens are skipped; imports written inside strings, templates, comments and regexes are not imports", () => {
  const found = (src) => coreImportsOutside(new Map([["app.mjs", src]]), pack).map((o) => o.imports);
  assert.deepEqual(found(`import /* optional */ "./map.mjs";`), ["map.mjs"]);
  assert.deepEqual(found(`import {\n  a, // first\n  b /* second */ } from /* where */ "./map.mjs";`), ["map.mjs"]);
  assert.deepEqual(found(`export /* all */ * from "./map.mjs";`), ["map.mjs"]);
  assert.deepEqual(found(`export * as ns from "./map.mjs";`), ["map.mjs"]);
  assert.deepEqual(found(`export { a as b } from "./map.mjs";`), ["map.mjs"]);
  assert.deepEqual(found(`import a, { b } from "./map.mjs";\nimport c, * as d from "./admin/app.mjs";`), ["map.mjs", "admin/app.mjs"]);
  assert.deepEqual(found(`const example = 'import "./map.mjs";';`), []);
  assert.deepEqual(found("const t = `import \"./map.mjs\"; ${1 + 2}`;"), []);
  assert.deepEqual(found(`const d = "say \\" import './map.mjs'";`), []);
  assert.deepEqual(found(`// import "./map.mjs";\n/* import "./map.mjs"; */\nconst r = /import "x"/.test(s) / 2;`), []);
  assert.deepEqual(found(`const o = { import: 1 }; o.import("./map.mjs"); const late = () => import("./map.mjs");`), []);
  assert.deepEqual(found(`const t = \`\${import("./map.mjs")}\`;\nimport "./map.mjs";`), ["map.mjs"]);
});

const stranded = (code) => Object.fromEntries(strandedExports(new Map(Object.entries(code)), pack));

test("stranded: a literal or comment that repeats the name is not a use; a genuine read, spread or shorthand is", () => {
  const map = `import { badge, read, sp, sh, tpl, keyOnly, prop } from "./lib/m.mjs";`;
  assert.deepEqual(stranded({
    "lib/m.mjs": `export const badge = "badge";\nexport const read = 1;\nconst x = read + 1;\nexport const sp = [];\nconst y = [...sp];\nexport const sh = 1;\nconst z = { sh };\nexport const tpl = 1;\nconst w = \`\${tpl}\`;\nexport const keyOnly = 1;\nconst k = { keyOnly: 2 };\nexport const prop = 1;\nconst q = o.prop; // prop`,
    "map.mjs": map,
  }), { "lib/m.mjs": ["badge", "keyOnly", "prop"] });
});

test("stranded: a dollar-prefixed name is compared as a whole identifier", () => {
  assert.deepEqual(stranded({
    "lib/m.mjs": `export const $price = 1;\nexport const coreValue = $price + 1;\nexport const $only = 2;`,
    "map.mjs": `import { $price, $only } from "./lib/m.mjs";`,
    "app.mjs": `import { coreValue } from "./lib/m.mjs";`,
  }), { "lib/m.mjs": ["$only"] });
});

test("stranded: star re-exports count as consumers of every name; export lists and aliases declare names", () => {
  // A core star re-export keeps the name out; a map-only star re-export leaves it in.
  assert.deepEqual(stranded({
    "lib/m.mjs": `export const badge = 1;`,
    "lib/all.mjs": `export * from "./m.mjs";`,
    "map.mjs": `import { badge } from "./lib/m.mjs";`,
  }), {});
  assert.deepEqual(stranded({
    "lib/m.mjs": `export const badge = 1;`,
    "map.mjs": `export * from "./lib/m.mjs";`,
  }), { "lib/m.mjs": ["badge"] });
  assert.deepEqual(stranded({
    "lib/m.mjs": `export const badge = 1;`,
    "map.mjs": `export * as everything from "./lib/m.mjs";`,
  }), { "lib/m.mjs": ["badge"] });
  // An export list, with and without an alias, and a local use of the listed name.
  assert.deepEqual(stranded({
    "lib/m.mjs": `const badge = 1;\nconst used = 2;\nconst other = used + 1;\nconst renamed = 3;\nexport { badge, used, renamed as shown };\nexport { other };`,
    "map.mjs": `import { badge, used, shown } from "./lib/m.mjs";`,
    "app.mjs": `import { other } from "./lib/m.mjs";`,
  }), { "lib/m.mjs": ["badge", "shown"] });
  // A named re-export of a core file's name by the map counts the map as its consumer.
  assert.deepEqual(stranded({
    "lib/m.mjs": `export const badge = 1;`,
    "map.mjs": `export { badge as b } from "./lib/m.mjs";`,
  }), { "lib/m.mjs": ["badge"] });
});
