// CI: the offline drill, in real (headless) Chrome, on every pull request and before every deploy.
//
// 1. The update: on build A, pick a region with a tap and open a parade with a map; once the
//    worker has saved them, ship B (A with that parade renamed) and let the browser install it
//    beside A. Then stop the server, go offline, kill the browser and reopen it on the same
//    profile: B has taken over, and the list, the parade, its map and a day all come from the cache.
// 2. A failed install: the same, but B's changed region file answers 500. The install fails
//    whole, and after the same kill and reopen A is still there and working.
// 3. Repeatability: with real map packs, B's pack list planned twice from the same inputs is identical.
//
// A is --dist; B is built here from this tree with A's flags and A's map packs. A build with no
// map packs is rebuilt here, A and B both, with a stand-in pack per drawn route group. With
// --before <dir>, only scenario 1 runs, from that older build to --dist as built, with no data change,
// and its section is added to the report the plain run wrote.
//   node scripts/ci/offline-drill.mjs [--dist dist] [--before <dir>] [--region <id>]
import { createServer } from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pickPlace, launch, sleep, tap } from "./chrome.mjs";
import { REG, askScript, drillArgs, drillPick, installCheck, mapExpectation, needsOfSeries, publishDrill, readyLine, scenariosFor, serverRoutes, standInPacks, tweakData, updateVerdict } from "./drill-lib.mjs";
import { dayHash, paradeHash, regionHash } from "../../lib/links.mjs";
import { decodeEvents } from "../../lib/route-code.mjs";
import { seasonRows } from "../../lib/season.mjs";
import { currentSeason } from "../../lib/occurrences.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PORT = 4197;
const BASE = `http://127.0.0.1:${PORT}/`;
const OFFLINE = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const LIST_READY = `document.querySelectorAll('ol.parades li').length`;
const PARADE_H1 = `document.querySelector('article.parade h1')?.textContent`;

let args;
try {
  args = drillArgs(process.argv.slice(2));
} catch (err) {
  console.error(`offline drill: ${err.message}`);
  process.exit(1);
}
const readJson = (dir, path) => JSON.parse(readFileSync(join(dir, path), "utf8"));
const eventsIn = (dir) => (region) => decodeEvents(readJson(dir, `data/r/${region}/events.json`)).events ?? [];
const dist = resolve(args.dist);
if (!existsSync(join(dist, "build.json"))) {
  console.error(`offline drill: no build.json in ${args.dist}; build first (npm run build)`);
  process.exit(1);
}
const distBuild = readJson(dist, "build.json");
const pickIn = (dir, build) => drillPick(build, readJson(dir, "data/regions.json"), eventsIn(dir), () => readJson(dir, "data/index.json"), args.region);
const scratch = join(tmpdir(), `mambo-drill-${process.pid}`);
const mapsOf = (build) => (!build.packs ? "none" : Object.keys(build.packs).some((id) => id.startsWith("map:")) ? "real" : "stand-in");
const results = { maps: mapsOf(distBuild), steps: [], install: null, installError: null, notes: [] };

class Stop extends Error {}

// ---- builds ----

// A's own map packs, passed to B as they are.
function distPacks(dir, build) {
  return Object.fromEntries(Object.entries(build.packs).filter(([id]) => id.startsWith("map:"))
    .map(([id, { files }]) => [id.slice(4), readFileSync(join(dir, files[0][0]))]));
}

// Plans a build of this tree with A's flags. No `mapPacks` means stand-ins; `series` is renamed.
async function planHere({ mapPacks, series } = {}) {
  const file = join(ROOT, "lib", "build-inputs.mjs");
  if (!existsSync(file)) throw new Error("lib/build-inputs.mjs not present");
  const { readBuildInputs } = await import(pathToFileURL(file).href);
  const { planBuild } = await import("../../lib/build-site.mjs");
  let inputs = readBuildInputs(ROOT, { flags: distBuild.flags ?? {}, preview: distBuild.preview });
  const tweak = series === undefined ? null : tweakData(inputs, series);
  if (tweak) inputs = tweak.inputs;
  const plan = () => planBuild({ ...inputs, mapPacks: mapPacks ?? standInPacks(inputs), builtIso: new Date().toISOString(), commit: null });
  return { plan, tweak };
}

async function writeHere(out, options) {
  const { writeBuild } = await import("../../lib/build-site.mjs");
  const { plan, tweak } = await planHere(options);
  const p = plan();
  writeBuild(p, out);
  return { dir: out, build: JSON.parse(p.files.get("build.json")), tweak };
}

let builtA = null;
// A as given, or rebuilt here with stand-in map packs when it has none.
async function buildA() {
  if (results.maps !== "stand-in") return { dir: dist, build: distBuild };
  builtA ??= await writeHere(join(scratch, "a"));
  return builtA;
}

let builtB = null;
async function buildB(series) {
  builtB ??= await writeHere(join(scratch, "b"), { series, mapPacks: results.maps === "real" ? distPacks(dist, distBuild) : undefined });
  return builtB;
}

// ---- the server and the page ----

const routes = serverRoutes(dist);

function serve(root) {
  routes.root = root;
  routes.fail(null);
  const server = createServer((req, res) => {
    const r = routes.route(req.url);
    const headers = { "cache-control": "no-store" };
    if (r.status !== 200) return res.writeHead(r.status, headers).end();
    let body;
    try {
      body = readFileSync(r.file);
    } catch {
      return res.writeHead(404, headers).end("not found");
    }
    res.writeHead(200, { ...headers, "content-type": r.type }).end(body);
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(PORT, "127.0.0.1", () => ok({
      stop: () => new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
    }));
  });
}

// Posts `msg` to the worker that answers the page and resolves the first reply of one of `types`
// carrying its req id, or null after `ms`.
const ask = (tab, msg, types, ms) => tab.eval(askScript(msg, types, ms, "drill"));

const packStatus = (tab) => ask(tab, { type: "pack-status" }, ["status"], 10000);

// Every [path, sha256] of `ids` in `build`.
const filesOf = (build, ids) => ids.flatMap((id) => (build.packs?.[id]?.files ?? []).map(([path, sha]) => [path, sha]));

// A listed hash is the first 32 hex of the SHA-256; a build from before that lists all 64, so only
// the first 32 of either are compared.
// What is wrong with the version cache `name` against `files`: missing or wrong files. Never opens
// a cache that is not there (opening one makes it).
const cacheProblems = (tab, name, files) => tab.eval(`(async () => {
  if (!(await caches.has(${JSON.stringify(name)}))) return ['no cache ' + ${JSON.stringify(name)}];
  const cache = await caches.open(${JSON.stringify(name)});
  const out = [];
  for (const [path, want] of ${JSON.stringify(files)}) {
    const hit = await cache.match(new URL(path, ${JSON.stringify(BASE)}).href);
    if (!hit) { out.push(path + ' missing'); continue; }
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await hit.arrayBuffer()));
    if ([...d].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32) !== want.slice(0, 32)) out.push(path + ' has other bytes');
  }
  return out;
})()`);

// The first 32 hex of the SHA-256 of `path` as the page gets it (through the worker), or the error.
const fetchedHash = (tab, path) => tab.eval(`fetch(${JSON.stringify(path)}).then(async (r) => {
  if (!r.ok) return 'status ' + r.status;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}, (e) => 'failed: ' + e.message)`);

const activeVersion = (tab) => tab.eval(`fetch('build.json').then((r) => r.json()).then((b) => b.version, () => null)`);

// The region picked with a tap, its parade opened, and every pack that parade needs saved. The page
// saves on its own; whatever it has not saved after a while, the drill asks the worker for.
async function saveOn(tab, a, say, scenario) {
  const pick = pickIn(a.dir, a.build);
  const edition = readJson(a.dir, "data/edition.json");
  await tab.send("Page.navigate", { url: `${BASE}#/regions` });
  // An upgrade can start on a build that listed regions directly, before the state picker.
  const direct = `a.region-pick[href="${regionHash(pick.path)}"]`;
  const picker = args.before ? `.states, ${direct}` : ".states";
  say("Region picker", await tab.waitFor(`!!document.querySelector(${JSON.stringify(picker)})`, 15000), `for ${pick.region}`);
  const legacy = args.before && await tab.eval(`!!document.querySelector(${JSON.stringify(direct)})`);
  const picked = legacy
    ? await tap(tab, direct, false) && await tab.waitFor(LIST_READY, 15000)
    : await pickPlace(tab, pick.path, false);
  say("Region picked with taps", Boolean(picked), `${pick.region}'s list`);
  await tab.eval(`location.hash = ${JSON.stringify(paradeHash(pick.series))}`);
  const opened = await tab.waitFor(PARADE_H1, 10000);
  say("Parade opened", opened, opened || `${pick.series} did not open`);

  let status = await packStatus(tab);
  say("Worker answers pack-status", status, status ? `version ${status.version}` : "the worker did not answer pack-status in 10 s");
  say("A lists what the parade needs", pick.packs, pick.packs ? pick.packs.join(", ") : "A's build.json has no needs");
  const want = pick.packs;
  const missing = () => want.filter((id) => !status.saved.includes(id));
  const settle = async (ms) => {
    const until = Date.now() + ms;
    while ((missing().length || status.saving.length) && Date.now() < until) {
      await sleep(500);
      status = (await packStatus(tab)) ?? status;
    }
  };
  await settle(10000);
  if (missing().length) {
    results.notes.push(`${scenario}: the page had not saved ${missing().join(", ")} 10 s after the tap and the parade; the drill asked the worker (save-pack).`);
    const reply = await ask(tab, { type: "save-pack", packs: missing() }, ["saved", "save-failed"], 60000);
    if (reply?.type === "save-failed") say("Saved on A", false, `save-pack failed: ${reply.pack} (${reply.reason})`);
    await settle(60000);
  }
  say("Saved on A", !missing().length, missing().length ? `not saved: ${missing().join(", ")}` : `saved: ${want.join(", ")}`);
  if (a.build.flags?.["offline-ui"]) {
    const line = readyLine(a.build.built, edition.timeZone);
    say("Ready strip on A", await tab.waitFor(`document.body.innerText.includes(${JSON.stringify(line)})`, 15000), line);
  }
  return { ...pick, prefix: edition.storagePrefix, timeZone: edition.timeZone };
}

// Stop the server, go offline, kill the browser, and open the bare address on the same profile.
async function coldStart(state) {
  await state.server.stop();
  state.server = null;
  await state.tab.send("Network.emulateNetworkConditions", OFFLINE);
  await state.chrome.close({ keepProfile: true });
  state.chrome = await launch({ profile: state.profile });
  state.tab = await state.chrome.newTab();
  await state.tab.send("Network.emulateNetworkConditions", OFFLINE);
  await state.tab.send("Page.navigate", { url: BASE });
}

// The parade's map pack, answered from the cache with the manifest's hash. `map` is what
// mapExpectation settled on; null is a skip only when the saved build had no map.
async function mapFromCache(tab, build, map, say) {
  if (!map) return say("Map from the cache", true, "skipped: the saved build has no map packs");
  const file = build.packs[map]?.files?.[0];
  if (!file) return say("Map from the cache", false, `${map} is not in this build`);
  const got = await fetchedHash(tab, file[0]);
  const listed = file[1].slice(0, 32);
  say("Map from the cache", got === listed, got === listed ? `${file[0]}, hash as listed` : `${file[0]}: ${got}`);
}

async function onlyCaches(tab, prefix, version, say) {
  const names = (await tab.eval(`caches.keys()`)).sort();
  const want = [prefix + version, prefix + "saved"].sort();
  say("Only the active copy and the saved set", JSON.stringify(names) === JSON.stringify(want), names.join(", ") || "no caches");
}

async function scenario(title, run) {
  const say = (label, ok, detail) => {
    results.steps.push({ scenario: title, label, ok: Boolean(ok), detail: String(detail ?? "") });
    if (!ok) throw new Stop(detail);
  };
  const state = { chrome: null, tab: null, server: null, profile: null };
  try {
    await run(say, state);
  } catch (err) {
    if (!(err instanceof Stop)) results.steps.push({ scenario: title, label: "Stopped", ok: false, detail: err.message.split("\n")[0] });
  } finally {
    await state.server?.stop();
    await state.chrome?.close();
  }
}

// ---- the scenarios ----

await scenario("The update", async (say, state) => {
  let a;
  try {
    a = args.before ? { dir: resolve(args.before), build: readJson(resolve(args.before), "build.json") } : await buildA();
  } catch (err) {
    return say("Build A", false, args.before ? `--before: ${err.message}` : `build A with stand-in map packs: ${err.message}`);
  }
  const verdict = updateVerdict(args.before, a.build.version, distBuild.version);
  if (args.before && !verdict.run) {
    results.outcome = "skipped";
    results.notes.push(verdict.skip);
    return;
  }
  state.profile = join(scratch, "profile");
  state.server = await serve(a.dir);
  state.chrome = await launch({ profile: state.profile });
  state.tab = await state.chrome.newTab();
  const pick = await saveOn(state.tab, a, say, "The update");

  const check = await installCheck((method) => state.tab.send(method));
  results.install = check.install;
  results.installError = check.error;
  if (!check.error) say("Install check", check.ok, check.detail);

  let b;
  try {
    b = args.before ? { dir: dist, build: distBuild, tweak: null } : await buildB(pick.series);
  } catch (err) {
    return say("Build B", false, `build B: ${err.message}`);
  }
  const what = b.tweak ? `${b.tweak.series} renamed "${b.tweak.name}"` : "--dist";
  say("Build B", updateVerdict(args.before, a.build.version, b.build.version).ok, `${what}, version ${b.build.version}${b.build.version === a.build.version ? ", the same as A" : ""}`);
  if (args.before) results.outcome = "update";
  if (args.before) results.notes.push(`The update ran from the --before build (version ${a.build.version}) to --dist (version ${b.build.version}), with no data change.`);

  routes.root = b.dir;
  await state.tab.eval(`${REG}.then((reg) => reg?.update()).then(() => true, () => true)`);
  const waiting = await state.tab.waitFor(`${REG}.then((reg) => reg?.waiting?.state === 'installed')`, 60000);
  say("B installed beside A", waiting, waiting ? "a complete copy of B waits" : "no installed waiting worker in 60 s");
  const needs = needsOfSeries(b.build, pick.series, eventsIn(b.dir)(pick.region)) ?? [];
  // A map saved on A must still be listed for the parade on B; a dropped one is a failure, not a skip.
  const expected = mapExpectation(pick.map, needs);
  say("B still lists the saved map", expected.ok, expected.detail);
  const map = expected.map;
  if (!map) results.mapSkipped = true;
  const ids = ["core", ...needs];
  const problems = await cacheProblems(state.tab, pick.prefix + b.build.version, filesOf(b.build, ids));
  say("B's copy is whole", !problems.length, problems.length ? problems.slice(0, 5).join("; ") : `${ids.join(", ")}: every file with B's hash`);

  await coldStart(state);
  const tab = state.tab;
  const listed = await tab.waitFor(LIST_READY, 20000);
  const version = await activeVersion(tab);
  const controlled = await tab.eval(`!!navigator.serviceWorker.controller`);
  say("B took over at the cold start", listed && version === b.build.version && controlled,
    `first navigation with no page open: list ${listed ? "shown" : "not shown"}, controlled ${controlled}, active version ${version}, B is ${b.build.version}`);
  if (b.tweak) {
    const text = await tab.eval(`document.querySelector('#app')?.textContent ?? ''`);
    say("The list shows B's change", text.includes(b.tweak.name), `"${b.tweak.name}"${text.includes(b.tweak.name) ? "" : " not in the list"}`);
  }
  await tab.eval(`location.hash = ${JSON.stringify(paradeHash(pick.series))}`);
  const opened = await tab.waitFor(PARADE_H1, 10000);
  say("Parade page, offline", opened, opened || "did not open");
  await mapFromCache(tab, b.build, map, say);
  const events = eventsIn(b.dir)(pick.region);
  const rows = seasonRows({ events }, currentSeason(events, new Date().toISOString().slice(0, 10)));
  const date = (rows.find((r) => r.id === pick.series) ?? rows[0])?.date;
  if (date) {
    await tab.eval(`location.hash = ${JSON.stringify(dayHash(date))}`);
    say("Day page, offline", await tab.waitFor(`document.querySelector('section.day h1')`, 10000), date);
  } else {
    say("Day page, offline", false, "no date found for the saved series' season");
  }
  await onlyCaches(tab, pick.prefix, b.build.version, say);
  if (b.build.flags?.["offline-ui"]) {
    const line = readyLine(b.build.built, pick.timeZone);
    const strip = () => tab.eval(`document.querySelector("[data-ready-line]")?.textContent ?? "no strip"`);
    const day = await strip();
    // The day's own line counts every parade of that day; the saved parade's line is the one to hold to.
    await tab.eval(`location.hash = ${JSON.stringify(paradeHash(pick.series))}`);
    const ready = await tab.waitFor(`document.body.innerText.includes(${JSON.stringify(line)})`, 10000);
    say("Ready strip on B", ready, `parade: ${ready ? line : await strip()} Its day: ${day}`);
  }
});

// With --before only the update is drilled (scenariosFor): the failed install and the packs are about this build alone and ran in the plain run.
if (scenariosFor(args.before).includes("A failed install")) await scenario("A failed install", async (say, state) => {
  let a;
  try {
    a = await buildA();
  } catch (err) {
    return say("Build A", false, `build A with stand-in map packs: ${err.message}`);
  }
  state.profile = join(scratch, "profile-2");
  state.server = await serve(a.dir);
  state.chrome = await launch({ profile: state.profile });
  state.tab = await state.chrome.newTab();
  const pick = await saveOn(state.tab, a, say, "A failed install");
  let b;
  try {
    b = await buildB(pick.series);
  } catch (err) {
    return say("Build B", false, `build B: ${err.message}`);
  }
  const broken = `/data/r/${pick.region}/events.json`;
  routes.root = b.dir;
  routes.fail(broken);
  await state.tab.eval(`(async () => {
    const reg = await ${REG};
    if (!reg) return false;
    window.__drillNext = null;
    reg.addEventListener('updatefound', () => { window.__drillNext = reg.installing; }, { once: true });
    await reg.update().catch(() => {});
    window.__drillNext ??= reg.installing ?? reg.waiting;
    return true;
  })()`);
  const gone = await state.tab.waitFor(`window.__drillNext?.state === 'redundant'`, 60000);
  const noneWaiting = await state.tab.eval(`${REG}.then((reg) => Boolean(reg) && !reg.waiting)`);
  say("B's install failed whole", gone && noneWaiting, `${broken} answered 500: B's worker ${gone ? "redundant" : "not redundant in 60 s"}, ${noneWaiting ? "none waiting" : "one waiting"}`);

  // The stored home region, read before the kill and after the reopen: the list needs it.
  const homeOf = (t) => t.eval(`(() => { try { return localStorage.getItem(${JSON.stringify(pick.prefix + "region")}); } catch { return "blocked"; } })()`).catch(() => "no answer");
  const homeBefore = await homeOf(state.tab);
  await coldStart(state);
  const tab = state.tab;
  const listed = await tab.waitFor(LIST_READY, 20000);
  const version = await activeVersion(tab);
  const homeAfter = await homeOf(tab);
  // What the page shows instead, when the list is missing: the address, the picker, control.
  const seen = listed ? "" : await tab.eval(`JSON.stringify({ at: location.hash, picker: !!document.querySelector('.states'), controlled: !!navigator.serviceWorker.controller, text: document.body.innerText.slice(0, 160) })`).catch((e) => `page did not answer: ${e.message}`);
  say("A still works after the kill", listed && version === a.build.version, `list ${listed ? "shown" : "not shown"}, active version ${version}, A is ${a.build.version}, home before the kill ${homeBefore}, after ${homeAfter}${seen ? `; page: ${seen}` : ""}`);
  await tab.eval(`location.hash = ${JSON.stringify(paradeHash(pick.series))}`);
  const opened = await tab.waitFor(PARADE_H1, 10000);
  say("Parade page, offline", opened && opened !== b.tweak?.name, opened || "did not open");
  await mapFromCache(tab, a.build, pick.map, say);
  await onlyCaches(tab, pick.prefix, a.build.version, say);
});

if (scenariosFor(args.before).includes("Repeatable packs")) await scenario("Repeatable packs", async (say) => {
  if (results.maps !== "real") {
    results.notes.push("Repeatable packs: skipped, the build has no real map packs.");
    return;
  }
  const pick = pickIn(dist, distBuild);
  let planned;
  try {
    planned = await planHere({ series: pick.series, mapPacks: distPacks(dist, distBuild) });
  } catch (err) {
    return say("Build B twice", false, `build B: ${err.message}`);
  }
  const packsOf = () => JSON.parse(planned.plan().files.get("build.json")).packs;
  const one = packsOf();
  const two = packsOf();
  const files = Object.values(one).reduce((n, p) => n + p.files.length, 0);
  say("B's packs planned twice", JSON.stringify(one) === JSON.stringify(two), `${Object.keys(one).length} packs, ${files} files: ${JSON.stringify(one) === JSON.stringify(two) ? "the same names and hashes" : "they differ"}`);
});

try {
  rmSync(scratch, { recursive: true, force: true });
} catch { /* Windows can hold a profile a moment; it is in the temp folder */ }

// A --before run adds its section to the report the plain run wrote.
publishDrill({ before: args.before, flags: distBuild.flags, results });
process.exitCode = results.steps.some((s) => !s.ok) ? 1 : 0;
