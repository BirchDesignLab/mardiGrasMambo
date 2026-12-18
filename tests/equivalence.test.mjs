import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { compareDirs, explain, formatDiff, summaryLine } from "../scripts/ci/equivalence/compare.mjs";
import { exportRef } from "../scripts/ci/equivalence/export.mjs";
import { gateWindow, seasonsFor } from "../scripts/ci/equivalence/vocabulary.mjs";
import { FIXTURE_GOLDEN, FIXTURE_MODEL, checkFixtures, main, pickAdapter } from "../scripts/ci/equivalence.mjs";

const base = join(tmpdir(), `mambo-eq-test-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
function folder(files) {
  const dir = join(base, `f${n++}`);
  mkdirSync(dir, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`);
  }
  return dir;
}

const ROWS = "rows/ms-coast/2027/2027-01-02.json";
const rows = (fourth) => [{ id: "a", timeText: "1:00 pm" }, { id: "b", timeText: "2:00 pm" }, { id: "c", timeText: null }, { id: "d", timeText: fourth }];
const PAGE = "html/list/ms-coast-2027-2027-01-02.html";

test("identical folders compare empty, whatever the key order inside a JSON file", () => {
  const a = folder({ [ROWS]: rows("6:30 pm"), "index.json": { season: "2027", regions: [] }, [PAGE]: "<p>one</p>\n<p>two</p>\n" });
  const b = folder({ [ROWS]: rows("6:30 pm"), "index.json": { regions: [], season: "2027" }, [PAGE]: "<p>one</p>\n<p>two</p>\n" });
  assert.deepEqual(compareDirs(a, b), []);
});

test("a changed JSON value is reported with its path", () => {
  const a = folder({ [ROWS]: rows("6:30 pm") });
  const b = folder({ [ROWS]: rows("7:00 pm") });
  const diffs = compareDirs(a, b);
  assert.equal(diffs.length, 1);
  assert.equal(formatDiff(diffs[0]), "rows/ms-coast/2027/2027-01-02.json: [3].timeText");
  assert.equal(diffs[0].before, "6:30 pm");
  assert.equal(diffs[0].after, "7:00 pm");
});

test("a key on one side only and a non-identifier key are named in the path", () => {
  const a = folder({ "gate/2027.json": { "krewe-of-a": ["2027-01-02"], b: [] } });
  const b = folder({ "gate/2027.json": { "krewe-of-a": ["2027-01-03"] } });
  assert.deepEqual(compareDirs(a, b).map(formatDiff), ['gate/2027.json: ["krewe-of-a"][0]', "gate/2027.json: b"]);
});

test("a changed text line is reported with its line number", () => {
  const a = folder({ [PAGE]: "<p>one</p>\n<p>two</p>\n<p>three</p>\n" });
  const b = folder({ [PAGE]: "<p>one</p>\n<p>TWO</p>\n<p>three</p>\n" });
  const diffs = compareDirs(a, b);
  assert.equal(diffs.length, 1);
  assert.equal(formatDiff(diffs[0]), `${PAGE}: line 2`);
  assert.equal(diffs[0].before, "<p>two</p>");
  assert.equal(diffs[0].after, "<p>TWO</p>");
});

test("a file on one side only is listed", () => {
  const a = folder({ "ics/a-2027.ics": "BEGIN:VCALENDAR\n", "svg/card/a.svg": "<svg/>\n" });
  const b = folder({ "ics/a-2027.ics": "BEGIN:VCALENDAR\n", "ics/b-2027.ics": "BEGIN:VCALENDAR\n" });
  assert.deepEqual(compareDirs(a, b).map(formatDiff), ["ics/b-2027.ics: only in after", "svg/card/a.svg: only in before"]);
});

test("explain matches path globs, groups the explained by reason and returns the rest", () => {
  const diffs = [
    { file: "gate/2027.json", at: '["a"][0]', before: undefined, after: "2027-01-02" },
    { file: "gate/2028.json", at: '["a"][0]', before: undefined, after: "2028-01-02" },
    { file: "html/parade/a-2027.html", at: "line 9", before: "x", after: "y" },
    { file: "rows/ms-coast/2027/2027-01-02.json", at: "[0].timeText", before: "1", after: "2" },
  ];
  const got = explain(diffs, [
    { path: "gate/*.json", reason: "Expected dates the backend gains." },
    { path: "html/**/a-*.html", reason: "A page wording change." },
  ]);
  assert.deepEqual(got.explained, [
    { reason: "Expected dates the backend gains.", diffs: [diffs[0], diffs[1]] },
    { reason: "A page wording change.", diffs: [diffs[2]] },
  ]);
  assert.deepEqual(got.unexplained, [diffs[3]]);
  assert.deepEqual(explain(diffs, [{ path: "gate/*", reason: "r" }]).unexplained, [diffs[2], diffs[3]], "* does not cross a folder");
});

test("the summary line counts files, not differences", () => {
  const diffs = [
    { file: "gate/2027.json", at: "a", before: 1, after: 2 },
    { file: "gate/2027.json", at: "b", before: 1, after: 2 },
    { file: "html/regions.html", at: "line 1", before: "a", after: "b" },
  ];
  const ex = explain(diffs, [{ path: "gate/*.json", reason: "r" }]);
  assert.equal(summaryLine(10, diffs, ex), "10 files compared, 2 differ (1 explained, 1 unexplained)");
  assert.equal(summaryLine(4, [], explain([], [])), "4 files compared, 0 differ (0 explained, 0 unexplained)");
});

test("pickAdapter is legacy without lib/occurrences.mjs and model with it", () => {
  const repo = folder({ "lib/season.mjs": "export {};\n" });
  assert.equal(pickAdapter(repo), "legacy");
  writeFileSync(join(repo, "lib", "occurrences.mjs"), "export {};\n");
  assert.equal(pickAdapter(repo), "model");
});

test("gateWindow runs from the first of December before the season to the middle of March, inclusive", () => {
  const days = gateWindow("2027");
  assert.equal(days[0], "2026-12-01");
  assert.equal(days.at(-1), "2027-03-15");
  assert.equal(days.length, 31 + 31 + 28 + 15);
  assert.ok(days.includes("2027-02-28") && !days.includes("2027-02-29"));
  assert.equal(gateWindow("2028").length, 31 + 31 + 29 + 15, "a leap year has a February 29");
});

test("the seasons are every written season plus the newest plus one, as strings", () => {
  assert.deepEqual(seasonsFor(["2027", "2025", "2026", "2027"]), ["2025", "2026", "2027", "2028"]);
  assert.deepEqual(seasonsFor([2026]), ["2026", "2027"]);
});

test("exportRef writes the ref's files and leaves the repository's index and status alone", () => {
  const repo = join(base, "repo");
  mkdirSync(join(repo, "sub"), { recursive: true });
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  git("-c", "init.defaultBranch=main", "init", "-q");
  writeFileSync(join(repo, "a.txt"), "one\n");
  writeFileSync(join(repo, "sub", "b.json"), "{}\n");
  git("add", "a.txt", "sub/b.json");
  const tree = git("write-tree").trim();
  writeFileSync(join(repo, "a.txt"), "changed after the tree was written\n");
  const index = readFileSync(join(repo, ".git", "index"));
  const status = git("status", "--porcelain");
  const dir = join(base, "export");
  const got = exportRef(tree, dir, { cwd: repo });
  assert.equal(got.sha, tree);
  assert.equal(got.tree, join(dir, "tree"));
  assert.equal(readFileSync(join(dir, "tree", "a.txt"), "utf8"), "one\n");
  assert.equal(readFileSync(join(dir, "tree", "sub", "b.json"), "utf8"), "{}\n");
  assert.deepEqual(readFileSync(join(repo, ".git", "index")), index);
  assert.equal(git("status", "--porcelain"), status);
  writeFileSync(join(dir, "tree", "stale.txt"), "left from an earlier export\n");
  exportRef(tree, dir, { cwd: repo });
  assert.equal(existsSync(join(dir, "tree", "stale.txt")), false, "a second export starts from an empty folder");
});

test("check-fixtures: update writes the golden, a clean check passes, a changed line or a CRLF checkout is handled", async () => {
  const golden = join(base, "golden");
  const missing = await checkFixtures({ golden });
  assert.equal(missing.code, 1);
  assert.match(missing.lines.join("\n"), /no golden snapshot.*--update/);

  const made = await checkFixtures({ golden, update: true });
  assert.equal(made.code, 0, made.lines.join("\n"));
  assert.ok(existsSync(join(golden, "current.json")));
  const clean = await checkFixtures({ golden });
  assert.equal(clean.code, 0, clean.lines.join("\n"));
  assert.match(clean.lines.at(-1), /files compared, 0 differ \(0 explained, 0 unexplained\)/);

  const page = join(golden, "html", "regions.html");
  const text = readFileSync(page, "utf8");
  writeFileSync(page, text.replaceAll("\n", "\r\n"));
  assert.equal((await checkFixtures({ golden })).code, 0, "line ends alone are not a difference");

  writeFileSync(page, text.replace(/<h1[^>]*>/, "<h1 class=\"changed\">"));
  const changed = await checkFixtures({ golden });
  assert.equal(changed.code, 1);
  assert.match(changed.lines.join("\n"), /html\/regions\.html: line \d+/);
  assert.match(changed.lines.at(-1), /1 differ \(0 explained, 1 unexplained\)/);

  const again = await checkFixtures({ golden, update: true });
  assert.equal(again.code, 0);
  assert.equal(readFileSync(page, "utf8"), text);
});

test("check-fixtures reads the fixture's own routes and runs twice to the same bytes", async () => {
  const a = join(base, "twice-a");
  const b = join(base, "twice-b");
  await checkFixtures({ golden: a, update: true });
  await checkFixtures({ golden: b, update: true });
  assert.deepEqual(compareDirs(a, b), []);
  assert.match(readFileSync(join(a, "html", "card", "fx-offset.html"), "utf8"), /./, "the synthetic route draws a card");
});

test("check-fixtures: the committed golden matches the model adapter, About carries the generated privacy line", async () => {
  const res = await checkFixtures();
  assert.equal(res.code, 0, res.lines.join("\n"));
  const about = readFileSync(join(FIXTURE_GOLDEN, "html", "about", "fx-2026.html"), "utf8");
  assert.doesNotMatch(about, /<p><\/p>/);
  assert.match(about, /Your position never leaves your phone/);
  for (const line of ["Free to use.", "Made by the test group", "Browse the source", "Support the project", "Data for other sites and programs"]) {
    assert.ok(about.includes(line), line);
  }
  assert.match(about, /: \d+ parades?, \d+ confirmed, \d+ expected/);
});

test("snapshot --flags: every flag on differs from every flag off, and two runs with the same flags match", async () => {
  const snap = async (name, flags) => {
    const out = join(base, name);
    const log = console.log;
    console.log = () => {};
    try { assert.equal(await main(["snapshot", out, "--model", FIXTURE_MODEL, "--flags", flags]), 0); } finally { console.log = log; }
    return out;
  };
  const [none, all, again] = [await snap("flags-none", "none"), await snap("flags-all", "all"), await snap("flags-all-2", "all")];
  assert.ok(compareDirs(none, all).length > 0, "a flag changes the output");
  assert.deepEqual(compareDirs(all, again), []);
});

// The tree as it stood before the legend moved out of lib/map-data.mjs: the legend words and the loop
// test sit inside map-data.mjs and lib/map-legend.mjs does not exist.
const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
function preSplitTree() {
  const dir = join(base, `pre-split-${n++}`);
  cpSync(join(REPO_ROOT, "lib"), join(dir, "lib"), { recursive: true });
  cpSync(join(REPO_ROOT, "site"), join(dir, "site"), { recursive: true });
  mkdirSync(join(dir, "data"), { recursive: true });
  cpSync(join(REPO_ROOT, "data", "flags.json"), join(dir, "data", "flags.json"));
  const legend = readFileSync(join(dir, "lib", "map-legend.mjs"), "utf8");
  rmSync(join(dir, "lib", "map-legend.mjs"));
  const edit = (path, fn) => writeFileSync(path, fn(readFileSync(path, "utf8")));
  edit(join(dir, "lib", "map-data.mjs"), (t) => [t.replace('import { isLoop } from "./map-legend.mjs";\n', ""), legend].join("\n"));
  for (const f of readdirSync(join(dir, "lib")).filter((name) => name.endsWith(".mjs"))) {
    edit(join(dir, "lib", f), (t) => t.replaceAll("./map-legend.mjs", "./map-data.mjs").replace('"map-legend.mjs", ', ""));
  }
  edit(join(dir, "lib", "packs.mjs"), (t) => t.replace('["walk-rings.mjs", "map-data.mjs"]', '["walk-rings.mjs"]'));
  return dir;
}

test("snapshot of a tree from before the split: the legend comes from map-data.mjs, and the screens match the split tree's", async () => {
  const pre = preSplitTree();
  assert.equal(existsSync(join(pre, "lib", "map-legend.mjs")), false);
  assert.equal(pickAdapter(pre), "model");
  const snap = async (name, repo) => {
    const out = join(base, name);
    const log = console.log;
    console.log = () => {};
    try { assert.equal(await main(["snapshot", out, "--repo", repo, "--model", FIXTURE_MODEL, "--flags", "all"]), 0); } finally { console.log = log; }
    return out;
  };
  const before = await snap("pre-split-snap", pre);
  const head = await snap("split-snap", REPO_ROOT);
  assert.deepEqual(compareDirs(before, head), []);
  assert.ok(readdirSync(head).some((f) => f === "html"), "the screens are in the comparison");
});
