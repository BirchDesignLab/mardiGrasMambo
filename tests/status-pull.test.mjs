import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkData } from "../lib/check-data.mjs";
import { appendIds, flat, modelFiles, readModel, writeModel } from "../lib/data-files.mjs";
import { writtenRuns } from "../lib/occurrences.mjs";
import { planPull, runChange } from "../lib/status-pull.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const base = mkdtempSync(join(tmpdir(), "status-pull-"));
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const fresh = () => {
  const dir = join(base, `t${++n}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const AT = "2026-12-12T15:00:00Z";
const CHECKED = "2026-12-12";
const NOW = Date.parse(AT);
// Fat Tuesday falls on 2026-02-17 and 2027-02-09; each slot counts back from it.
const run = (over = {}) => ({ date: "2027-02-06", time: "12:00", evidence: "confirmed", sources: ["made-up-org"], checked: "2026-11-23", ...over });
const series = (id, days, seasons = {}) => ({
  id, was: [], kind: "parade", shape: "route", calendar: "carnival", name: `Krewe ${id}`,
  region: "nowhere", place: "Nowhere Town", counties: ["Nowhere"], organiser: null, tags: ["day"],
  slot: { type: "offset", days }, usualTime: "12:00", route: { status: "none", group: null, note: "" },
  follows: null, retired: null, seasons,
});
const SOURCES = {
  "made-up-org": { name: "Made Up krewe page", kind: "organiser", url: "https://made-up.example/krewe", publisher: "made-up-press" },
};
function model() {
  const m = {
    edition: {
      name: "Made Up", shortName: "Made Up", tagline: "Made up parades.", origin: "https://made-up.example", live: "https://api.made-up.example",
      corrections: null, turnstileSiteKey: null, timeZone: "America/Chicago", storagePrefix: "made-up-",
      calendars: ["carnival", "civil"], kinds: ["parade"], states: [{ id: "ms", slug: "mississippi", name: "Mississippi", regions: ["nowhere"] }],
    },
    regions: {
      nowhere: {
        region: { id: "nowhere", state: "MS", name: "Nowhere", counties: ["Nowhere"], places: ["Elsewhere", "Nowhere Town"], steward: null },
        events: [
          series("krewe-of-made-up", -3, { 2027: { runs: [run()] } }),
          series("krewe-of-pretend", -10, { 2027: { runs: [run({ date: "2027-01-30", sources: ["made-up-org"] })] } }),
          series("krewe-of-done", -1, { 2027: { runs: [run({ date: "2027-02-08" })] } }),
        ],
        notices: [],
        sources: structuredClone(SOURCES),
        submitted: null,
      },
    },
    publishers: { "made-up-press": { name: "Made Up Press", url: "https://made-up.example" } },
    organisers: {},
    ids: null,
    texts: {},
  };
  appendIds(m, [
    { kind: "region", id: "nowhere" }, { kind: "publisher", id: "made-up-press" },
    ...m.regions.nowhere.events.map((s) => ({ kind: "series", id: s.id })),
    ...Object.keys(SOURCES).map((id) => ({ kind: "source", id })),
  ], "2026-11-23");
  return m;
}

const known = { name: "Made Up krewe page", url: "https://made-up.example/krewe" };
const status = (over = {}) => ({
  o: "krewe-of-made-up@2027-02-06", series: "krewe-of-made-up", region: "nowhere", date: "2027-02-06", newDate: null, state: "cancelled",
  note: "Called off for weather.", source: known, keyId: "k".repeat(32), at: NOW - 3_600_000, ...over,
});
const plan = (statuses, over = {}) => planPull(model(), statuses, { checked: CHECKED, at: AT, ...over });
const runsOf = (p, id, season = "2027") => writtenRuns(flat(p.after).events.find((s) => s.id === id), season);

test("the made-up model passes the checker", () => {
  assert.deepEqual(checkData(model()), []);
});

test("a status becomes the run change the data contract names, and only cancelled, moved and postponed are written", () => {
  assert.deepEqual(runChange(status({ state: "cancelled" })), { state: "cancelled", date: "2027-02-06" });
  assert.deepEqual(runChange(status({ state: "moved", newDate: "2027-02-13" })), { state: "moved", date: "2027-02-13", movedFrom: "2027-02-06" });
  assert.deepEqual(runChange(status({ state: "postponed" })), { state: "postponed", date: null, movedFrom: "2027-02-06" });
  for (const state of ["rolled", "delayed", "ended"]) assert.equal(runChange(status({ state })), null, state);
});

test("a moved status writes state moved, movedFrom, the new date and checked, citing the source", () => {
  const p = plan([status({ state: "moved", newDate: "2027-02-13" })]);
  assert.deepEqual(p.stops, []);
  assert.deepEqual(p.problems, []);
  assert.deepEqual(runsOf(p, "krewe-of-made-up"), [
    { date: "2027-02-13", time: null, evidence: "confirmed", state: "moved", movedFrom: "2027-02-06", sources: ["made-up-org"], checked: CHECKED },
  ]);
  assert.deepEqual(p.changes.map((c) => c.run), [{ state: "moved", date: "2027-02-13", movedFrom: "2027-02-06", checked: CHECKED }]);
  assert.match(p.changes[0].text, /krewe-of-made-up@2027-02-06/);
  assert.match(p.changes[0].text, /moved/);
  assert.ok(p.lines["2027"].length > 0, "the season ledger gains lines");
  assert.ok(p.lines["2027"].every((l) => l.by === "pull-status" && l.id === "krewe-of-made-up"));
});

test("cancelled keeps the date; postponed has none and keeps movedFrom", () => {
  const cancelled = plan([status()]);
  assert.deepEqual(cancelled.stops, []);
  assert.deepEqual(runsOf(cancelled, "krewe-of-made-up"), [
    { date: "2027-02-06", time: "12:00", evidence: "confirmed", state: "cancelled", sources: ["made-up-org"], checked: CHECKED },
  ]);
  const postponed = plan([status({ o: "krewe-of-pretend@2027-01-30", series: "krewe-of-pretend", date: "2027-01-30", state: "postponed" })]);
  assert.deepEqual(postponed.stops, []);
  assert.deepEqual(postponed.problems, []);
  assert.deepEqual(runsOf(postponed, "krewe-of-pretend"), [
    { date: null, time: null, evidence: "confirmed", state: "postponed", movedFrom: "2027-01-30", sources: ["made-up-org"], checked: CHECKED },
  ]);
});

test("rolled, delayed and ended are same-day: nothing is written", () => {
  const before = model();
  const p = plan(["rolled", "delayed", "ended"].map((state) => status({ state, o: `krewe-of-made-up@2027-02-06#${state}` })));
  assert.deepEqual(p.after, before);
  assert.deepEqual(p.changes, []);
  assert.deepEqual(p.lines, {});
  assert.deepEqual(p.skipped.map((s) => s.state).sort(), ["delayed", "ended", "rolled"]);
  assert.deepEqual(p.stops, []);
});

test("a new source needs a kind and a publisher the status cannot give: it stops and says what is missing", () => {
  const fresh_ = { name: "Krewe Facebook page", url: "https://social.example/krewe" };
  const p = plan([status({ source: fresh_ })]);
  assert.equal(p.changes.length, 0);
  assert.equal(p.stops.length, 1);
  assert.match(p.stops[0], /krewe-of-made-up@2027-02-06/);
  assert.match(p.stops[0], /kind/);
  assert.match(p.stops[0], /publisher/);
  assert.match(p.stops[0], /Krewe Facebook page/);
  assert.deepEqual(p.after, model(), "nothing is half done");

  const noPublisher = plan([status({ source: fresh_ })], { kind: "organiser" });
  assert.match(noPublisher.stops[0], /publisher/);
  assert.doesNotMatch(noPublisher.stops[0], /kind/);
  const wrongPublisher = plan([status({ source: fresh_ })], { kind: "organiser", publisher: "nobody" });
  assert.match(wrongPublisher.stops[0], /publisher nobody is not in data\/publishers\.json/);
  const noLink = plan([status({ source: { name: "A call", url: null } })]);
  assert.match(noLink.stops[0], /link/);
});

test("a kind that is not one of the source kinds stops with words instead of throwing", () => {
  const fresh_ = { name: "Krewe Facebook page", url: "https://social.example/krewe" };
  const p = plan([status({ source: fresh_ })], { kind: "organizer", publisher: "made-up-press" });
  assert.equal(p.changes.length, 0);
  assert.equal(p.stops.length, 1);
  assert.match(p.stops[0], /krewe-of-made-up@2027-02-06/);
  assert.match(p.stops[0], /a kind \(organiser, /);
  assert.match(p.stops[0], /"organizer"/);
  assert.deepEqual(p.after, model(), "nothing is half done");
});

test("given a kind and a publisher, a new source is added with its id entry and the run cites it", () => {
  const p = plan([status({ source: { name: "Krewe of Made Up, Facebook page", url: "https://social.example/krewe" }, state: "moved", newDate: "2027-02-13" })], { kind: "organiser", publisher: "made-up-press" });
  assert.deepEqual(p.stops, []);
  assert.deepEqual(p.problems, []);
  const id = "krewe-of-made-up-facebook-page";
  assert.deepEqual(flat(p.after).sources[id], { name: "Krewe of Made Up, Facebook page", kind: "organiser", url: "https://social.example/krewe", publisher: "made-up-press" });
  assert.deepEqual(p.after.ids.find((e) => e.id === id), { kind: "source", id, appeared: CHECKED });
  assert.deepEqual(runsOf(p, "krewe-of-made-up")[0].sources, [id]);
  assert.equal(p.changes[0].source.added, true);
  assert.match(p.changes[0].text, new RegExp(`${id} \\(new\\)`));
  assert.deepEqual(model().regions.nowhere.sources, SOURCES, "the input is not touched");
});

test("two statuses citing one new page add it once; a page already on file is never added again", () => {
  const src = { name: "Krewe page again", url: "https://made-up.example/krewe/" };
  const p = plan([status({ source: src }), status({ o: "krewe-of-pretend@2027-01-30", series: "krewe-of-pretend", date: "2027-01-30", source: src })]);
  assert.deepEqual(p.stops, []);
  assert.deepEqual(Object.keys(flat(p.after).sources), ["made-up-org"], "the same page, trailing slash aside");
  assert.equal(p.changes.every((c) => c.source.id === "made-up-org" && c.source.added === false), true);
});

test("a status the data cannot take stops with the data rule's own words", () => {
  const unknown = plan([status({ series: "krewe-of-nobody", o: "krewe-of-nobody@2027-02-06" })]);
  assert.match(unknown.stops[0], /krewe-of-nobody/);
  const other = plan([status({ o: "krewe-of-done@2027-02-07", series: "krewe-of-done", date: "2027-02-07", state: "cancelled" })]);
  assert.match(other.stops[0], /krewe-of-done@2027-02-07: .*confirmed run on 2027-02-08/);
  assert.deepEqual(other.changes, []);
  const noDate = plan([status({ state: "moved", newDate: null })]);
  assert.match(noDate.stops[0], /new date/);
});

test("the result goes through the formatter, so a second run changes nothing", () => {
  const root = fresh();
  writeModel(root, model());
  const statuses = [status({ state: "moved", newDate: "2027-02-13" }), status({ o: "krewe-of-pretend@2027-01-30", series: "krewe-of-pretend", date: "2027-01-30", state: "postponed" })];
  const first = planPull(readModel(root), statuses, { checked: CHECKED, at: AT });
  assert.deepEqual(first.stops, []);
  assert.ok(writeModel(root, first.after).length > 0);
  const files = Object.fromEntries(modelFiles(root).map((p) => [p, readFileSync(join(root, p), "utf8")]));

  const second = planPull(readModel(root), statuses, { checked: CHECKED, at: AT });
  assert.deepEqual(second.stops, []);
  assert.deepEqual(second.lines, {}, "no new ledger lines");
  assert.deepEqual(writeModel(root, second.after), [], "no file changes");
  assert.deepEqual(Object.fromEntries(modelFiles(root).map((p) => [p, readFileSync(join(root, p), "utf8")])), files);
});

// The script, against a stand-in backend and a made-up root.
async function pullStatus(statuses, args = [], { root = fresh() } = {}) {
  if (!existsSync(join(root, "data"))) writeModel(root, model());
  const seen = [];
  const key = `mk_${"A".repeat(43)}`;
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    if (req.headers.authorization !== `Bearer ${key}`) { res.writeHead(401).end("{}"); return; }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, statuses }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const script = join(repo, "scripts", "admin", "pull-status.mjs");
  const child = spawn(process.execPath, [script, "--root", root, "--api", `http://127.0.0.1:${server.address().port}`, "--checked", CHECKED, ...args], { env: { ...process.env, MAMBO_ADMIN_KEY: key }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => { stdout += d; });
  child.stderr.on("data", (d) => { stderr += d; });
  const code = await new Promise((resolve) => child.on("close", resolve));
  server.close();
  return { code, stdout, stderr, seen, root };
}
const snapshot = (root) => Object.fromEntries(modelFiles(root).map((p) => [p, readFileSync(join(root, p), "utf8")]));

test("pull-status prints the run change and writes nothing without --apply", async () => {
  const root = fresh();
  writeModel(root, model());
  const had = snapshot(root);
  const r = await pullStatus([status({ state: "moved", newDate: "2027-02-13" }), status({ state: "delayed", o: "krewe-of-pretend@2027-01-30", series: "krewe-of-pretend", date: "2027-01-30" })], ["--since", "2026-12-10"], { root });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.seen[0], /^GET \/v1\/admin\/status\?since=\d+$/);
  assert.match(r.stdout, /krewe-of-made-up@2027-02-06/);
  assert.match(r.stdout, /state moved, date 2027-02-13, movedFrom 2027-02-06, checked 2026-12-12/);
  assert.match(r.stdout, /1 same-day status\(es\) left alone/);
  assert.match(r.stdout, /Not written\. Add --apply/);
  assert.deepEqual(snapshot(root), had);
  assert.equal(existsSync(join(root, "data", "ledger")), false);
});

test("pull-status --apply writes events, ledger and the backend's rules, never commits, and prints the next commands", async () => {
  const root = fresh();
  writeModel(root, model());
  const r = await pullStatus([status({ state: "moved", newDate: "2027-02-13" })], ["--apply"], { root });
  assert.equal(r.code, 0, r.stderr);
  const m = readModel(root);
  assert.deepEqual(writtenRuns(flat(m).events.find((s) => s.id === "krewe-of-made-up"), "2027")[0].date, "2027-02-13");
  assert.match(readFileSync(join(root, "data", "ledger", "2027.jsonl"), "utf8"), /"by":"pull-status"/);
  assert.match(readFileSync(join(root, "worker", "src", "rules.json"), "utf8"), /2027-02-13/);
  assert.match(r.stdout, /npm run check/);
  assert.match(r.stdout, /branch and a pull request/);
  const again = await pullStatus([status({ state: "moved", newDate: "2027-02-13" })], ["--apply"], { root });
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /Nothing changed/);
});

test("pull-status stops, writes nothing and says what is missing when a new source lacks a field", async () => {
  const root = fresh();
  writeModel(root, model());
  const had = snapshot(root);
  const r = await pullStatus([status({ source: { name: "Krewe Facebook page", url: "https://social.example/krewe" } })], ["--apply"], { root });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /kind/);
  assert.match(r.stderr, /publisher/);
  assert.match(r.stderr, /--kind .*--publisher/);
  assert.deepEqual(snapshot(root), had);
  const ok = await pullStatus([status({ source: { name: "Krewe Facebook page", url: "https://social.example/krewe" } })], ["--apply", "--kind", "organiser", "--publisher", "made-up-press"], { root });
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(readFileSync(join(root, "data", "regions", "nowhere", "sources.json"), "utf8"), /social\.example\/krewe/);
});

test("pull-status with a bad --kind stops with words, no stack trace, and writes nothing", async () => {
  const root = fresh();
  writeModel(root, model());
  const had = snapshot(root);
  const r = await pullStatus([status({ source: { name: "Krewe Facebook page", url: "https://social.example/krewe" } })], ["--apply", "--kind", "organizer", "--publisher", "made-up-press"], { root });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Stopped, nothing written/);
  assert.match(r.stderr, /a kind \(organiser, /);
  assert.doesNotMatch(r.stderr, /\n\s+at /, "no stack trace");
  assert.deepEqual(snapshot(root), had);
  assert.equal(existsSync(join(root, "data", "ledger")), false);
});

test("pull-status needs the key and says so", async () => {
  const r = spawnScript();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /MAMBO_ADMIN_KEY/);
});

function spawnScript() {
  const env = { ...process.env };
  delete env.MAMBO_ADMIN_KEY;
  return spawnSync(process.execPath, [join(repo, "scripts", "admin", "pull-status.mjs")], { encoding: "utf8", env });
}
