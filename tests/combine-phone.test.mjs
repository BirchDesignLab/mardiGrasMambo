import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { CORE_BUDGET_KB } from "../scripts/ci/budget-lib.mjs";
import { anyFeature, combinePhone } from "../lib/combine-phone.mjs";
import { FEATURE_PACKS } from "../lib/packs.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";

const enabled = Object.fromEntries(Object.keys(FEATURE_PACKS).map(name => [name, true]));

test("any feature on combines the modules; none, or only flags with no modules, leaves them separate", async () => {
  for (const flags of [{}, { "preview-note": true, embed: true, events: true }]) {
    assert.equal(anyFeature(flags), false);
    assert.equal(await combinePhone({}, { flags }), null);
  }
  for (const flag of Object.keys(enabled)) assert.equal(anyFeature({ [flag]: true }), true, flag);
  assert.equal(await combinePhone(null, { flags: enabled }), null);
});

const requireTool = createRequire(new URL("../tools/minify/package.json", import.meta.url));
let tool;
try { tool = requireTool("esbuild"); } catch (err) {
  if (err.code !== "MODULE_NOT_FOUND") throw err;
}

test("the combined app leaves map, admin and their shared imports at the original addresses",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const inputs = {
      flags: enabled,
      siteFiles: {
        "app.mjs": `import { on } from "./lib/flags.mjs";
          export const open = () => on ? import("./feature.mjs") : import("./map.mjs");
          export const edit = () => import("./admin/app.mjs");`,
        "feature.mjs": 'export { label } from "./lib/report.mjs";',
      },
      libFiles: {},
    };
    const { modules, code } = await combinePhone(tool, inputs);
    assert.deepEqual(modules, new Set(["app.mjs", "feature.mjs"]));
    for (const path of ["./map.mjs", "./admin/app.mjs", "./lib/flags.mjs", "./lib/report.mjs"]) {
      assert.ok(code.includes(path), path);
    }
    assert.ok(!code.includes("./feature.mjs"));
  });

test("optional module failures are local and initialization remains lazy and shared",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const { code } = await combinePhone(tool, {
      flags: enabled, libFiles: {},
      siteFiles: {
        "app.mjs": `export const optional = () => import("./feature.mjs").catch(() => "fallback");
          export { reads } from "./state.mjs";`,
        "state.mjs": "export let reads = 0; export function start() { reads++; }",
        "feature.mjs": 'import { start } from "./state.mjs"; start(); throw Error("unavailable");',
      },
    });
    const app = await import("data:text/javascript," + encodeURIComponent(code));
    assert.equal(app.reads, 0);
    assert.equal(await app.optional(), "fallback");
    assert.equal(app.reads, 1);
  });

test("a switched-off feature stays out of the combined file, shares its one copy of state, and works when loaded",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const block = `import { label } from "./lib/block.mjs"; import { add as more, reads } from "./lib/state.mjs"; more(); globalThis.blockSaw = label + reads;`;
    const lib = `import { reads as seen } from "./state.mjs"; export const label = "ONLY-IN-BLOCK" + seen + ":";`;
    const { code, off, redirect, modules } = await combinePhone(tool, {
      flags: { ...enabled, "my-block": false },
      siteFiles: {
        "app.mjs": `import { add } from "./lib/state.mjs"; add(); globalThis.openBlock = () => import("./block.mjs");`,
        "block.mjs": block,
      },
      libFiles: { "state.mjs": "export let reads = 0; export function add() { reads++; }", "block.mjs": lib },
    });
    assert.deepEqual(off, ["block.mjs", "lib/block.mjs"]);
    assert.ok(!code.includes("ONLY-IN-BLOCK"));
    assert.deepEqual(modules, new Set(["app.mjs", "lib/state.mjs"]));
    const dir = mkdtempSync(join(tmpdir(), "combine-"));
    try {
      mkdirSync(join(dir, "lib"));
      writeFileSync(join(dir, "app.mjs"), code);
      writeFileSync(join(dir, "block.mjs"), redirect("block.mjs", block));
      writeFileSync(join(dir, "lib", "block.mjs"), redirect("lib/block.mjs", lib));
      await import(pathToFileURL(join(dir, "app.mjs")));
      await globalThis.openBlock();
      assert.equal(globalThis.blockSaw, "ONLY-IN-BLOCK1:2", "the page's count, then one more: one copy");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      delete globalThis.openBlock;
      delete globalThis.blockSaw;
    }
    for (const text of ['import * as s from "./lib/state.mjs";', 'const s = import("./lib/state.mjs");']) {
      assert.throws(() => redirect("block.mjs", text), /cannot redirect/);
    }
  });

test("features on one at a time, five and all fit the offline budget, and each off feature keeps its pack",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const minifyJs = (text, path) => tool.transformSync(text, { loader: "js", format: path.endsWith(".mjs") ? "esm" : undefined, minify: true, treeShaking: path.endsWith(".mjs"), charset: "utf8", legalComments: "none" }).code;
    const base = readBuildInputs(".");
    const names = Object.keys(FEATURE_PACKS);
    for (const on of [...names.map((n) => [n]), names.slice(1), names]) {
      const inputs = { ...base, flags: Object.fromEntries(names.map((f) => [f, on.includes(f)])) };
      const { files } = planBuild({ ...inputs, combined: await combinePhone(tool, inputs), minifyJs, builtIso: "2026-12-22T12:00:00Z" });
      const { packs } = JSON.parse(files.get("build.json"));
      for (const f of names) assert.deepEqual(packs["feature:" + f]?.files.map(([p]) => p), on.includes(f) ? undefined : [...FEATURE_PACKS[f]].sort(), `${on}: ${f}`);
      const kb = (id) => packs[id].files.reduce((n, [p]) => n + gzipSync(files.get(p), { level: 9 }).length, 0) / 1024;
      const size = kb("core") + Math.max(...Object.keys(packs).filter((id) => id.startsWith("region:")).map(kb));
      assert.ok(size <= CORE_BUDGET_KB, `${on}: ${size.toFixed(1)} KB`);
    }
  });
