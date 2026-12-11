// CI: the offline drill. For now, the phone check on the built site, filed as report-offline.
// The Offline packs plan replaces this with the full drill (save a parade, ship a data change, activate offline, kill, reopen).
//   node scripts/ci/offline-drill.mjs [--dist dist]
import { spawn as nodeSpawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

// The command to run. phone.mjs serves the repo's dist/ only, so any other --dist is refused.
export function drillPlan(argv, { env = process.env, root = ROOT, cwd = process.cwd(), node = process.execPath } = {}) {
  let dist = "dist";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dist" || arg.startsWith("--dist=")) {
      dist = arg === "--dist" ? argv[++i] : arg.slice("--dist=".length);
      if (!dist) throw new Error("--dist needs a folder");
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  const want = resolve(root, "dist");
  if (resolve(cwd, dist) !== want) {
    throw new Error(`--dist ${dist}: the phone check serves only the repo's dist/ (${want}); put the build there`);
  }
  return { command: node, args: ["scripts/ci/phone.mjs"], cwd: root, env: { ...env, REPORT: "offline" } };
}

export function runDrill(plan, { spawn = nodeSpawn } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(plan.command, plan.args, { cwd: plan.cwd, env: plan.env, stdio: "inherit" });
    child.on("error", fail);
    child.on("exit", (code) => done(code ?? 1));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exit(await runDrill(drillPlan(process.argv.slice(2))));
  } catch (err) {
    console.error(`offline drill: ${err.message}`);
    process.exit(1);
  }
}
