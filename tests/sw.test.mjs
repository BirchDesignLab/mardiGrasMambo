import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ADMIN_LIBS, BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { flat } from "../lib/data-files.mjs";
import { edition, model, region, run, series } from "./fixtures/build.mjs";
import { makeWorld, startWorker } from "./helpers/sw-world.mjs";

// The service worker against real builds of a small site: two regions (r1, r2), two route groups
// (g1 for p1 in r1, g2 for p2 in r2) with map bytes, the map library and the admin screen.
const SW = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
const sha = (body) => createHash("sha256").update(body).digest("hex");
const sha32 = (body) => sha(body).slice(0, 32);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// Resolves once `world.asked` holds `path` (the helper world pushes before it awaits the hold, so the
// request is then open). Wraps the push of that same array; a timeout is only a safety net.
function askedFor(world, path, ms = 30_000) {
  const asked = world.asked;
  if (asked.includes(path)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const push = asked.push;
    const done = () => { clearTimeout(timer); delete asked.push; };
    const timer = setTimeout(() => { done(); reject(new Error(`never asked for ${path} within ${ms} ms`)); }, ms);
    asked.push = function (...paths) {
      const n = push.apply(this, paths);
      if (paths.includes(path)) { done(); resolve(); }
      return n;
    };
  });
}

const line = (group, lat) => ({
  type: "Feature",
  properties: { group, town: "A", year: 2026, review: "unreviewed", directionKnown: true, lengthMiles: 0.6, legs: [{ along: "A Street", to: "B Street", lengthMiles: 0.6 }] },
  geometry: { type: "LineString", coordinates: [[-88.9, lat], [-88.89, lat]] },
});
const parade = (id, regionId, group, time = "12:00") => series({
  id, name: id.toUpperCase(), region: regionId, place: "A", counties: ["X"], usualTime: null,
  route: { status: "text", group, note: "" }, seasons: { 2027: { runs: [run({ date: "2027-02-06", time })] } },
});

// `change` edits { events, mapPacks } before the build.
function version(change = () => {}) {
  const spec = {
    events: [parade("p1", "r1", "g1"), parade("p2", "r2", "g2")],
    mapPacks: { g1: Buffer.from("map g1"), g2: Buffer.from("map g2") },
  };
  change(spec);
  return planBuild({
    siteFiles: {
      "index.html": "<!doctype html><title>{{name}}</title><p>{{tagline}}</p>",
      "app.css": "body{margin:0}", "app.mjs": "export {};\n", "map.mjs": "export const map = 1;\n", "admin.mjs": "export const admin = 1;\n",
      "icon.svg": "<svg/>", "sw.js": SW, "manifest.webmanifest": "{}",
    },
    libFiles: Object.fromEntries([...BROWSER_LIBS, ...ADMIN_LIBS].map((n) => [n, "export {};\n"])),
    model: flat(model({
      regions: [region({ id: "r1", name: "Region One", slug: "one", counties: ["X"] }), region({ id: "r2", name: "Region Two", slug: "two", counties: ["X"] })],
      events: spec.events,
    })),
    routeFeatures: { g1: line("g1", 30.39), g2: line("g2", 30.4) },
    edition: edition({ origin: null }),
    builtIso: "2026-12-11T12:00:00.000Z",
    mapPacks: spec.mapPacks,
    mapLibraryFiles: { "vendor/lib.mjs": "the library", "map/layers-light.json": "{}" },
  });
}

const manifestOf = (plan) => JSON.parse(plan.files.get("build.json"));
const filesOf = (plan, ids) => ids.flatMap((id) => manifestOf(plan).packs[id].files);
const pathsOf = (plan, ids) => filesOf(plan, ids).map((f) => f[0]);
const cacheOf = (plan) => `mambo-${plan.version}`;
const bodyOf = (plan, path) => Buffer.from(plan.files.get(path)).toString();
const savedSet = (world) => JSON.parse(world.text("mambo-saved", "saved.json") ?? "null");
const snapshot = (world, name) => new Map([...world.stores.get(name)].map(([p, e]) => [p, sha(e.body)]));
const mapPath = (plan, group) => pathsOf(plan, [`map:${group}`])[0];

async function installed(world, plan) {
  world.deploy(plan);
  const sw = startWorker(world, plan.files.get("sw.js"));
  await sw.install();
  await sw.activate();
  return sw;
}

async function save(sw, packs, req = "s") {
  await sw.message({ type: "save-pack", packs, req });
}

test("sw 1: first install saves the core only, every file hash-checked; a wrong core file fails it and leaves no cache", async () => {
  const a = version();
  const world = makeWorld();
  world.deploy(a);
  const sw = startWorker(world, a.files.get("sw.js"));
  await sw.install();
  const store = world.stores.get(cacheOf(a));
  assert.deepEqual([...store.keys()].sort(), [...pathsOf(a, ["core"]), "build.json"].sort());
  for (const [path, hash] of filesOf(a, ["core"])) assert.equal(sha32(store.get(path).body), hash, path);
  assert.deepEqual(savedSet(world), { packs: [], savedAt: {} });
  assert.equal(world.registration.waiting, sw);
  // build.json says which version this is, so it always comes fresh. A file may come from the browser's own
  // copy, since its hash is checked either way.
  assert.equal(world.modes.get("build.json"), "reload");
  assert.deepEqual([...new Set([...world.modes].filter(([p]) => p !== "build.json").map(([, mode]) => mode))], ["force-cache"]);
  assert.ok(world.most > 1 && world.most <= 6, `${world.most} at once`);

  const bad = makeWorld();
  bad.deploy(a);
  bad.server.set("app.css", { body: "body{margin:9}" });
  const sw2 = startWorker(bad, a.files.get("sw.js"));
  await assert.rejects(sw2.install());
  assert.deepEqual([...bad.stores.keys()], []);
  assert.equal(bad.registration.waiting, null);
});

test("sw 1a: a first install takes what the page just loaded from the browser, and asks the server when those bytes are old", async () => {
  const a = version();
  const world = makeWorld();
  world.deploy(a);
  world.browser.set("app.mjs", { body: a.files.get("app.mjs") });
  world.browser.set("app.css", { body: "body{margin:9}" });
  const sw = startWorker(world, a.files.get("sw.js"));
  await sw.install();
  assert.equal(world.asked.includes("app.mjs"), false, "not carried twice");
  assert.equal(world.modes.get("app.css"), "reload");
  for (const [path, hash] of filesOf(a, ["core"])) assert.equal(sha32(world.stores.get(cacheOf(a)).get(path).body), hash, path);
});

test("sw 1c: a file cut off twice is asked for again and the install completes; one that never comes fails it whole", async () => {
  const a = version();
  const world = makeWorld();
  world.deploy(a);
  world.cuts.set("app.css", 2);
  const sw = startWorker(world, a.files.get("sw.js"));
  await sw.install();
  assert.equal(world.asked.filter((p) => p === "app.css").length, 3);
  assert.deepEqual([...world.stores.get(cacheOf(a)).keys()].sort(), [...pathsOf(a, ["core"]), "build.json"].sort());

  const bad = makeWorld();
  bad.deploy(a);
  bad.cuts.set("app.css", 99);
  await assert.rejects(startWorker(bad, a.files.get("sw.js")).install());
  assert.equal(bad.asked.filter((p) => p === "app.css").length, 3);
  assert.deepEqual([...bad.stores.keys()], [], "nothing is left behind, not even a late write");
  assert.equal(bad.open, 0);
});

test("sw 1b: only a listed hash of exactly 32 hex matches; an empty, short or full-length one stops the install", async () => {
  const a = version();
  const good = JSON.parse(a.files.get("build.json"));
  const first = good.packs.core.files[0];
  const full = sha(a.files.get(first[0]));
  assert.equal(first[1], full.slice(0, 32));
  for (const listed of ["", full.slice(0, 8), full.slice(0, 31), full]) {
    const world = makeWorld();
    world.deploy(a);
    const bent = structuredClone(good);
    bent.packs.core.files[0][1] = listed;
    world.server.set("build.json", { body: JSON.stringify(bent) });
    const sw = startWorker(world, a.files.get("sw.js"));
    await assert.rejects(sw.install(), undefined, JSON.stringify(listed.length));
    assert.deepEqual([...world.stores.keys()], [], "nothing is left behind");
  }
});

test("sw 2: save-pack caches a pack, lists it, says progress then saved; a wrong hash saves nothing; an unknown id is refused", async () => {
  const a = version();
  const world = makeWorld();
  const sw = await installed(world, a);
  await save(sw, ["region:r1"], 1);
  for (const path of pathsOf(a, ["region:r1"])) assert.equal(world.text(cacheOf(a), path), bodyOf(a, path), path);
  assert.deepEqual(savedSet(world).packs, ["region:r1"]);
  assert.match(savedSet(world).savedAt["region:r1"], ISO);
  const said = world.page.filter((m) => m.req === 1);
  const files = filesOf(a, ["region:r1"]);
  assert.deepEqual(said.map((m) => m.type), [...files.map(() => "progress"), "saved"]);
  assert.deepEqual(said.at(-2), { type: "progress", req: 1, pack: "region:r1", done: files.length, total: files.length, bytesLeft: 0 });
  assert.deepEqual(said.at(-1), { type: "saved", req: 1, packs: ["region:r1"] });

  // r2's second file (routes.json) is wrong: its first must not stay behind.
  const r2 = pathsOf(a, ["region:r2"]);
  assert.ok(r2.length >= 2);
  world.server.set(r2.at(-1), { body: "wrong" });
  const before = savedSet(world);
  await save(sw, ["region:r2"], 2);
  assert.deepEqual(world.said("save-failed"), [{ type: "save-failed", req: 2, pack: "region:r2", reason: "hash", saved: [] }]);
  for (const path of r2) assert.equal(world.text(cacheOf(a), path), undefined, path);
  assert.deepEqual(savedSet(world), before);

  await save(sw, ["region:nowhere"], 3);
  assert.deepEqual(world.page.filter((m) => m.req === 3), [{ type: "save-failed", req: 3, pack: "region:nowhere", reason: "unknown-pack", saved: [] }]);
});

test("sw 2b: one save ask gets exactly one closing reply; a failure stops the ask and names what did save", async () => {
  const a = version();
  const world = makeWorld();
  const sw = await installed(world, a);
  world.server.set(pathsOf(a, ["region:r2"]).at(-1), { body: "wrong" });
  await save(sw, ["region:r1", "region:r2", "mapcode"], 7);
  const closing = world.page.filter((m) => m.req === 7 && m.type !== "progress");
  assert.deepEqual(closing, [{ type: "save-failed", req: 7, pack: "region:r2", reason: "hash", saved: ["region:r1"] }]);
  assert.deepEqual(savedSet(world).packs, ["region:r1"]);
  assert.ok(!world.page.some((m) => m.req === 7 && m.pack === "mapcode"), "nothing after the failure is tried");

  await save(sw, ["region:r1", "mapcode"], 8);
  assert.deepEqual(world.page.filter((m) => m.req === 8 && m.type !== "progress"), [{ type: "saved", req: 8, packs: ["region:r1", "mapcode"] }]);
});

test("sw 3: a save and the page asking for the same map file share one network request", async () => {
  const a = version();
  const world = makeWorld();
  const sw = await installed(world, a);
  const map = mapPath(a, "g1");
  const release = world.hold(map);
  const saving = save(sw, ["map:g1", "mapcode"]);
  const page = sw.get(map);
  await askedFor(world, map); // the first caller is on the network
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); // grace for the second caller to join it
  assert.equal(world.asked.filter((p) => p === map).length, 1);
  release();
  assert.equal(await page, "map g1");
  await saving;
  assert.equal(world.asked.filter((p) => p === map).length, 1);
  assert.equal(world.text(cacheOf(a), map), "map g1");
  assert.deepEqual(savedSet(world).packs, ["map:g1", "mapcode"]);
});

test("sw 4: the half-update: B changes r1 only; the map is carried; with no signal B serves r1, the map and the shell", async (t) => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1", "map:g1", "mapcode"]);
  const saved = ["core", "region:r1", "map:g1", "mapcode"];
  const old = new Set(filesOf(a, saved).map(([p, h]) => `${p} ${h}`));
  const changed = filesOf(b, saved).filter(([p, h]) => !old.has(`${p} ${h}`)).map(([p]) => p);
  assert.ok(changed.includes("data/r/r1/events.json"));
  assert.equal(mapPath(b, "g1"), mapPath(a, "g1"));

  world.deploy(b);
  world.asked.length = 0;
  const swB = startWorker(world, b.files.get("sw.js"));
  await swB.install();
  t.diagnostic(`install B with signal, requests: ${world.asked.join(", ")}`);
  assert.deepEqual([...world.asked].sort(), ["build.json", ...changed].sort());
  assert.ok(!world.asked.includes(mapPath(a, "g1")), "the map is carried, not fetched");

  world.signal = false;
  world.asked.length = 0;
  await swB.activate();
  t.diagnostic(`activate B with no signal, requests: ${world.asked.length}; caches: ${[...world.stores.keys()].join(", ")}`);
  assert.deepEqual(world.asked, []);
  assert.deepEqual([...world.stores.keys()].sort(), [cacheOf(b), "mambo-saved"].sort());
  assert.equal(await swB.get("data/r/r1/events.json"), bodyOf(b, "data/r/r1/events.json"));
  assert.notEqual(bodyOf(b, "data/r/r1/events.json"), bodyOf(a, "data/r/r1/events.json"));
  assert.equal(await swB.get(mapPath(b, "g1")), "map g1");
  assert.equal(await swB.get("", { mode: "navigate" }), bodyOf(b, "index.html"));
  for (const path of pathsOf(b, saved)) assert.equal(await swB.get(path), bodyOf(b, path), path);
  t.diagnostic(`with no signal B served ${pathsOf(b, saved).length} files from its cache, network requests: ${world.asked.length}`);
  assert.deepEqual(savedSet(world).packs, ["map:g1", "mapcode", "region:r1"]);
});

test("sw 5: a failed install leaves A untouched, and A still serves every saved file with no signal", async (t) => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1", "map:g1", "mapcode"]);
  const before = snapshot(world, cacheOf(a));
  const savedBefore = savedSet(world);

  world.deploy(b);
  world.server.set("data/r/r1/events.json", { status: 500, body: "server error" });
  const swB = startWorker(world, b.files.get("sw.js"));
  world.asked.length = 0;
  const err = await swB.install().then(() => null, (e) => e);
  t.diagnostic(`install B: ${err ? `rejected (${err.message})` : "resolved"}; requests: ${world.asked.join(", ")}`);
  assert.ok(err, "the install rejects");
  assert.equal(world.registration.waiting, null);
  assert.ok(!world.stores.has(cacheOf(b)));
  assert.deepEqual(snapshot(world, cacheOf(a)), before);
  assert.deepEqual(savedSet(world), savedBefore);
  t.diagnostic(`caches after: ${[...world.stores.keys()].join(", ")}`);

  world.signal = false;
  const paths = pathsOf(a, ["core", "region:r1", "map:g1", "mapcode"]);
  for (const path of paths) assert.equal(await swA.get(path), bodyOf(a, path), path);
  assert.equal(await swA.get("", { mode: "navigate" }), bodyOf(a, "index.html"));
  t.diagnostic(`with no signal A served all ${paths.length} saved files`);
});

test("sw 6: activate makes no request, deletes older version caches only, keeps the saved set, claims the pages", async () => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1"]);
  world.put("mambo-0123456789ab", "index.html", "a much older page");
  world.put("mambo-probe", "x", "lane probe");
  world.put("other-0123456789ab", "x", "someone else");
  world.deploy(b);
  const swB = startWorker(world, b.files.get("sw.js"));
  await swB.install();
  world.asked.length = 0;
  await swB.activate();
  assert.deepEqual(world.asked, []);
  assert.deepEqual([...world.stores.keys()].sort(), [cacheOf(b), "mambo-probe", "mambo-saved", "other-0123456789ab"].sort());
  assert.equal(swB.claimed, 1);
});

test("sw 7: a save while B waits is forwarded to B, and A keeps the pack too, so a check on A finds it", async () => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const world = makeWorld();
  const swA = await installed(world, a);
  world.deploy(b);
  const swB = startWorker(world, b.files.get("sw.js"));
  await swB.install();
  assert.equal(world.registration.waiting, swB);

  await swA.message({ type: "save-pack", packs: ["region:r2"], req: 7 });
  await world.settle();
  for (const path of pathsOf(b, ["region:r2"])) {
    assert.equal(world.text(cacheOf(b), path), bodyOf(b, path), path);
    assert.equal(world.text(cacheOf(a), path), bodyOf(a, path), `A keeps the pack too: ${path}`);
  }
  assert.deepEqual(savedSet(world).packs, ["region:r2"]);
  assert.deepEqual(world.page.filter((m) => m.req === 7).at(-1), { type: "saved", req: 7, packs: ["region:r2"] });

  // The page checks its controller, A: the pack reads as saved there, and the strip says Ready.
  world.page.length = 0;
  await swA.message({ type: "verify", packs: ["core", "region:r2"], req: 8 });
  await world.settle();
  const verified = world.page.find((m) => m.type === "verified" && m.req === 8);
  assert.equal(verified.packs["region:r2"].ok, true);
  assert.equal(verified.packs.core.ok, true);

  await swB.activate();
  for (const path of pathsOf(b, ["region:r2"])) assert.equal(await swB.get(path), bodyOf(b, path), path);
});

// A saves r2 while B is part way through its install (after B read the saved set).
async function saveDuringInstall(world, swA, b, swB) {
  const held = "data/r/r1/events.json";
  const release = world.hold(held);
  world.asked.length = 0;
  const installing = swB.install();
  await askedFor(world, held);
  await save(swA, ["region:r2"]);
  release();
  await installing;
}

test("sw 8: activation tops up a pack saved on A during B's install, or drops it and says so when A's bytes are not B's", async () => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1"]);
  world.deploy(b);
  const swB = startWorker(world, b.files.get("sw.js"));
  await saveDuringInstall(world, swA, b, swB);
  assert.equal(world.text(cacheOf(b), "data/r/r2/events.json"), undefined, "B's install did not have r2");
  assert.deepEqual(savedSet(world).packs, ["region:r1", "region:r2"]);
  world.signal = false;
  world.page.length = 0;
  await swB.activate();
  for (const path of pathsOf(b, ["region:r2"])) assert.equal(await swB.get(path), bodyOf(b, path), path);
  assert.deepEqual(savedSet(world).packs, ["region:r1", "region:r2"]);
  assert.deepEqual(world.said("status"), []);

  // B also changes r2, and the server still holds A's r2 when A saves it: A's copy is not B's.
  const b2 = version((s) => { s.events = [parade("p1", "r1", "g1", "13:00"), parade("p2", "r2", "g2", "14:00")]; });
  const w2 = makeWorld();
  const swA2 = await installed(w2, a);
  await save(swA2, ["region:r1"]);
  w2.deploy(b2);
  for (const path of pathsOf(a, ["region:r2"])) w2.server.set(path, { body: a.files.get(path) });
  const swB2 = startWorker(w2, b2.files.get("sw.js"));
  await saveDuringInstall(w2, swA2, b2, swB2);
  assert.deepEqual(savedSet(w2).packs, ["region:r1", "region:r2"]);
  w2.signal = false;
  w2.page.length = 0;
  await swB2.activate();
  assert.deepEqual(savedSet(w2).packs, ["region:r1"]);
  for (const path of pathsOf(b2, ["region:r2"])) assert.equal(w2.text(cacheOf(b2), path), undefined, path);
  const status = w2.said("status");
  assert.equal(status.length, 1);
  assert.deepEqual({ ...status[0], saving: null }, { type: "status", req: null, version: b2.version, built: "2026-12-11T12:00:00.000Z", saved: ["region:r1"], saving: null });
});

test("sw 7b: saving a pack that is already saved and whole keeps its first saved time", async () => {
  const world = makeWorld();
  const swA = await installed(world, version());
  await save(swA, ["region:r1"]);
  const first = savedSet(world);
  first.savedAt["region:r1"] = "2026-12-01T00:00:00.000Z";
  world.put("mambo-saved", "saved.json", JSON.stringify(first));
  await save(swA, ["region:r1"], "again");
  assert.deepEqual(savedSet(world), first);
});

test("sw 8b: an install that fails its deleted-cache check leaves the saved set as it was", async () => {
  const a = version();
  const b = version((s) => { s.events = [parade("p1", "r1", "g1", "13:00")]; });
  assert.ok(!Object.hasOwn(JSON.parse(b.files.get("build.json")).packs, "region:r2"), "B lists no r2");
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1", "region:r2"]);
  const before = savedSet(world);
  world.deploy(b);
  const swB = startWorker(world, b.files.get("sw.js"));
  const held = "data/r/r1/events.json";
  const release = world.hold(held);
  world.asked.length = 0;
  const installing = swB.install();
  await askedFor(world, held);
  world.stores.delete(cacheOf(b));
  release();
  await assert.rejects(installing);
  assert.deepEqual(savedSet(world), before);
});

test("sw 9: remove-pack removes files; the last map takes the map code with it; a region takes its own maps", async () => {
  const a = version();
  const world = makeWorld();
  const sw = await installed(world, a);
  const store = cacheOf(a);
  await save(sw, ["region:r1", "region:r2", "map:g1", "map:g2", "mapcode"]);

  await sw.message({ type: "remove-pack", packs: ["map:g1"], req: 1 });
  assert.equal(world.text(store, mapPath(a, "g1")), undefined);
  assert.equal(world.text(store, mapPath(a, "g2")), "map g2");
  for (const path of pathsOf(a, ["mapcode"])) assert.ok(world.text(store, path) !== undefined, path);
  assert.deepEqual(world.page.filter((m) => m.req === 1), [{ type: "removed", req: 1, packs: ["map:g1"] }]);

  await sw.message({ type: "remove-pack", packs: ["map:g2"], req: 2 });
  for (const path of pathsOf(a, ["map:g2", "mapcode"])) assert.equal(world.text(store, path), undefined, path);
  assert.deepEqual(world.page.filter((m) => m.req === 2), [{ type: "removed", req: 2, packs: ["map:g2", "mapcode"] }]);
  assert.deepEqual(savedSet(world).packs, ["region:r1", "region:r2"]);

  await save(sw, ["map:g1", "map:g2", "mapcode"]);
  await sw.message({ type: "remove-pack", packs: ["region:r1"], req: 3 });
  assert.deepEqual(world.page.filter((m) => m.req === 3), [{ type: "removed", req: 3, packs: ["map:g1", "region:r1"] }]);
  assert.deepEqual(savedSet(world).packs, ["map:g2", "mapcode", "region:r2"]);
  for (const path of pathsOf(a, ["region:r1", "map:g1"])) assert.equal(world.text(store, path), undefined, path);
  for (const path of pathsOf(a, ["core", "region:r2", "map:g2", "mapcode"])) assert.equal(world.text(store, path), bodyOf(a, path), path);

  // A map that a series in another region also uses stays.
  const shared = version((s) => { s.events.push(parade("p3", "r2", "g1")); });
  const w2 = makeWorld();
  const sw2 = await installed(w2, shared);
  await save(sw2, ["region:r1", "region:r2", "map:g1", "mapcode"]);
  await sw2.message({ type: "remove-pack", packs: ["region:r1"], req: 4 });
  assert.deepEqual(savedSet(w2).packs, ["map:g1", "mapcode", "region:r2"]);
  assert.equal(w2.text(cacheOf(shared), mapPath(shared, "g1")), "map g1");
  // build.json lists g1 under both divisions; every division going takes the map and then the map code.
  assert.deepEqual(JSON.parse(shared.files.get("build.json")).needs, { r1: ["map:g1", "mapcode"], r2: ["map:g1", "map:g2", "mapcode"] });
  await save(sw2, ["region:r1"]);
  await sw2.message({ type: "remove-pack", packs: ["region:r1", "region:r2"], req: 5 });
  assert.deepEqual(w2.page.filter((m) => m.req === 5), [{ type: "removed", req: 5, packs: ["map:g1", "mapcode", "region:r1", "region:r2"] }]);
  assert.deepEqual(savedSet(w2).packs, []);
  assert.equal(w2.text(cacheOf(shared), mapPath(shared, "g1")), undefined);
});

test("sw 10: an older worker's picked regions become the saved set, and their data is saved (no maps)", async () => {
  const a = version();
  const world = makeWorld();
  world.put("mambo-0123456789ab", "__picked-regions", JSON.stringify(["r1"]));
  world.deploy(a);
  const sw = startWorker(world, a.files.get("sw.js"));
  await sw.install();
  assert.deepEqual(savedSet(world).packs, ["region:r1"]);
  for (const path of pathsOf(a, ["region:r1"])) assert.equal(world.text(cacheOf(a), path), bodyOf(a, path), path);
  for (const path of pathsOf(a, ["map:g1", "map:g2", "mapcode", "region:r2"])) assert.equal(world.text(cacheOf(a), path), undefined, path);
});

test("sw 11: verify hashes this version's cached files only and reports ok, missing and bad", async () => {
  const a = version();
  const world = makeWorld();
  const sw = await installed(world, a);
  await save(sw, ["region:r1"]);
  world.asked.length = 0;
  await sw.message({ type: "verify", packs: ["region:r1", "core"], req: 1 });
  const [good] = world.said("verified");
  assert.deepEqual({ ...good, at: null }, { type: "verified", req: 1, version: a.version, at: null, packs: { "region:r1": { ok: true, missing: [], bad: [] }, core: { ok: true, missing: [], bad: [] } } });
  assert.match(good.at, ISO);

  const [events, routes] = pathsOf(a, ["region:r1"]);
  world.put(cacheOf(a), events, "tampered");
  world.stores.get(cacheOf(a)).delete(routes);
  world.put("mambo-0123456789ab", routes, bodyOf(a, routes)); // another cache's copy does not count
  await sw.message({ type: "verify", packs: ["region:r1"], req: 2 });
  assert.deepEqual(world.said("verified").at(-1).packs, { "region:r1": { ok: false, missing: [routes], bad: [events] } });
  assert.deepEqual(world.asked, []);
});

test("sw 12: fetch answers from this version's cache, checks network bytes, caches only saved packs, falls back to the page", async () => {
  const a = version();
  const world = makeWorld();
  const sw = await installed(world, a);
  await save(sw, ["region:r1"]);
  const store = cacheOf(a);

  world.asked.length = 0;
  assert.equal(await sw.get("app.css"), bodyOf(a, "app.css"));
  assert.equal(await sw.get("data/r/r1/events.json?x=1"), bodyOf(a, "data/r/r1/events.json"));
  assert.deepEqual(world.asked, []);

  // Not saved: from the network, checked, not kept.
  const g2 = mapPath(a, "g2");
  assert.equal(await sw.get(g2), "map g2");
  assert.deepEqual(world.asked, [g2]);
  assert.equal(world.text(store, g2), undefined);
  // In a saved pack: kept again.
  world.stores.get(store).delete("data/r/r1/routes.json");
  assert.equal(await sw.get("data/r/r1/routes.json"), bodyOf(a, "data/r/r1/routes.json"));
  assert.equal(world.text(store, "data/r/r1/routes.json"), bodyOf(a, "data/r/r1/routes.json"));
  // Wrong bytes (the server moved on): an error, nothing kept.
  world.server.set(g2, { body: "next version's map" });
  assert.equal(await sw.get(g2), null);
  assert.equal(world.text(store, g2), undefined);
  // Not listed: passes through.
  world.asked.length = 0;
  assert.equal(await sw.get("card/p1.svg"), bodyOf(a, "card/p1.svg"));
  assert.deepEqual(world.asked, ["card/p1.svg"]);
  assert.equal(world.text(store, "card/p1.svg"), undefined);

  // The update check goes to the network first; the page's own read of build.json comes from the cache.
  world.server.set("build.json", { body: '{"version":"next"}' });
  assert.equal(await sw.get("build.json", { cache: "no-store" }), '{"version":"next"}');
  assert.equal(JSON.parse(await sw.get("build.json")).version, a.version);

  world.signal = false;
  assert.equal(JSON.parse(await sw.get("build.json", { cache: "no-store" })).version, a.version);
  assert.equal(await sw.get("some/page", { mode: "navigate" }), bodyOf(a, "index.html"));
  assert.equal(await sw.get("", { mode: "navigate" }), bodyOf(a, "index.html"));
  assert.equal(await sw.get("one/", { mode: "navigate" }), bodyOf(a, "index.html"));
  assert.equal(await sw.get(g2), null);
});

test("sw 13: install never skips waiting; the page's skip-waiting does", async () => {
  const a = version();
  const world = makeWorld();
  world.deploy(a);
  const sw = startWorker(world, a.files.get("sw.js"));
  await sw.install();
  assert.equal(sw.skipped, 0);
  await sw.message("skip-waiting");
  assert.equal(sw.skipped, 1);
});

test("sw 14: a saved pack the new build no longer has leaves the saved set without failing the install", async () => {
  const a = version();
  const b = version((s) => { delete s.mapPacks.g1; });
  assert.ok(!("map:g1" in manifestOf(b).packs));
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1", "map:g1", "mapcode"]);
  world.deploy(b);
  world.asked.length = 0;
  const swB = startWorker(world, b.files.get("sw.js"));
  await swB.install();
  assert.deepEqual(savedSet(world).packs, ["mapcode", "region:r1"]);
  assert.ok(!world.asked.some((p) => p.startsWith("map/g/g1.")));
  await swB.activate();
  for (const path of pathsOf(b, ["core", "region:r1", "mapcode"])) assert.equal(world.text(cacheOf(b), path), bodyOf(b, path), path);
});

test("sw 15: B activating while C installs deletes C's cache under it, so C's install fails and B keeps serving", async (t) => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const c = version((s) => { s.events[0] = parade("p1", "r1", "g1", "14:00"); });
  const world = makeWorld();
  const swA = await installed(world, a);
  await save(swA, ["region:r1"]);
  world.deploy(b);
  const swB = startWorker(world, b.files.get("sw.js"));
  await swB.install();

  world.deploy(c);
  const swC = startWorker(world, c.files.get("sw.js"));
  const release = world.hold("data/r/r1/events.json");
  world.asked.length = 0;
  const installing = swC.install().then(() => null, (e) => e);
  await askedFor(world, "data/r/r1/events.json"); // C is mid-install
  await swB.activate();
  release();
  const err = await installing;
  t.diagnostic(`install C: ${err ? `rejected (${err.message})` : "resolved"}; caches: ${[...world.stores.keys()].join(", ")}`);
  assert.ok(err, "C's install rejects");
  assert.equal(world.registration.waiting, null);
  assert.ok(!world.stores.has(cacheOf(c)));
  assert.deepEqual(savedSet(world).packs, ["region:r1"]);

  world.signal = false;
  for (const path of pathsOf(b, ["core", "region:r1"])) assert.equal(await swB.get(path), bodyOf(b, path), path);
  assert.equal(await swB.get("", { mode: "navigate" }), bodyOf(b, "index.html"));
});

test("sw 16: a rebuilt response keeps no content-length or content-encoding from the server or an older cache", async () => {
  const a = version();
  const b = version((s) => { s.events[0] = parade("p1", "r1", "g1", "13:00"); });
  const stale = { "content-length": "999", "content-encoding": "gzip" };
  const world = makeWorld();
  world.deploy(a);
  for (const path of [...pathsOf(a, ["core", "region:r1", "region:r2"])]) world.server.get(path).headers = stale;
  const swA = startWorker(world, a.files.get("sw.js"));
  await swA.install();
  await swA.activate();
  await save(swA, ["region:r1"]);
  const names = (store, path) => store.get(path).headers.map(([k]) => k);
  for (const [path, entry] of world.stores.get(cacheOf(a))) {
    if (path === "build.json") continue;
    assert.ok(names(world.stores.get(cacheOf(a)), path).includes("x-from"), `${path} keeps the other headers`);
    assert.ok(!entry.headers.some(([k]) => k in stale), `${path} in A's cache`);
  }
  // A page asking for an unsaved pack's file gets it from the network, rebuilt.
  const r2 = pathsOf(a, ["region:r2"])[0];
  const res = await swA.fetch(r2);
  assert.equal(res.headers.get("content-length"), null);
  assert.equal(res.headers.get("content-encoding"), null);
  assert.equal(Buffer.from(await res.arrayBuffer()).toString(), bodyOf(a, r2));

  // An older cache's copy carried into B is rebuilt the same way.
  for (const entry of world.stores.get(cacheOf(a)).values()) entry.headers = [...entry.headers, ...Object.entries(stale)];
  world.deploy(b);
  const swB = startWorker(world, b.files.get("sw.js"));
  await swB.install();
  for (const [path, entry] of world.stores.get(cacheOf(b))) assert.ok(!entry.headers.some(([k]) => k in stale), `${path} in B's cache`);
});

test("a shared map leaves with the last division removed in a later call", async () => {
  const a = version((s) => { s.events.push(parade("p3", "r2", "g1")); });
  const world = makeWorld();
  const sw = await installed(world, a);
  await sw.message({ type: "save-pack", packs: ["region:r1", "map:g1", "mapcode"], reason: "region:r1" });
  assert.deepEqual(savedSet(world).mapReasons?.["map:g1"], ["region:r1"]);
  // The picker sends only missing packs. The second save includes g1 without downloading it again.
  await sw.message({ type: "save-pack", packs: ["region:r2", "map:g2"], reason: "region:r2" });
  assert.deepEqual(savedSet(world).mapReasons?.["map:g1"], ["region:r1", "region:r2"]);
  await sw.message({ type: "remove-pack", packs: ["region:r1"] });
  assert.deepEqual(savedSet(world).mapReasons["map:g1"], ["region:r2"]);
  assert.deepEqual(savedSet(world).packs, ["map:g1", "map:g2", "mapcode", "region:r2"]);
  const restarted = startWorker(world, a.files.get("sw.js"));
  await restarted.message({ type: "remove-pack", packs: ["region:r2"] });
  assert.deepEqual(savedSet(world).packs, []);
  for (const path of pathsOf(a, ["map:g1", "map:g2", "mapcode"])) assert.equal(world.text(cacheOf(a), path), undefined, path);
});

test("a parade save survives division removals and an update until the map is removed directly", async () => {
  const shared = (s) => { s.events.push(parade("p3", "r2", "g1")); };
  const world = makeWorld();
  const sw = await installed(world, version(shared));
  await save(sw, ["region:r1", "region:r2"]);
  await sw.message({ type: "save-pack", packs: ["map:g1", "mapcode"], reason: "parade" });
  await sw.message({ type: "remove-pack", packs: ["region:r1"] });
  assert.deepEqual(savedSet(world).packs, ["map:g1", "mapcode", "region:r2"]);
  const b = version((s) => { shared(s); s.mapPacks.g2 = Buffer.from("new map"); });
  const next = await installed(world, b);
  await next.message({ type: "save-pack", packs: ["region:r1"], reason: "region:r1" });
  await next.message({ type: "remove-pack", packs: ["region:r1", "region:r2"] });
  assert.deepEqual(savedSet(world).packs, ["map:g1", "mapcode"]);
  assert.equal(world.text(cacheOf(b), mapPath(b, "g1")), "map g1");
  await next.message({ type: "remove-pack", packs: ["map:g1"] });
  assert.deepEqual(savedSet(world).packs, []);
});

test("a pre-update saved set without reasons keeps the original all-divisions removal rule", async () => {
  const a = version((s) => { s.events.push(parade("p3", "r2", "g1")); });
  const world = makeWorld();
  const packs = ["map:g1", "map:g2", "mapcode", "region:r1", "region:r2"];
  world.put("mambo-saved", "saved.json", JSON.stringify({ packs, savedAt: {} }));
  const sw = await installed(world, a);
  assert.deepEqual(savedSet(world).packs, packs);
  await sw.message({ type: "remove-pack", packs: ["region:r1"] });
  await sw.message({ type: "remove-pack", packs: ["region:r2"] });
  assert.deepEqual(savedSet(world).packs, ["map:g1", "mapcode"]);
  await sw.message({ type: "remove-pack", packs: ["region:r1", "region:r2"] });
  assert.deepEqual(savedSet(world).packs, []);
});

test("a division-only save preserves unknown ownership of a legacy shared map", async () => {
  const a = version((s) => { s.events.push(parade("p3", "r2", "g1")); });
  const world = makeWorld();
  const packs = ["map:g1", "mapcode"];
  world.put("mambo-saved", "saved.json", JSON.stringify({ packs, savedAt: {} }));
  const sw = await installed(world, a);
  const before = savedSet(world);
  await sw.message({ type: "save-pack", packs: ["region:r1"], reason: "region:r1" });
  const credited = savedSet(world);
  await sw.message({ type: "remove-pack", packs: ["region:r1"] });
  assert.deepEqual(savedSet(world).packs, packs);
  assert.deepEqual(savedSet(world).savedAt, before.savedAt);
  assert.deepEqual(credited.mapReasons["map:g1"], ["legacy", "region:r1"]);
  assert.deepEqual(savedSet(world).mapReasons["map:g1"], ["legacy"]);
  for (const path of pathsOf(a, packs)) assert.equal(world.text(cacheOf(a), path), bodyOf(a, path), path);

  await sw.message({ type: "remove-pack", packs: ["region:r1", "region:r2"] });
  assert.deepEqual(savedSet(world), { packs: [], savedAt: {} });
  for (const path of pathsOf(a, packs)) assert.equal(world.text(cacheOf(a), path), undefined, path);
});

// The weekend lists other sites show are in no pack: the last copy seen is kept beside the versions.
async function withEmbed(on) {
  const a = version();
  const world = makeWorld();
  world.deploy(a);
  const build = JSON.parse(a.files.get("build.json"));
  world.server.set("build.json", { body: JSON.stringify({ ...build, flags: { ...build.flags, embed: on } }) });
  world.server.set("embed/one/weekend/", { body: "weekend one", headers: { "content-security-policy": "frame-ancestors https:" } });
  world.server.set("embed/weekend.mjs", { body: "script" });
  world.server.set("feed/v1/r1/events.json", { body: "feed 1" });
  const sw = startWorker(world, a.files.get("sw.js"));
  await sw.install();
  await sw.activate();
  return { world, sw };
}
const PAGE = "embed/one/weekend/";

test("a weekend list opened once shows again with no signal, dated, and is fresh when there is one", async () => {
  const { world, sw } = await withEmbed(true);
  assert.equal(world.stores.has("mambo-weekend"), false, "nothing is kept before a list is opened");
  assert.equal(await sw.get(PAGE, { mode: "navigate" }), "weekend one");
  await sw.get("embed/weekend.mjs");
  const live = await sw.fetch("feed/v1/r1/events.json");
  assert.equal(live.headers.get("x-saved"), null, "a fresh list is not called saved");
  world.server.set("feed/v1/r1/events.json", { body: "feed 2" });
  assert.equal(await sw.get("feed/v1/r1/events.json"), "feed 2");
  world.server.set("feed/v1/r1/events.json", { body: "broken", status: 500 });
  await sw.get("feed/v1/r1/events.json");

  world.signal = false;
  const page = await sw.fetch(PAGE, { mode: "navigate" });
  assert.equal(await page.text(), "weekend one");
  assert.equal(page.headers.get("content-security-policy"), "frame-ancestors https:", "other sites may still show it");
  const feed = await sw.fetch("feed/v1/r1/events.json");
  assert.match(feed.headers.get("x-saved"), ISO);
  assert.equal(await feed.text(), "feed 2", "an error page never replaces a good copy");
  assert.equal(await sw.get("embed/weekend.mjs"), "script");

  // A new version keeps the lists: they belong to no version.
  world.signal = true;
  const next = await installed(world, version((s) => { s.mapPacks.g1 = Buffer.from("new map"); }));
  assert.equal(world.text("mambo-weekend", "feed/v1/r1/events.json"), "feed 2");
  assert.ok(next);
});

test("a weekend list never opened says so with no signal and links to its own region", async () => {
  const { world, sw } = await withEmbed(true);
  world.signal = false;
  const text = await sw.get(PAGE, { mode: "navigate" });
  assert.match(text, /This weekend list is not saved on this phone/);
  assert.match(text, /href="https:\/\/example\.test\/one\/" target="_blank"/);
  assert.match(await sw.get("embed/", { mode: "navigate" }), /href="https:\/\/example\.test\/"/);
  assert.equal(await sw.get("feed/v1/r1/events.json"), null);
});

test("with the embed flag off the worker keeps no weekend list", async () => {
  const { world, sw } = await withEmbed(false);
  await sw.get(PAGE, { mode: "navigate" });
  await sw.get("feed/v1/r1/events.json");
  assert.equal(world.stores.has("mambo-weekend"), false);
});
