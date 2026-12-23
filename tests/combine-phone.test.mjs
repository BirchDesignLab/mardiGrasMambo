import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { CORE_BUDGET_KB } from "../scripts/ci/budget-lib.mjs";
import { combinePhone } from "../lib/combine-phone.mjs";
import { FEATURE_PACKS } from "../lib/packs.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";

const enabled = Object.fromEntries(Object.keys(FEATURE_PACKS).map(name => [name, true]));

test("without the build tool the modules go out as they are", async () => {
  for (const flags of [{}, enabled]) assert.equal(await combinePhone(null, { flags }), null);
});

const requireTool = createRequire(new URL("../tools/minify/package.json", import.meta.url));
let tool;
try { tool = requireTool("esbuild"); } catch (err) {
  if (err.code !== "MODULE_NOT_FOUND") throw err;
}

test("the combined app leaves map and admin at their own addresses, and lends admin the modules they share",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const inputs = {
      flags: enabled,
      siteFiles: {
        "app.mjs": `import { on } from "./lib/flags.mjs";
          export const open = () => on ? import("./feature.mjs") : import("./map.mjs");
          export const edit = () => import("./admin/app.mjs");`,
        "feature.mjs": 'export { label } from "./lib/report.mjs";',
        "admin.mjs": 'import { on } from "../lib/flags.mjs"; import { own } from "./lib/admin.mjs"; export const seen = on + own;',
      },
      libFiles: { "flags.mjs": 'export let on = "on"; export const off = () => { on = ""; };', "report.mjs": 'export const label = "label";' },
    };
    const { modules, code, borrowers, redirect } = await combinePhone(tool, inputs);
    assert.deepEqual(modules, new Set(["app.mjs", "feature.mjs", "lib/flags.mjs", "lib/report.mjs"]));
    for (const path of ["./map.mjs", "./admin/app.mjs"]) assert.ok(code.includes(path), path);
    for (const path of ["./feature.mjs", "./lib/"]) assert.ok(!code.includes(path), path);
    assert.deepEqual(borrowers, ["admin/app.mjs"]);
    const admin = redirect("admin/app.mjs", inputs.siteFiles["admin.mjs"]);
    const [, lent] = /import \{ (\w+) as on \} from "\.\.\/app\.mjs"/.exec(admin);
    assert.equal((await import("data:text/javascript," + encodeURIComponent(code)))[lent], "on");
    assert.ok(admin.includes('"./lib/admin.mjs"'), "its own modules stay its own");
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

test("a switched-on feature is named directly, with no wrapper, and still opens as a promise",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const inputs = {
      siteFiles: {
        "app.mjs": `import { label } from "./lib/shared.mjs"; export const page = label;
          export const open = () => import("./block.mjs").then((m) => m.show()).catch((e) => "kept to itself: " + e.message);`,
        "block.mjs": `import { label } from "./lib/shared.mjs"; import { spot } from "./lib/block.mjs"; export const show = () => { if (label) throw new Error(label + spot); };`,
      },
      libFiles: { "shared.mjs": 'export const label = "shared ";', "block.mjs": 'export const spot = "spot";' },
    };
    const { code, modules } = await combinePhone(tool, { ...inputs, flags: enabled });
    assert.ok(modules.has("block.mjs"));
    assert.ok(!code.includes("import("));
    assert.match(code, /Promise\.resolve\(/);
    const app = await import("data:text/javascript," + encodeURIComponent(code));
    assert.equal(app.page, "shared ");
    assert.equal(await app.open(), "kept to itself: shared spot", "a feature that fails as it opens fails alone");
    const off = await combinePhone(tool, { ...inputs, flags: { ...enabled, "my-block": false } });
    assert.match(off.code, /import\("\.\/block\.mjs"\)/, "switched off, it is still its own file");
  });

test("every feature module loads with no browser at all, so its top level cannot fail on a phone only", async () => {
  for (const name of ["window", "document", "localStorage", "location"]) assert.equal(typeof globalThis[name], "undefined", name);
  for (const path of Object.values(FEATURE_PACKS).flat()) {
    const at = path.startsWith("lib/") ? `../${path}` : `../site/${path}`;
    const text = readFileSync(new URL(at, import.meta.url), "utf8");
    assert.doesNotMatch(text, /^(?:if|for|while|try|switch|await|throw)\b/m, `${path}: only definitions at the top level`);
    assert.doesNotMatch(text, /^[\w.]+\(/m, `${path}: nothing is called at the top level`);
  }
  // The site's own modules import "./lib/x.mjs", which sits beside site/ in the repo. In a process of its own, with
  // every read of a browser name an error.
  const load = `import { registerHooks } from "node:module";
    registerHooks({ resolve: (s, c, next) => next(c.parentURL?.includes("/site/") && s.startsWith("./lib/") ? "." + s : s, c) });
    for (const name of ["window", "document", "location", "localStorage", "navigator"]) Object.defineProperty(globalThis, name, { configurable: true, get() { throw new Error("read " + name); } });
    for (const url of ${JSON.stringify(Object.values(FEATURE_PACKS).flat().map((p) => new URL(p.startsWith("lib/") ? `../${p}` : `../site/${p}`, import.meta.url).href))}) await import(url);`;
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", load], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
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

test("no features, one at a time, five and all go out as one file and fit the offline budget, and each off feature keeps its pack",
  { skip: !tool && "The optional build tool is absent" }, async () => {
    const minifyJs = (text, path) => tool.transformSync(text, { loader: "js", format: path.endsWith(".mjs") ? "esm" : undefined, minify: true, treeShaking: path.endsWith(".mjs"), charset: "utf8", legalComments: "none" }).code;
    const base = readBuildInputs(".");
    const names = Object.keys(FEATURE_PACKS);
    for (const on of [[], ...names.map((n) => [n]), names.slice(1), names]) {
      const inputs = { ...base, flags: Object.fromEntries(names.map((f) => [f, on.includes(f)])) };
      const { files } = planBuild({ ...inputs, combined: await combinePhone(tool, inputs), minifyJs, builtIso: "2026-12-22T12:00:00Z" });
      const { packs } = JSON.parse(files.get("build.json"));
      assert.deepEqual(packs.core.files.map(([p]) => p).filter((p) => p.endsWith(".mjs")), ["app.mjs"], String(on));
      assert.ok(!files.get("app.mjs").includes("/v1/admin/"), "no visitor carries the admin calls");
      assert.match(files.get("admin/app.mjs"), /from"\.\.\/app\.mjs"/, "the admin screen shares the page's modules");
      assert.ok(!/lib\/(flags|report)\.mjs/.test(files.get("admin/app.mjs")));
      for (const f of names) assert.deepEqual(packs["feature:" + f]?.files.map(([p]) => p), on.includes(f) ? undefined : [...FEATURE_PACKS[f]].sort(), `${on}: ${f}`);
      const kb = (id) => packs[id].files.reduce((n, [p]) => n + gzipSync(files.get(p), { level: 9 }).length, 0) / 1024;
      const size = kb("core") + Math.max(...Object.keys(packs).filter((id) => id.startsWith("region:")).map(kb));
      assert.ok(size <= CORE_BUDGET_KB, `${on}: ${size.toFixed(1)} KB`);
    }
  });
