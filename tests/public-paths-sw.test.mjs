import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { planBuild } from "../lib/build-site.mjs";
import { makeWorld, startWorker } from "./helpers/sw-world.mjs";

test("offline navigation to a parade opens the cached root shell", async () => {
  const inputs = readBuildInputs(fileURLToPath(new URL("..", import.meta.url)), { flags: { events: false } });
  const plan = planBuild({
    ...inputs, builtIso: "2026-12-11T12:00:00.000Z",
    pageFiles: () => ({ "p/x/index.html": "page" }),
    feedFiles: () => ({ "feed/v1/regions.json": "[]" }),
    previewFiles: { "og/p/x.png": Buffer.from([1]) },
  });
  const world = makeWorld();
  world.deploy(plan);
  const sw = startWorker(world, plan.files.get("sw.js"));
  await sw.install();
  await sw.activate();
  for (const path of ["p/x/index.html", "feed/v1/regions.json", "og/p/x.png"]) {
    assert.ok(plan.files.has(path), path);
    assert.ok(!world.asked.includes(path), path);
  }
  world.signal = false;
  assert.equal(await sw.get("p/x/", { mode: "navigate" }), plan.files.get("index.html"));
});
