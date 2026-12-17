import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { workflowProblems, dependabotProblems, guardedFiles, repoProblems } from "../scripts/ci/workflows.mjs";

// The tracked-file checks need git; the data change check runs every test on a plain copy without it.
const inGit = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: fileURLToPath(new URL("..", import.meta.url)) }).status === 0;
const tracked = { skip: !inGit && "not a git checkout" };

const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const good = `name: X
on:
  push:
permissions: {}
jobs:
  a:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@${SHA} # v7.0.1
        with:
          persist-credentials: false
`;

test("a pinned, least-permission workflow has no problems", () => {
  assert.deepEqual(workflowProblems("ci.yml", good), []);
});

test("a uses: that is not an at sign plus 40 hex characters is a problem", () => {
  for (const ref of ["actions/checkout@v7", "actions/checkout@main", `actions/checkout@${SHA.slice(0, 39)}`, `actions/checkout@${SHA}0`, "actions/checkout"]) {
    const problems = workflowProblems("ci.yml", good.replace(`actions/checkout@${SHA}`, ref));
    assert.equal(problems.length, 1, ref);
    assert.match(problems[0], /ci\.yml/);
    assert.match(problems[0], /not pinned/);
  }
});

test("a local action needs no pin", () => {
  assert.deepEqual(workflowProblems("ci.yml", good + "      - uses: ./.github/actions/thing\n"), []);
});

test("pull_request_target anywhere is a problem", () => {
  const problems = workflowProblems("ci.yml", good.replace("  push:", "  pull_request_target:"));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /pull_request_target/);
});

test("a workflow file with no top-level permissions line is a problem", () => {
  const problems = workflowProblems("ci.yml", good.replace("permissions: {}\n", ""));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /top-level permissions/);
});

test("top-level permissions must be exactly {} (each job lists its own)", () => {
  const broad = workflowProblems("ci.yml", good.replace("permissions: {}\n", "permissions: write-all\n"));
  assert.equal(broad.length, 1);
  assert.match(broad[0], /permissions: \{\}/);
  const listed = workflowProblems("ci.yml", good.replace("permissions: {}\n", "permissions:\n  contents: read\n"));
  assert.equal(listed.length, 1);
});

const prWithSecret = (extra = "") => `name: P
on:
  pull_request:
permissions: {}
jobs:
  a:
    ${extra}runs-on: ubuntu-latest
    steps:
      - run: echo
        env:
          T: \${{ secrets.CLOUDFLARE_API_TOKEN }}
`;

test("a pull_request workflow that reads a CLOUDFLARE secret must exclude forks in the same file", () => {
  const problems = workflowProblems("p.yml", prWithSecret());
  assert.equal(problems.length, 1);
  assert.match(problems[0], /fork/);
  const guarded = prWithSecret("if: github.event.pull_request.head.repo.full_name == github.repository\n    ");
  assert.deepEqual(workflowProblems("p.yml", guarded), []);
});

test("the fork check also applies when pull_request is listed inline", () => {
  const text = prWithSecret().replace("on:\n  pull_request:", "on: [push, pull_request]");
  assert.equal(workflowProblems("p.yml", text).length, 1);
});

test("a secret in a workflow with no pull_request trigger needs no fork check", () => {
  const text = prWithSecret().replace("  pull_request:", "  workflow_dispatch:");
  assert.deepEqual(workflowProblems("p.yml", text), []);
});

const afterRun = good.replace("  push:", "  workflow_run:\n    workflows: [CI]");

test("a workflow_run workflow may not check out the run's head or read a CLOUDFLARE secret", () => {
  assert.deepEqual(workflowProblems("w.yml", afterRun), []);
  const head = afterRun.replace("persist-credentials: false", "persist-credentials: false\n          ref: ${{ github.event.workflow_run.head_sha }}");
  assert.match(workflowProblems("w.yml", head).join(), /check out the run's head/);
  const secret = afterRun + "        env:\n          T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n";
  assert.match(workflowProblems("w.yml", secret).join(), /CLOUDFLARE secret/);
});

test("a workflow_run workflow held to pushes on this repository may do both (the deploy)", () => {
  const held = afterRun.replace("    runs-on:", "    if: github.event.workflow_run.event == 'push' && github.event.workflow_run.head_repository.full_name == github.repository\n    runs-on:")
    .replace("persist-credentials: false", "persist-credentials: false\n          ref: ${{ github.event.workflow_run.head_sha }}") + "        env:\n          T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n";
  assert.deepEqual(workflowProblems("w.yml", held), []);
});

test("a standalone 32-hex string is a problem, a 40-hex SHA is not", () => {
  const id = "0123456789abcdef0123456789abcdef";
  const problems = workflowProblems("ci.yml", good + `      - run: echo ${id}\n`);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /32/);
  assert.equal(workflowProblems("wrangler.jsonc", `{ "account_id": "${id}" }`).length, 1);
  assert.deepEqual(workflowProblems("wrangler.jsonc", '{ "name": "x" }'), []);
});

test("wrangler config files are not held to the workflow-only rules", () => {
  assert.deepEqual(workflowProblems("wrangler.jsonc", '{ "name": "x", "uses": "y" }'), []);
});

test("guardedFiles picks the tracked workflows and wrangler configs, never the local one", () => {
  const listed = [
    ".github/workflows/ci.yml",
    ".github/workflows/readme.md",
    ".github/dependabot.yml",
    "wrangler.jsonc",
    "wrangler.preview.jsonc",
    "worker/wrangler.jsonc",
    "worker/wrangler.local.jsonc",
    "docs/wrangler.jsonc",
  ];
  assert.deepEqual(guardedFiles(listed), [
    ".github/workflows/ci.yml",
    "wrangler.jsonc",
    "wrangler.preview.jsonc",
    "worker/wrangler.jsonc",
  ]);
});

test("every tracked workflow and wrangler config passes the guard", tracked, () => {
  assert.deepEqual(repoProblems().filter((p) => !p.startsWith("dependabot.yml")), []);
});

const dependabot = `version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: monthly
  - package-ecosystem: npm
    directory: /tools/deploy
    schedule:
      interval: monthly
  - package-ecosystem: npm
    directory: /tools/minify
    schedule:
      interval: monthly
`;

test("dependabot: the expected file has no problems", () => {
  assert.deepEqual(dependabotProblems(dependabot), []);
  const flow = dependabot.replaceAll(/schedule:\n\s+interval: monthly/g, "schedule: { interval: monthly }");
  assert.deepEqual(dependabotProblems(flow), []);
});

test("dependabot: version 2 is required", () => {
  const problems = dependabotProblems(dependabot.replace("version: 2", "version: 1"));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /version: 2/);
});

test("dependabot: github-actions at /, npm at /tools/deploy and /tools/minify are required, each monthly", () => {
  assert.equal(dependabotProblems(dependabot.replace("github-actions", "cargo")).length, 1);
  assert.equal(dependabotProblems(dependabot.replace("/tools/deploy", "/other")).length, 1);
  assert.equal(dependabotProblems(dependabot.replace("/tools/minify", "/other")).length, 1);
  assert.equal(dependabotProblems("version: 2\nupdates: []\n").length, 3);
  const weekly = dependabot.replace("interval: monthly", "interval: weekly");
  assert.equal(dependabotProblems(weekly).length, 1);
  assert.match(dependabotProblems(weekly)[0], /monthly/);
});

test("dependabot: an npm entry at / is a problem, the root has no dependencies", () => {
  const text = dependabot + "  - package-ecosystem: npm\n    directory: /\n    schedule:\n      interval: monthly\n";
  const problems = dependabotProblems(text);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no dependencies/);
});

test("repoProblems reads the file list from the git it is given", () => {
  const seen = [];
  const git = (args) => { seen.push(args.join(" ")); return "README.md\n"; };
  assert.deepEqual(repoProblems(undefined, { git }), ["dependabot.yml: missing"]);
  assert.deepEqual(seen, ["ls-files"]);
});

test("the tracked .github/dependabot.yml passes its check", tracked, () => {
  assert.deepEqual(repoProblems().filter((p) => p.startsWith("dependabot.yml")), []);
});

test("deploy.yml: the map is optional while deploys are off, required once DEPLOY_ENABLED is true", () => {
  const text = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  // Condition first: `cond && '' || x` always gives x, because '' is falsy.
  assert.ok(text.includes("MAP_MODE: ${{ vars.DEPLOY_ENABLED != 'true' && '--optional' || '' }}"), "fetch-map mode");
  assert.ok(text.includes("MAPS: ${{ vars.DEPLOY_ENABLED != 'true' && 'optional' || 'required' }}"), "preflight maps");
  assert.match(text, /node scripts\/fetch-map\.mjs \$MAP_MODE\s*$/m);
  assert.match(text, /--maps "\$MAPS"/);
});

test("deploy.yml: the automatic rollback also covers a Worker whose deploy step was cancelled", () => {
  const text = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.ok(text.includes('[ "$ran" = "success" ] || [ "$ran" = "failure" ] || [ "$ran" = "cancelled" ] || continue'));
});

// Each run: value, a one-line one or the indented block under `run: |`.
function runValues(lines) {
  const out = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(line);
    if (!m) return;
    const indent = m[1].length + (line.slice(m[1].length).startsWith("-") ? 2 : 0);
    const block = [m[2]];
    for (const next of lines.slice(i + 1)) {
      if (next.trim() && next.length - next.trimStart().length <= indent) break;
      block.push(next);
    }
    out.push({ at: i, text: block.join("\n") });
  });
  return out;
}

test("add-admin-key.yml: started by hand only, in production, never beside a deploy, inputs only through env", () => {
  const text = readFileSync(new URL("../.github/workflows/add-admin-key.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const lines = text.split("\n");
  const on = lines.findIndex((l) => l === "on:");
  assert.ok(on >= 0, "an on: block");
  const triggers = [];
  for (const l of lines.slice(on + 1)) {
    if (l.trim() && !/^\s/.test(l)) break;
    const m = /^ {2}([a-z_]+):/.exec(l);
    if (m) triggers.push(m[1]);
  }
  assert.deepEqual(triggers, ["workflow_dispatch"]);
  for (const input of ["hash", "id", "name", "label", "capabilities", "scope", "expires"]) {
    assert.match(text, new RegExp(`\\n {6}${input}:\\n {8}description: .+\\n {8}required: true\\n {8}type: string\\n`), input);
  }
  assert.match(text, /\n {6}name:\n {8}description: .*a device name, never a person's/i);
  assert.match(text, /^permissions: \{\}$/m);
  assert.match(text, /^ {4}environment: production$/m);
  assert.match(text, /^ {4}concurrency:\n {6}group: production\n {6}cancel-in-progress: false$/m);
  assert.match(text, /^ {4}if: vars\.DEPLOY_ENABLED == 'true'$/m);
  assert.deepEqual(workflowProblems("add-admin-key.yml", text), []);

  const runs = runValues(lines);
  for (const r of runs) assert.doesNotMatch(r.text, /\$\{\{\s*(github\.event\.)?inputs\./, `line ${r.at + 1}`);
  const at = (re) => runs.findIndex((r) => re.test(r.text));
  const sql = at(/node scripts\/admin\/key-sql\.mjs/);
  const config = at(/node scripts\/deploy\/worker-config\.mjs/);
  const execute = at(/d1 execute DB --remote --config worker\/wrangler\.local\.jsonc --file ci-out\/add-key\.sql --yes\b/);
  assert.ok(sql >= 0 && config >= 0 && execute >= 0, "the three steps");
  assert.ok(sql < execute && config < execute, "the inputs are checked and the config written before the database is touched");
  assert.equal(runs.filter((r) => /--remote/.test(r.text)).length, 1, "one remote call");
});

test("deploy.yml: the manual rollback comments on the deploy-failed issue, never replaces its body", () => {
  const text = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const job = text.slice(text.indexOf("\n  rollback:\n"), text.indexOf("\n  off:\n"));
  assert.ok(job.length > 0);
  assert.match(job, /keep-issue\.mjs --label deploy-failed --title "Deploy failed" --note --body-file "\$body"/);
  assert.ok(!job.includes("--open"));
});

test("source-watch.yml: runs daily, writes only from its job, pins every action, and commits only the notes", () => {
  const text = readFileSync(new URL("../.github/workflows/source-watch.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.deepEqual(workflowProblems("source-watch.yml", text), []);
  assert.match(text, /^ {4}- cron: "17 13 \* \* \*"$/m);
  assert.match(text, /^permissions: \{\}$/m);
  const job = text.slice(text.indexOf("\njobs:\n"));
  for (const line of ["contents: write", "pull-requests: write", "issues: write"]) {
    assert.match(job, new RegExp(`^ {6}${line}$`, "m"), line);
    assert.equal(text.split(line).length - 1, 1, `${line} only on the job`);
  }
  assert.match(job, /node scripts\/watch-sources\.mjs --daily --github/);
  assert.deepEqual(text.match(/git add .*/g), ["git add data/watch.json"]);
});

test("source-watch.yml: builds on the notes waiting in the open pull request, not only main's", () => {
  const text = readFileSync(new URL("../.github/workflows/source-watch.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const job = text.slice(text.indexOf("\njobs:\n"));
  const read = job.indexOf("git show FETCH_HEAD:data/watch.json");
  assert.ok(read > 0, "reads data/watch.json from the fetched bot branch");
  assert.match(job.slice(0, read), /git fetch [^\n]*origin bot\/source-watch/);
  assert.match(job, /node scripts\/watch-sources\.mjs --daily --github [^\n]*--notes "\$RUNNER_TEMP\/source-watch-pending\.json"/);
  assert.ok(read < job.indexOf("node scripts/watch-sources.mjs"), "the pending notes are read before the run");
});

const watchSteps = () => {
  const text = readFileSync(new URL("../.github/workflows/source-watch.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  return text.slice(text.indexOf("\njobs:\n")).split(/\n(?= {6}- )/);
};

test("source-watch.yml: the issue's reading is kept only after the pull request step, so a failed push sees the change again", () => {
  const steps = watchSteps();
  const run = steps.findIndex((s) => s.includes("--daily --github"));
  const pr = steps.findIndex((s) => s.includes("gh pr create"));
  const keep = steps.findIndex((s) => s.includes("--keep-snapshot"));
  assert.ok(run > 0 && pr > run && keep > pr, "run, then the pull request, then the keep step");
  assert.equal(keep, steps.length - 1, "the keep step is last");
  assert.match(steps[run], /--snapshot-out "\$RUNNER_TEMP\/source-watch-reading\.json"/);
  assert.match(steps[keep], /node scripts\/watch-sources\.mjs --keep-snapshot "\$RUNNER_TEMP\/source-watch-reading\.json" --github/);
  assert.doesNotMatch(steps[keep], /\bif:/, "runs only when every earlier step succeeded");
  assert.match(steps[keep], /GITHUB_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
});

test("source-watch.yml: an open pull request whose notes match main again is closed and its branch deleted", () => {
  const steps = watchSteps();
  const close = steps.findIndex((s) => s.includes("gh pr close"));
  const keep = steps.findIndex((s) => s.includes("--keep-snapshot"));
  assert.ok(close > 0 && close < keep, "closed before the reading is kept");
  const step = steps[close];
  assert.match(step, /if: steps\.run\.outputs\.close == 'true'/);
  assert.match(step, /gh pr list --head bot\/source-watch --base main --state open/);
  assert.match(step, /gh pr close "\$number" --comment "The notes match main again; nothing to merge\." --delete-branch/);
  assert.equal(step.split("gh pr close").length - 1, 1);
});

test("a nested workflow_run block under on: is read whole, and its siblings still count", () => {
  // Held to pushes on this repository, as the deploy is, so the secret is the pull_request trigger's problem only.
  const secret = "      - if: github.event.workflow_run.event == 'push' && github.event.workflow_run.head_repository.full_name == github.repository\n        run: echo ${{ secrets.CLOUDFLARE_API_TOKEN }}\n";
  const nested = "  workflow_run:\n    workflows: [CI]\n    types: [completed]\n    branches: [main]\n";
  const viaRun = good.replace("  push:\n", nested) + secret;
  assert.deepEqual(workflowProblems("d.yml", viaRun), []);
  const after = workflowProblems("d.yml", good.replace("  push:\n", nested + "  pull_request:\n") + secret);
  assert.equal(after.length, 1);
  assert.match(after[0], /runs on pull_request/);
  const before = workflowProblems("d.yml", good.replace("  push:\n", "  pull_request:\n" + nested) + secret);
  assert.equal(before.length, 1);
  assert.match(before[0], /runs on pull_request/);
});

const deployText = () => readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const jobOf = (text, name) => {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, name);
  const next = /\n {2}[a-z-]+:\n/.exec(text.slice(start + 1));
  return text.slice(start, next ? start + 1 + next.index : undefined);
};

test("deploy.yml: starts on a finished CI run on main or by hand, never on a push", () => {
  const text = deployText();
  const lines = text.split("\n");
  const on = lines.findIndex((l) => l === "on:");
  const names = [];
  for (const l of lines.slice(on + 1)) {
    if (l.trim() && !/^\s/.test(l)) break;
    const m = /^ {2}([a-z_]+):/.exec(l);
    if (m) names.push(m[1]);
  }
  assert.deepEqual(names, ["workflow_run", "workflow_dispatch"]);
  assert.match(text, /^ {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n/m);
  assert.deepEqual(workflowProblems("deploy.yml", text), []);
});

test("deploy.yml: the commit is DEPLOY_SHA, never github.sha, and every checkout in the deploying jobs uses it", () => {
  const text = deployText();
  assert.match(text, /^env:\n {2}DEPLOY_SHA: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}$/m);
  assert.equal(text.replaceAll("github.event.workflow_run.head_sha || github.sha", "").includes("github.sha"), false);
  for (const name of ["build", "offline-drill", "deploy"]) {
    const job = jobOf(text, name);
    const checkouts = job.match(/uses: actions\/checkout@/g) ?? [];
    assert.equal(checkouts.length, 1, name);
    assert.match(job, /uses: actions\/checkout@[0-9a-f]{40} # [^\n]*\n {8}with:\n {10}ref: \$\{\{ env\.DEPLOY_SHA \}\}\n/, name);
  }
  assert.ok(jobOf(text, "build").includes("MAMBO_COMMIT: ${{ env.DEPLOY_SHA }}"));
});

test("deploy.yml: CI must be green, on a push to main of this repository, before a CI-started deploy builds", () => {
  const text = deployText();
  const build = jobOf(text, "build");
  const cond = /\n {4}if: (.+)\n/.exec(build)[1];
  for (const part of [
    "github.event_name == 'workflow_run'",
    "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.event == 'push'",
    "github.event.workflow_run.head_branch == 'main'",
    "github.event.workflow_run.head_repository.full_name == github.repository",
  ]) assert.ok(cond.includes(part), part);
  assert.match(cond, /github\.event_name == 'workflow_dispatch' && inputs\.action != 'rollback'/);
  assert.match(jobOf(text, "deploy"), /\n {4}needs: \[build, offline-drill\]\n {4}if: vars\.DEPLOY_ENABLED == 'true' && \(github\.event_name == 'workflow_run' \|\| inputs\.action == 'deploy'\)\n/);
});

test("deploy.yml: the first deploy step checks main's tip and the live commit, on workflow_run only", () => {
  const deploy = jobOf(deployText(), "deploy");
  const first = deploy.slice(deploy.indexOf("    steps:\n"), deploy.indexOf("      - id: checkout"));
  assert.match(first, /gh api "repos\/\$REPO\/commits\/main" --jq \.sha/);
  assert.match(first, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(first, /https:\/\/mardigrasmambo\.app\/build\.json/);
  assert.match(first, /EVENT: \$\{\{ github\.event_name \}\}/);
  assert.match(first, /\[ "\$EVENT" = "workflow_run" \]/);
  assert.match(first, /is no longer the head of main/);
  assert.match(first, /already live; nothing to deploy/);
  assert.match(first, /CLOUDFLARE_D1_DATABASE_ID/);
  // Fail closed: an unread head of main stops the run red; never deploy blind.
  assert.match(first, /--jq \.sha\) \|\| \{ echo "::error::[^"]*"; exit 1; \}/);
  assert.match(first, /if \[ "\$DEPLOY_SHA" != "\$tip" \]; then\n\s+echo "ok=false"/);
  assert.match(first, /if \[ "\$live" = "\$DEPLOY_SHA" \]; then\n\s+echo "ok=false"/);
  assert.ok(first.trimEnd().endsWith('echo "ok=true" >> "$GITHUB_OUTPUT"'), "ok=true only after every check");
});

test("deploy.yml: only a real deploy takes the production queue; cancel-in-progress stays false", () => {
  const text = deployText();
  assert.match(text, /^concurrency:\n {2}group: >-\n {4}\$\{\{ \(github\.event_name == 'workflow_dispatch' \|\| \(/m);
  const block = /^concurrency:\n((?: {2}.*\n)+)/m.exec(text)[1];
  assert.ok(block.includes("&& 'production' || format('deploy-skip-{0}', github.run_id)"));
  for (const part of ["conclusion == 'success'", "workflow_run.event == 'push'", "head_branch == 'main'", "head_repository.full_name == github.repository"]) {
    assert.ok(block.includes(part), part);
  }
  assert.match(block, /^ {2}cancel-in-progress: false$/m);
});

test("season-data.yml: the bot's commit carries the README and the how-it-works page its refreshed spans are in", () => {
  const text = readFileSync(new URL("../.github/workflows/season-data.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const adds = text.match(/git add .*/g);
  assert.equal(adds.length, 1);
  assert.match(adds[0], /\bREADME\.md\b/);
  assert.match(adds[0], /\bdocs\/how-it-works\.md\b/);
  assert.match(adds[0], /\bdata\b/);
});
