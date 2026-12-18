// CI: builds the first parent of this checkout (main's tip, on a pull request) in a detached
// worktree, for the offline drill's update run. Run from the repository root:
//   node scripts/ci/build-base.mjs [--flags=all]
// The flags go to the build as given, so main is built the way this change is. A step output
// `built=true` says it built; if it did not, a notice says so and the update run is skipped.
// A worktree that cannot be made is an error, not a skip.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const exec = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });

export function buildBase({ root = process.cwd(), dir, flags = [], out = process.env.GITHUB_OUTPUT, run = exec }) {
  run("git", ["worktree", "add", "--detach", dir, "HEAD^1"], root);
  if (existsSync(join(root, ".cache"))) cpSync(join(root, ".cache"), join(dir, ".cache"), { recursive: true });
  try {
    if (existsSync(join(dir, "tools", "minify", "package.json"))) run("npm", ["ci", "--prefix", "tools/minify", "--ignore-scripts"], dir);
    run("node", ["scripts/build-site.mjs", ...flags], dir);
  } catch {
    console.log("::notice::main did not build; no update drill from main's version.");
    return false;
  }
  if (out) appendFileSync(out, "built=true\n");
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const temp = process.env.RUNNER_TEMP;
  if (!temp) {
    console.error("build-base: RUNNER_TEMP is not set");
    process.exit(1);
  }
  buildBase({ dir: join(temp, "base"), flags: process.argv.slice(2) });
}
