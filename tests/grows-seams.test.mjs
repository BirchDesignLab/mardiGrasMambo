import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { readFlagList, resolveFlags } from "../lib/flags.mjs";
import { packOf, UNCACHED } from "../lib/packs.mjs";

const flags = JSON.parse(readFileSync("data/flags.json", "utf8"));
const names = readFlagList(flags);
const inputs = readBuildInputs(".");
const build = (mode) => planBuild({ ...inputs, flags: resolveFlags(names, mode), builtIso: "2026-12-01T00:00:00Z" }).files;
const policy = (files) => files.get("_headers").match(/Content-Security-Policy: (.*)/)[1];

test("seven new flags have descriptions and default off", () => {
  for (const name of ["my-block", "broadside", "weather", "near-here", "changes", "embed", "display"]) {
    assert.match(flags.flags[name], /^.+\.$/);
    assert.equal(resolveFlags(names, "none")[name], false);
  }
  assert.ok(!names.includes("push"));
});

test("feature pages and modules are gated and outside the core", () => {
  const none = build("none");
  const all = build("all");
  assert.ok(![...none.keys()].some((p) => /^(print|changes|embed|near)\//.test(p)));
  assert.ok(!none.get("_headers").includes("/embed/*"));
  assert.equal(policy(all), policy(none));
  assert.match(all.get("near/index.html"), /<title>Parades near this spot<\/title>/);
  assert.match(all.get("near/index.html"), /name="robots" content="noindex"/);
  assert.ok(all.has("embed/weekend.mjs"));
  assert.ok(![...all.keys()].some((p) => /^(print|changes|embed)\/.*\.html$/.test(p)));
  const { packs } = JSON.parse(all.get("build.json"));
  for (const [file, flag] of Object.entries({ block: "my-block", near: "near-here", display: "display", weather: "weather" })) {
    for (const prefix of ["", "lib/"]) {
      const path = prefix + file + ".mjs";
      assert.ok(!none.has(path));
      assert.ok(packs["feature:" + flag].files.some(([p]) => p === path));
    }
  }
  for (const dir of ["print", "changes", "embed"]) assert.equal(packOf(dir + "/town/index.html"), UNCACHED);
});

test("a single flag copies its own code and rejects unavailable imports", () => {
  const files = build("near-here");
  assert.ok(files.has("near/index.html") && files.has("near.mjs") && files.has("lib/near.mjs"));
  for (const path of ["weather.mjs", "block.mjs", "display.mjs", "embed/weekend.mjs"]) assert.ok(!files.has(path));
  assert.ok(!files.get("_headers").includes("/embed/*"));
  assert.throws(() => planBuild({
    ...inputs, builtIso: "2026-12-01T00:00:00Z", flags: resolveFlags(names, "near-here"),
    siteFiles: { ...inputs.siteFiles, "near.mjs": 'import "./weather.mjs";' },
  }), /browser does not get/);
});

test("the embed detaches the earlier policy before setting exactly one replacement", () => {
  const all = build("all");
  let matching = false;
  const policies = [];
  for (const line of all.get("_headers").split(/\r?\n/)) {
    if (line.startsWith("/")) matching = line === "/*" || line === "/embed/*";
    if (!matching) continue;
    if (line.trim() === "! Content-Security-Policy") policies.length = 0;
    if (line.trim().startsWith("Content-Security-Policy: ")) policies.push(line.trim().split(": ").slice(1).join(": "));
  }
  assert.equal(policies.length, 1);
  assert.match(policies[0], /frame-ancestors https:/);
  assert.doesNotMatch(policies[0], /worker-src|manifest-src/);
  assert.equal(policies[0].match(/connect-src[^;]*/)[0], policy(all).match(/connect-src[^;]*/)[0]);
});
