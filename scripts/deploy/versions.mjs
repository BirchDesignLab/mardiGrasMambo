// The Worker's deployed versions, and a rollback that never waits for a prompt.
// Usage: node scripts/deploy/versions.mjs current --name <worker>     prints the version id serving 100 percent
//        node scripts/deploy/versions.mjs previous --name <worker>    prints the one deployed before it
//        node scripts/deploy/versions.mjs rollback --name <worker> --to <version id> --message <text>
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { runWrangler } from "./wrangler.mjs";

// Within ^[0-9a-f-]{36}$, and shaped like a UUID so it can never start with a dash on a command line.
export const VERSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WORKER_NAME = /^[a-z0-9][a-z0-9_-]*$/;
const USAGE = "usage: node scripts/deploy/versions.mjs current|previous --name <worker> | rollback --name <worker> --to <version id> --message <text>";

function checkDeployment(d, i) {
  const bad = (what) => new Error(`deployment ${i} is not in the deployments list shape: ${what}`);
  if (!d || typeof d !== "object") throw bad("not an object");
  if (typeof d.created_on !== "string") throw bad("no created_on");
  if (Number.isNaN(Date.parse(d.created_on))) throw bad(`created_on ${JSON.stringify(d.created_on)} is not a date`);
  if (!Array.isArray(d.versions)) throw bad("no versions array");
  for (const v of d.versions) {
    if (typeof v?.version_id !== "string" || !VERSION_ID.test(v.version_id)) throw bad(`version_id ${JSON.stringify(v?.version_id)}`);
    if (typeof v.percentage !== "number") throw bad(`percentage ${JSON.stringify(v.percentage)}`);
  }
}

const stable = (d) => d.versions.find((v) => v.percentage === 100)?.version_id ?? null;

// json: what `wrangler deployments list --json` printed (wrangler-dist/cli.js, src/versions/deployments/list.ts):
// [{ id, source, strategy, author_email, annotations, versions: [{ version_id, percentage }], created_on }].
// current: the version at 100 percent in the newest deployment. previous: the newest version at 100 percent
// in an earlier deployment that differs from current, or null.
export function pickVersions(json) {
  if (!Array.isArray(json)) throw new Error("expected an array of deployments from wrangler deployments list --json");
  if (!json.length) throw new Error("no deployments");
  json.forEach(checkDeployment);
  const newestFirst = [...json].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
  const current = stable(newestFirst[0]);
  if (!current) throw new Error("the newest deployment serves no version at 100 percent");
  const previous = newestFirst.slice(1).map(stable).find((v) => v && v !== current) ?? null;
  return { current, previous };
}

// Returns the exit code.
export function main(argv, { wrangler = runWrangler, log = console.log, error = console.error } = {}) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { name: { type: "string" }, to: { type: "string" }, message: { type: "string" } },
    });
    const [command, ...rest] = positionals;
    if (!["current", "previous", "rollback"].includes(command) || rest.length) throw new Error(USAGE);
    if (!WORKER_NAME.test(values.name ?? "")) throw new Error("--name must be a worker name (lowercase letters, digits, dashes)");

    if (command === "rollback") {
      if (!VERSION_ID.test(values.to ?? "")) throw new Error("--to must be a version id");
      if (!values.message) throw new Error("--message is required");
      // --message=<text>, so a message that starts with a dash is never read as a flag.
      return wrangler(["rollback", values.to, "--name", values.name, `--message=${values.message}`, "--yes"], { stdin: "ignore" }).status;
    }

    const r = wrangler(["deployments", "list", "--name", values.name, "--json"], { capture: true, stdin: "ignore" });
    if (r.status !== 0) throw new Error(`wrangler deployments list exited ${r.status}`);
    let json;
    try {
      json = JSON.parse(r.stdout);
    } catch {
      throw new Error(`wrangler deployments list did not print JSON:\n${r.stdout}`);
    }
    const versions = pickVersions(json);
    if (command === "previous" && !versions.previous) throw new Error("no earlier version to roll back to");
    log(versions[command]);
    return 0;
  } catch (e) {
    error(e.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.env.WRANGLER_HIDE_BANNER ??= "true";
  process.exit(main(process.argv.slice(2)));
}
