import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { reportName } from "../scripts/ci/report-name.mjs";
import { JOBS, LIMIT, commentBody, findPr, foldLong, resultsFromJobs } from "../scripts/ci/pr-comment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the phone check writes report-phone unless REPORT names another", () => {
  assert.equal(reportName({}), "phone");
  assert.equal(reportName({ REPORT: "" }), "phone");
  assert.equal(reportName({ REPORT: "flags" }), "flags");
});

test("a report name that is not a plain word is refused", () => {
  for (const bad of ["../x", "a/b", "a b", "x.md"]) assert.throws(() => reportName({ REPORT: bad }), /REPORT/);
});

test("the pull request comment lists the flags and migrations checks", () => {
  const env = { ...process.env, DRY_RUN: "1", RUN_URL: "https://example.test/run", SHA: "abcdef0123", RESULT_FLAGS: "success", RESULT_MIGRATIONS: "failure" };
  const out = execFileSync(process.execPath, ["scripts/ci/pr-comment.mjs"], { cwd: root, env, encoding: "utf8" });
  assert.match(out, /\| 🟢 pass \| Every flag on \|/);
  assert.match(out, /\| 🔴 \*\*fail\*\* \| Database migrations \|/);
  assert.match(out, /1 of 10 checks failing/);
});

test("the comment takes job results from the API by each job's name in ci.yml", () => {
  const results = resultsFromJobs([
    { name: "Code and data", conclusion: "success" },
    { name: "Every flag on", conclusion: "timed_out" },
    { name: "Public record", conclusion: "cancelled" },
  ]);
  assert.equal(results.CODE, "success");
  assert.equal(results.FLAGS, "failure");
  assert.equal(results.RECORD, "cancelled");
  assert.equal(results.SEASON, "skipped");
  const ciYml = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const j of JOBS) assert.match(ciYml, new RegExp(`^    name: ${j.job}$`, "m"), j.job);
});

test("the comment finds the open pull request by head commit and the repository it came from", () => {
  const pulls = [
    { number: 7, head: { sha: "a1", repo: { full_name: "someone/fork" } } },
    { number: 8, head: { sha: "a1", repo: { full_name: "owner/repo" } } },
  ];
  assert.equal(findPr(pulls, "a1", "someone/fork"), 7);
  assert.equal(findPr(pulls, "a1", "owner/repo"), 8);
  assert.equal(findPr(pulls, "b2", "owner/repo"), null);
});

test("a long folded block points at the run's summary page; a short one stays", () => {
  const long = `<details><summary>Every parade on a timeline</summary>\n\n${"| row |\n".repeat(400)}</details>`;
  const short = "<details><summary>How the dates are labelled</summary>\n\nshort\n</details>";
  const out = foldLong(`intro\n\n${long}\n\n${short}\n`, "https://example.test/run");
  assert.match(out, /\*Every parade on a timeline: on \[the run's summary page\]\(https:\/\/example\.test\/run\)\.\*/);
  assert.ok(!out.includes("| row |"));
  assert.ok(out.includes(short));
});

test("the comment stays under GitHub's limit, dropping passing sections before failing ones", () => {
  const big = (n) => Array.from({ length: n }, (_, i) => `line ${i} ${"x".repeat(60)}`).join("\n");
  const results = JOBS.map((j, i) => ({ ...j, result: i === 0 ? "failure" : "success", md: `## ${j.job}\n\nHeadline for ${j.job}.\n\n${big(150)}\n` }));
  const body = commentBody({ results, sha: "abcdef0", runUrl: "https://example.test/run" });
  assert.ok(body.length <= LIMIT, `${body.length}`);
  assert.match(body, /<summary><b>Code and data<\/b><\/summary>/);
  assert.match(body, /Some sections left out for length/);
  assert.match(body, /\| 🟢 pass \| Public record \| Headline for Public record\. \|/);
});

test("the pull request comment gives each offline drill build its own result", () => {
  const env = { ...process.env, DRY_RUN: "1", RUN_URL: "https://example.test/run", SHA: "abcdef0123", RESULT_OFFLINE_DRILL: "success", RESULT_OFFLINE_DRILL_FLAGS: "failure" };
  const out = execFileSync(process.execPath, ["scripts/ci/pr-comment.mjs"], { cwd: root, env, encoding: "utf8" });
  assert.match(out, /\| 🟢 pass \| Offline drill \|/);
  assert.match(out, /\| 🔴 \*\*fail\*\* \| Offline drill, every flag on \|/);
});

test("the budget job builds every flag first, keeps that dist aside, and passes it as FLAGS_DIST", () => {
  const ciYml = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const start = ciYml.indexOf("\n  budget:\n");
  const job = ciYml.slice(start, ciYml.indexOf("\n  phone:\n", start));
  const all = job.indexOf("node scripts/build-site.mjs --flags=all");
  const move = job.indexOf('mv dist "$RUNNER_TEMP/all"');
  const none = job.indexOf("npm run build");
  assert.ok(all > 0, "the budget job builds --flags=all");
  assert.ok(move > all, "the every-flag dist moves aside after that build");
  assert.ok(none > move, "the flags-off build comes after the every-flag dist is kept");
  assert.match(job, /FLAGS_DIST: \$\{\{ runner\.temp \}\}\/all\s*$/m);
  assert.ok(job.indexOf("FLAGS_DIST") > none, "FLAGS_DIST is set on the budget step, after the builds");
});

for (const [job, next, flags] of [["offline-drill", "offline-drill-flags", null], ["offline-drill-flags", "live", "--flags=all"]]) {
  test(`the ${job} job drills the update from main's build to this one`, () => {
    const ciYml = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
    const start = ciYml.indexOf(`\n  ${job}:\n`);
    const text = ciYml.slice(start, ciYml.indexOf(`\n  ${next}:\n`, start));
    assert.ok(start > 0, `${job} is in ci.yml`);
    assert.match(text, /fetch-depth: 2\b/);
    const own = text.indexOf("node scripts/ci/offline-drill.mjs\n");
    const base = text.indexOf("node scripts/ci/build-base.mjs");
    const before = text.indexOf('node scripts/ci/offline-drill.mjs --before "$RUNNER_TEMP/base/dist"');
    assert.ok(own > 0, "the existing drill run stays");
    assert.ok(base > own, "main is built after the existing run");
    assert.ok(before > base, "the --before run comes after main's build");
    const call = text.slice(base, text.indexOf("\n", base));
    assert.equal(call, flags ? `node scripts/ci/build-base.mjs ${flags}` : "node scripts/ci/build-base.mjs", "main is built with the same flags as this change");
    assert.match(text.slice(base - 120, base), /id: base/);
    assert.match(text.slice(before - 120, before), /if: steps\.base\.outputs\.built == 'true'/);
    assert.doesNotMatch(text, /git worktree add/, "the parent build lives in the shared helper only");
  });
}

test("build-base: builds the parent in a worktree with the given flags and reports built=true only when it built", async () => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { buildBase } = await import("../scripts/ci/build-base.mjs");
  const root = mkdtempSync(join(tmpdir(), "build-base-"));
  const log = console.log;
  const lines = [];
  console.log = (l) => lines.push(l);
  try {
    mkdirSync(join(root, ".cache"));
    writeFileSync(join(root, ".cache", "x"), "x");
    const dir = join(root, "base");
    const out = join(root, "out");
    const seen = [];
    const run = (cmd, args) => {
      seen.push([cmd, ...args].join(" "));
      if (cmd === "git") {
        mkdirSync(join(dir, "tools", "minify"), { recursive: true });
        writeFileSync(join(dir, "tools", "minify", "package.json"), "{}");
      }
    };
    assert.equal(buildBase({ root, dir, flags: ["--flags=all"], out, run }), true);
    assert.equal(readFileSync(out, "utf8"), "built=true\n");
    assert.equal(readFileSync(join(dir, ".cache", "x"), "utf8"), "x", "the map cache is copied in");
    assert.equal(seen[0], `git worktree add --detach ${dir} HEAD^1`);
    assert.equal(seen.at(-1), "node scripts/build-site.mjs --flags=all");
    assert.ok(seen.some((s) => s.startsWith("npm ci --prefix tools/minify")), "the minifier is installed");
    // a build that fails: a notice, no success output
    const out2 = join(root, "out2");
    const bad = buildBase({ root, dir: join(root, "base2"), flags: [], out: out2, run: (cmd) => { if (cmd === "node") throw new Error("boom"); } });
    assert.equal(bad, false);
    assert.throws(() => readFileSync(out2, "utf8"), /ENOENT/);
    assert.ok(lines.some((l) => /^::notice::main did not build/.test(l)));
  } finally {
    console.log = log;
    rmSync(root, { recursive: true, force: true });
  }
});
