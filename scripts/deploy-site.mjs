// Gets the page ready to deploy and stops. It never deploys: it prints the one command to run.
// Usage: node scripts/deploy-site.mjs <word list file>
// Runs, in order: the tests, the data check, the build, then the go-live check over dist/.
// The map file is not in the repo; without it the build has no map (see site/map/README.md).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEPLOY_COMMAND = "npx wrangler deploy";

// Each step runs node directly (what the npm scripts run), with no shell, so a word-list path with
// spaces or shell characters reaches check-dist as one argument.
export function deploySteps(wordList) {
  return [
    ["tests", ["node", "--test"]],
    ["data check", ["node", "scripts/check-data.mjs"]],
    ["build", ["node", "scripts/build-site.mjs"]],
    ["go-live check", ["node", "scripts/check-dist.mjs", wordList]],
  ];
}

export function finalMessage({ hasMap }) {
  return [
    hasMap ? "dist/ has the map." : "WARNING: dist/ has no map file. Deploying this replaces a site that has one with routes in words only.",
    "Everything passed. Nothing was deployed. To publish the page, run this yourself, signed in to the account that owns the site:",
    "",
    `  ${DEPLOY_COMMAND}`,
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const wordList = process.argv[2];
  if (!wordList) {
    console.error("usage: node scripts/deploy-site.mjs <word list file>");
    process.exit(1);
  }
  const root = fileURLToPath(new URL("..", import.meta.url));
  for (const [label, [, ...args]] of deploySteps(wordList)) {
    console.log(`== ${label}`);
    const r = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
    if (r.status !== 0) {
      console.error(`${label} failed. Fix it and run this again. Nothing was deployed.`);
      process.exit(1);
    }
  }
  console.log(`\n${finalMessage({ hasMap: existsSync(join(root, "dist", "map")) && readdirSync(join(root, "dist", "map")).some((f) => /^region-.*\.pmtiles$/.test(f)) })}`);
}
