// The model rules that CI enforces: nothing reads a series' seasons or the legacy years except
// through lib/occurrences.mjs, and a route history file is never deleted. Samples are built from
// pieces so this file holds no read itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isAllowed, findReads, scanFiles, lostHistory, isOldFilesAllowed, findOldFiles, scanOldFiles } from "../scripts/ci/model-rules.mjs";

const dot = ".";
const notCI = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "CI" && k !== "GITHUB_ACTIONS"));
const read = (word) => `const x = series${dot}${word};`;

test("a property read of seasons or years is flagged, each with its line", () => {
  assert.deepEqual(findReads(`a\n${read("seasons")}\nb\n${read("years")}\n`), [2, 4]);
  assert.deepEqual(findReads(`const x = series?${dot}seasons ?? {};`), [1]);
  assert.deepEqual(findReads(`const x = p${dot}years?.[2027];`), [1]);
});

test("a bracket read with a quoted name is flagged", () => {
  const indexed = (quote, word, gap = "") => `const x = series[${gap}${quote}${word}${quote}${gap}];`;
  assert.deepEqual(findReads(indexed('"', "seasons")), [1]);
  assert.deepEqual(findReads(indexed("'", "years", " ")), [1]);
  assert.deepEqual(findReads(indexed("`", "seasons")), [1]);
  assert.deepEqual(findReads(indexed('"', "seasonsOf")), []);
});

test("a builder object key, a spread of a local and a longer name are not reads", () => {
  assert.deepEqual(findReads(`series({ id: "a", seasons: { 2027: { runs: [] } } });`), []);
  assert.deepEqual(findReads(`const all = [${dot}${dot}${dot}seasons, 1];`), []);
  assert.deepEqual(findReads(read("seasonsOf")), []);
  assert.deepEqual(findReads(read("yearsAgo")), []);
});

test("the allowed files are the occurrences module, the checker, migrations, one-off scripts and fixtures", () => {
  for (const f of ["lib/occurrences.mjs", "lib/check-data.mjs", "scripts/migrations/2026-12-10-model.mjs", "scripts/data-fixes/x.mjs",
    "scripts/research/y.mjs", "tests/occurrences.test.mjs", "tests/check-data.test.mjs", "tests/migration.test.mjs", "tests/fixtures/build.mjs",
    "tests/fixtures/equivalence/model/data/edition.json", "scripts/ci/equivalence/adapter-legacy.mjs"]) assert.equal(isAllowed(f), true, f);
  for (const f of ["lib/occurrences2.mjs", "scripts/ci/equivalence/adapter-model.mjs", "scripts/ci/season-report.mjs", "tests/season.test.mjs", "lib/season.mjs", "worker/src/index.mjs", "site/app.mjs"]) {
    assert.equal(isAllowed(f), false, f);
  }
});

test("scanFiles lists file:line for each read outside the allowed files and skips the allowed and other kinds", () => {
  const files = {
    "lib/a.mjs": `ok\n${read("seasons")}\n`,
    "lib/occurrences.mjs": read("seasons"),
    "tests/fixtures/build.mjs": read("years"),
    "site/b.js": `${read("years")}\n${read("seasons")}`,
    "docs/data-format.md": read("seasons"),
    "package.json": read("seasons"),
    "lib/clean.mjs": "const x = 1;",
  };
  assert.deepEqual(scanFiles(Object.keys(files), (f) => files[f]), ["lib/a.mjs:2", "site/b.js:1", "site/b.js:2"]);
});

// Samples are built from pieces so this file holds no mention of the old files itself.
const oldName = (dir = "") => `${dir}${["parades", "json"].join(".")}`;
const oldSite = ["data/site", "json"].join(".");

test("rule 3: a mention of an old data file is flagged with its line, comments included", () => {
  assert.deepEqual(findOldFiles(`a\nconst f = "data/${oldName()}";\n// see ${oldSite}\n`), [2, 3]);
  assert.deepEqual(findOldFiles(`fetch("/data/r/ms-coast/${oldName()}")`), [1]);
  assert.deepEqual(findOldFiles("const f = 'data/edition.json'; const g = 'data/regions/ms-coast/series.json';"), []);
});

test("rule 3: one-off records, fixtures and the old-tree reader may name them; other code may not", () => {
  for (const f of ["scripts/migrations/2026-12-events-with-runs.mjs", "scripts/data-fixes/x.mjs", "scripts/research/y.mjs", "scripts/fixtures/z.mjs",
    "scripts/github/seed-issues.mjs", "tests/fixtures/build.mjs", "tests/migration.test.mjs", "scripts/ci/equivalence/adapter-legacy.mjs"]) assert.equal(isOldFilesAllowed(f), true, f);
  for (const f of ["lib/view-model.mjs", "lib/data-files.mjs", "scripts/ci/phone.mjs", "scripts/season.mjs", "worker/src/index.mjs", "site/app.mjs", "tests/season.test.mjs"]) {
    assert.equal(isOldFilesAllowed(f), false, f);
  }
});

test("rule 3: scanOldFiles lists file:line outside the allowed files and skips other kinds", () => {
  const files = {
    "lib/a.mjs": `ok\nconst f = "${oldName("data/")}";\n`,
    "scripts/data-fixes/x.mjs": oldName("data/"),
    "docs/data-format.md": oldName("data/"),
    "scripts/ci/b.mjs": `// ${oldSite}`,
  };
  assert.deepEqual(scanOldFiles(Object.keys(files), (f) => files[f]), ["lib/a.mjs:2", "scripts/ci/b.mjs:1"]);
});

test("lostHistory names each route history file the base had and the head lacks", () => {
  const base = ["data/routes/history/a.2026.geojson", "data/routes/history/b.2025.geojson", "data/routes/a.geojson"];
  assert.deepEqual(lostHistory(base, ["data/routes/history/a.2026.geojson", "data/routes/history/c.2027.geojson"]), ["data/routes/history/b.2025.geojson"]);
  assert.deepEqual(lostHistory([], []), []);
});

test("the script passes on a clean tree, fails with file:line on a planted read, and notes a missing origin/main", () => {
  const script = fileURLToPath(new URL("../scripts/ci/model-rules.mjs", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "mambo-rules-"));
  try {
    const git = (...a) => execFileSync("git", ["-C", dir, "-c", "core.autocrlf=false", "-c", "user.name=test", "-c", "user.email=", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
    git("init", "-q");
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "a.mjs"), "export const a = 1;\n");
    git("add", "-A");
    git("commit", "-qm", "one");
    const run = () => {
      try { return { code: 0, out: execFileSync(process.execPath, [script, "--repo", dir], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: notCI }) }; }
      catch (err) { return { code: err.status, out: `${err.stdout}${err.stderr}` }; }
    };
    const clean = run();
    assert.equal(clean.code, 0, clean.out);
    assert.match(clean.out, /history check skipped/);
    writeFileSync(join(dir, "lib", "a.mjs"), `export const a = 1;\n${read("seasons")}\n`);
    git("add", "-A");
    const planted = run();
    assert.equal(planted.code, 1);
    assert.match(planted.out, /lib\/a\.mjs:2/);
    writeFileSync(join(dir, "lib", "a.mjs"), `export const a = "${oldName("data/")}";\n`);
    git("add", "-A");
    const oldFile = run();
    assert.equal(oldFile.code, 1);
    assert.match(oldFile.out, /lib\/a\.mjs:1: names an old data file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("in CI the route history check fetches main when it is missing, and fails closed when it cannot", () => {
  const script = fileURLToPath(new URL("../scripts/ci/model-rules.mjs", import.meta.url));
  const root = mkdtempSync(join(tmpdir(), "mambo-rules-ci-"));
  const dir = join(root, "work");
  const remote = join(root, "remote.git");
  try {
    const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "core.autocrlf=false", "-c", "user.name=test", "-c", "user.email=", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    mkdirSync(dir);
    git(dir, "init", "-q", "-b", "main");
    mkdirSync(join(dir, "data", "routes", "history"), { recursive: true });
    writeFileSync(join(dir, "data", "routes", "history", "x.2026.geojson"), "{}\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "one");
    git(root, "clone", "-q", "--bare", dir, remote);
    git(dir, "rm", "-q", "data/routes/history/x.2026.geojson");
    git(dir, "commit", "-qm", "two");
    const run = () => {
      try { return { code: 0, out: execFileSync(process.execPath, [script, "--repo", dir], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...notCI, CI: "true" } }) }; }
      catch (err) { return { code: err.status, out: `${err.stdout}${err.stderr}` }; }
    };
    const noBase = run();
    assert.equal(noBase.code, 1, noBase.out);
    assert.match(noBase.out, /origin\/main is not available/);
    git(dir, "remote", "add", "origin", remote);
    const fetched = run();
    assert.equal(fetched.code, 1, fetched.out);
    assert.match(fetched.out, /x\.2026\.geojson: a route history file that exists on main is missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
