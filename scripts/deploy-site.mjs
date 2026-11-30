// Gets the page ready to deploy and stops. It never deploys: it prints the one command to run.
// Usage: node scripts/deploy-site.mjs <word list file>
// Runs, in order: the tests, the data check, the build, then the go-live check over dist/.
// The map file is not in the repo; without it the build has no map (see site/map/README.md).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEPLOY_COMMAND = "npx wrangler deploy";

export function deploySteps(wordList) {
  return [
    ["tests", ["npm", "test"]],
    ["data check", ["npm", "run", "check"]],
    ["build", ["npm", "run", "build"]],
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
  for (const [label, [cmd, ...args]] of deploySteps(wordList)) {
    console.log(`== ${label}`);
    const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) {
      console.error(`${label} failed. Fix it and run this again. Nothing was deployed.`);
      process.exit(1);
    }
  }
  console.log(`\n${finalMessage({ hasMap: existsSync(join(root, "dist", "map", "band.pmtiles")) })}`);
}
