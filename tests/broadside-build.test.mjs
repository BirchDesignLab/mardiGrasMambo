import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { readFlagList, resolveFlags } from "../lib/flags.mjs";

const names = readFlagList(JSON.parse(readFileSync("data/flags.json", "utf8")));
const inputs = readBuildInputs(".");
const build = (mode) => planBuild({ ...inputs, flags: resolveFlags(names, mode), builtIso: "2026-12-16T12:00:00Z" }).files;
const slugs = [...new Set(inputs.model.events.map((e) => e.region))]
  .map((id) => inputs.model.regions[id].path);

test("the eight regions with runs this season each get a print page when broadside is on", () => {
  assert.equal(slugs.length, 8);
  const files = build("all");
  for (const slug of slugs) {
    const page = files.get(`print/${slug}/index.html`);
    assert.ok(page, slug);
    assert.match(page, /Print with your browser/);
  }
  assert.ok(files.get("print/mississippi/coast/index.html").includes('id="biloxi"'));
});

test("with broadside off, no print page is written", () => {
  assert.ok(![...build("none").keys()].some((p) => p.startsWith("print/")));
  const only = planBuild({ ...inputs, flags: { ...resolveFlags(names, "none"), broadside: true }, builtIso: "2026-12-16T12:00:00Z" }).files;
  assert.ok([...only.keys()].some((p) => p === "print/mississippi/coast/index.html"));
});

test("print pages are not saved on the phone", () => {
  const manifest = JSON.parse(build("all").get("build.json"));
  const saved = Object.values(manifest.packs).flatMap((p) => p.files.map((f) => f[0]));
  assert.ok(!saved.some((p) => p.startsWith("print/")));
});
