// Checks the data model against the route definitions, traced lines, route history, drive times,
// traced closures, the season ledger and the source watcher's notes.
// Usage: node scripts/check-data.mjs [--root <dir>]
//   --root   the folder that holds data/ (default: this checkout)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkData } from "../lib/check-data.mjs";
import { today } from "../lib/occurrences.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { buildWorkerRules, workerRulesProblems } from "../lib/worker-data.mjs";

let root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--root" && args[i + 1]) root = args[++i];
  else {
    console.error("usage: node scripts/check-data.mjs [--root <dir>]");
    process.exit(1);
  }
}

const at = (...parts) => join(root, "data", ...parts);
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
// Each file in dir with this ending, by name without it.
function filesIn(dir, ending, read) {
  if (!existsSync(dir)) return {};
  const names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(ending)).map((e) => e.name).sort();
  return Object.fromEntries(names.map((n) => [n.slice(0, -ending.length), read(join(dir, n))]));
}
function stop(what, e) {
  console.log(`${what}: ${e.message}`);
  console.log("0 series, 1 problems");
  process.exit(1);
}

let model;
try {
  model = readModel(root);
} catch (e) {
  stop("file", e);
}

const extra = { seasonLedgers: {}, warn: (message) => console.warn(`Warning: ${message}`) };
try {
  extra.today = today(model.edition?.timeZone);
} catch (e) {
  stop("edition.timeZone", e);
}
// Route definitions, traced files and route history are checked once the definitions file exists.
if (existsSync(at("route-defs.json"))) {
  try {
    extra.routeDefs = json(at("route-defs.json"));
    extra.routeFiles = filesIn(at("routes"), ".geojson", json);
    extra.history = filesIn(at("routes", "history"), ".geojson", json);
  } catch (e) {
    stop("route data", e);
  }
}
if (existsSync(at("drive-times.json"))) {
  try {
    extra.driveTimes = json(at("drive-times.json"));
  } catch (e) {
    stop("drive times", e);
  }
}
// Traced closure shapes: a missing file counts as no entries, so a draw without one is flagged.
try {
  extra.closures = existsSync(at("closures.json")) ? json(at("closures.json")) : { closures: {} };
} catch (e) {
  stop("closures", e);
}
if (existsSync(at("watch.json"))) {
  try {
    extra.watch = json(at("watch.json"));
  } catch (e) {
    stop("watch notes", e);
  }
}
try {
  extra.seasonLedgers = filesIn(at("ledger"), ".jsonl", (p) => readFileSync(p, "utf8"));
} catch (e) {
  stop("season ledger", e);
}

const problems = checkData(model, extra);
// The slice of the data the backend worker bundles must match the data.
if (extra.routeFiles) {
  try {
    const haveUrl = join(root, "worker", "src", "rules.json");
    const have = existsSync(haveUrl) ? readFileSync(haveUrl, "utf8") : "";
    problems.push(...workerRulesProblems(buildWorkerRules(flat(model), extra.routeFiles), have));
  } catch (e) {
    problems.push({ where: "worker data", problem: e.message });
  }
}
for (const p of problems) console.log(`${p.where}: ${p.problem}`);
const count = Object.values(model.regions).reduce((n, r) => n + (Array.isArray(r?.events) ? r.events.length : 0), 0);
console.log(`${count} series, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
