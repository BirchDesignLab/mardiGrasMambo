// CI: the workflow guard. Every tracked workflow must pin each action to a full commit SHA, set
// top-level permissions, never use pull_request_target, and never hand a Cloudflare secret to a
// fork's pull request. A workflow_run workflow not held to pushes on this repository never checks
// out the run's head and holds no Cloudflare secret. No file may hold a bare 32-hex string (the shape of an account id).
// Also checks .github/dependabot.yml.
//   node scripts/ci/workflows.mjs     (exit 1 on any problem)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SAME_REPO = "github.event.pull_request.head.repo.full_name == github.repository";
// A workflow_run workflow that names both is held to pushes on this repository (the deploy).
const PUSH_ONLY = ["github.event.workflow_run.event == 'push'", "github.event.workflow_run.head_repository.full_name == github.repository"];

// What `on:` says, joined: the rest of the `on:` line and the indented lines under it.
function triggers(lines) {
  const at = lines.findIndex((l) => /^on:/.test(l));
  if (at < 0) return "";
  const out = [lines[at].slice(3)];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && !/^\s/.test(l)) break;
    out.push(l);
  }
  return out.join("\n");
}

export function workflowProblems(name, text) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  const isWorkflow = /\.ya?ml$/.test(name);

  if (/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/i.test(text)) {
    problems.push(`${name}: a bare 32-hex string (the shape of an account id); keep ids in secrets`);
  }
  if (!isWorkflow) return problems;

  lines.forEach((line, i) => {
    const uses = /^\s*(?:-\s+)?uses:\s*["']?([^\s"'#]+)/.exec(line);
    if (!uses || uses[1].startsWith("./")) return;
    if (!/@[0-9a-f]{40}$/.test(uses[1])) {
      problems.push(`${name}:${i + 1}: ${uses[1]} is not pinned to a full commit SHA`);
    }
  });
  if (/pull_request_target/.test(text)) problems.push(`${name}: pull_request_target is never allowed`);
  if (/\bworkflow_run\b/.test(triggers(lines)) && !PUSH_ONLY.every((s) => text.includes(s))) {
    if (/^\s*ref:.*workflow_run\.head/m.test(text)) problems.push(`${name}: a workflow_run workflow must never check out the run's head (it may be a fork's code)`);
    if (/secrets\.CLOUDFLARE/.test(text)) problems.push(`${name}: a workflow_run workflow must not use a CLOUDFLARE secret`);
  }
  if (!/^permissions:\s*\{\s*\}\s*$/m.test(text)) problems.push(`${name}: top-level permissions must be permissions: {} (each job lists its own)`);
  if (/\bpull_request\b/.test(triggers(lines)) && /secrets\.CLOUDFLARE/.test(text) && !text.includes(SAME_REPO)) {
    problems.push(`${name}: runs on pull_request and uses a CLOUDFLARE secret without excluding forks (${SAME_REPO})`);
  }
  return problems;
}

export function dependabotProblems(text) {
  const problems = [];
  if (!/^version:\s*2\s*$/m.test(text)) problems.push("needs version: 2");
  const entries = text.split(/^\s*-\s+(?=package-ecosystem:)/m).slice(1).map((block) => {
    const get = (key) => new RegExp(`${key}:\\s*["']?([^\\s"',}]+)`).exec(block)?.[1];
    return { ecosystem: get("package-ecosystem"), directory: get("directory"), interval: get("interval") };
  });
  for (const [ecosystem, directory] of [["github-actions", "/"], ["npm", "/tools/deploy"], ["npm", "/tools/minify"]]) {
    const found = entries.find((e) => e.ecosystem === ecosystem && e.directory === directory);
    if (!found) problems.push(`needs an updates entry for ${ecosystem} at ${directory}`);
    else if (found.interval !== "monthly") problems.push(`${ecosystem} at ${directory} needs schedule.interval: monthly`);
  }
  if (entries.some((e) => e.ecosystem === "npm" && e.directory === "/")) {
    problems.push("no npm entry at /: the root has no dependencies");
  }
  return problems;
}

const CONFIGS = new Set(["wrangler.jsonc", "wrangler.preview.jsonc", "worker/wrangler.jsonc"]);

export function guardedFiles(tracked) {
  return tracked.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) || CONFIGS.has(f));
}

const runGit = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8" });

export function repoProblems(root = ROOT, { git = runGit } = {}) {
  const tracked = git(["ls-files"], root).split("\n").filter(Boolean);
  const read = (f) => readFileSync(join(root, f), "utf8");
  const problems = guardedFiles(tracked).flatMap((f) => workflowProblems(f, read(f)));
  if (!tracked.includes(".github/dependabot.yml")) problems.push("dependabot.yml: missing");
  else problems.push(...dependabotProblems(read(".github/dependabot.yml")).map((p) => `dependabot.yml: ${p}`));
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = repoProblems();
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log("Workflows: pinned, least permissions, no problems.");
}
