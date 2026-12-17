import test from "node:test";
import assert from "node:assert/strict";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { changesFiles } from "../lib/changes.mjs";
import * as sample from "./fixtures/changes/sample.mjs";

test("only the changes build writes a script-free comparison per region", () => {
  const inputs = readBuildInputs(".");
  const build = changes => planBuild({ ...inputs, flags: { changes, events: false }, builtIso: "2026-12-16T12:00:00Z" }).files;
  assert.ok(![...build(false).keys()].some(k => k.startsWith("changes/")));
  const files = build(true);
  for (const { path: slug } of Object.values(inputs.model.regions)) {
    const html = files.get(`changes/${slug}/index.html`);
    assert.match(html, /What changed for the .* season in/);
    assert.match(html, /Routes that moved.*Dates off their usual day.*New this season.*Not rolling this season/s);
    assert.match(html, /Check the source on the day\./);
    assert.ok(html.includes(`href="/${slug}/"`));
    assert.ok(html.includes('href="../../../app.css"'), "three folders down: changes/<state>/<region>/");
    assert.doesNotMatch(html, /<script/);
  }
});

test("kept lines, dates and sources, and honest empty sections", () => {
  const page = input => changesFiles(input)["changes/coast/index.html"];
  const html = page(sample);
  assert.match(html, /2026.*2027.*<svg/s);
  assert.match(html, /Expected.*Jan 1, 2027.*Jan 2, 2027.*Town &amp; Port.*Checked Wed, Dec 2, 2026/s);
  const empty = page({ ...sample, history: {}, events: [sample.series("usual", { date: "2027-01-02" })] });
  assert.equal(empty.match(/Nothing found\./g).length, 4);
  assert.match(empty, /No earlier line kept for 1 route\./);
});
