// Writes the files of a git ref into a folder through a temporary index, so the repository's own
// index and working tree are never touched.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = fileURLToPath(new URL("../../../", import.meta.url));

function git(args, { cwd, env = {} }) {
  const r = spawnSync("git", args, { cwd, env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout;
}

export const revParse = (ref, { cwd = REPO } = {}) => git(["rev-parse", "--verify", "--end-of-options", ref], { cwd }).trim();

// `dir` gets `index` (the temporary index) and `tree` (the files, as stored: no line-ending change).
export function exportRef(ref, dir, { cwd = REPO } = {}) {
  // --no-optional-locks: asking for the status must not refresh the repository's index either.
  const status = () => git(["--no-optional-locks", "status", "--porcelain"], { cwd });
  const before = status();
  const sha = revParse(ref, { cwd });
  const index = resolve(dir, "index");
  const tree = resolve(dir, "tree");
  rmSync(tree, { recursive: true, force: true });
  rmSync(index, { force: true });
  mkdirSync(tree, { recursive: true });
  const env = { GIT_INDEX_FILE: index };
  git(["read-tree", sha], { cwd, env });
  git(["-c", "core.autocrlf=false", "-c", "core.eol=lf", `--work-tree=${tree}`, "checkout-index", "--all", "--force"], { cwd, env });
  if (status() !== before) throw new Error("exporting changed the repository's status");
  return { sha, tree: join(dir, "tree") };
}
