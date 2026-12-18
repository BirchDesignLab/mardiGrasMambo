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
