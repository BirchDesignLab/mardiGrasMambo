// Runs the pinned Wrangler from tools/deploy with the given arguments, same exit code.
// Usage: node scripts/deploy/wrangler.mjs <wrangler args>
// Install it first: npm ci --prefix tools/deploy
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const MISSING_INSTALL = "run: npm ci --prefix tools/deploy";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

export function wranglerPath(root = REPO_ROOT) {
  return join(root, "tools", "deploy", "node_modules", "wrangler", "bin", "wrangler.js");
}

// Returns { status, stdout }. stdout is "" unless capture is set; stderr always goes to the console.
// stdin: "ignore" closes it, so a prompt cannot wait for an answer. Throws when wrangler could not run
// or finish (for example a stdout over maxBuffer), rather than hiding that as a status.
export function runWrangler(args, { capture = false, stdin = "inherit", root = REPO_ROOT, spawn = spawnSync, exists = existsSync } = {}) {
  if (!exists(wranglerPath(root))) throw new Error(MISSING_INSTALL);
  const stdio = !capture && stdin === "inherit" ? "inherit" : [stdin, capture ? "pipe" : "inherit", "inherit"];
  const r = spawn(process.execPath, [wranglerPath(root), ...args], {
    cwd: root,
    stdio,
    encoding: "utf8",
    ...(capture && { maxBuffer: 256 * 1024 * 1024 }),
  });
  if (r.error) throw new Error(`wrangler did not finish: ${r.error.message}`, { cause: r.error });
  return { status: r.status ?? 1, stdout: r.stdout ?? "" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(runWrangler(process.argv.slice(2)).status);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
