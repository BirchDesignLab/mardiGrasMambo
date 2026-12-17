import { test } from "node:test";
import assert from "node:assert/strict";
import { dropExports, unusedExports } from "../lib/tree-shake.mjs";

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
