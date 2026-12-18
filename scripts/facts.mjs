// Keeps the public numbers in the README and docs/how-it-works.md true. Each number sits in a span,
// `<!-- facts:<key> -->value<!-- /facts -->`, whose value is worked out here (lib/facts.mjs).
// Run after a build: the core's size is read from dist/. Only a minified build (build.json
// `minified: true`, as CI builds) can say it: on any other the core span is left as it is.
//   node scripts/facts.mjs --write [--tap <file>]   rewrite every span
//   node scripts/facts.mjs --check [--tap <file>]   print each stale span, exit 1 if any
// --tap reads the test count from a TAP file (`# pass N`); without it the tests span is left alone.
// --root <dir> and --dist <dir> point at another README, docs/ and build (the tests use them).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { facts, readme, setSpans, unknownSpans } from "../lib/facts.mjs";
import { readBuildInputs } from "../lib/build-inputs.mjs";
import { publicInputs } from "../lib/build-site.mjs";
import { today as dayIn } from "../lib/occurrences.mjs";
import { CORE_BUDGET_KB, measureBuild } from "./ci/budget-lib.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const mode = args.includes("--write") ? "write" : args.includes("--check") ? "check" : null;
if (!mode) {
  console.error("usage: node scripts/facts.mjs --write|--check [--tap <file>] [--root <dir>] [--dist <dir>]");
  process.exit(1);
}
const root = value("--root") ?? repo;
const dist = value("--dist") ?? join(repo, "dist");
const FILES = ["README.md", "docs/how-it-works.md"];

if (!existsSync(join(dist, "build.json"))) {
  console.error(`${dist} has no build: run npm run build first`);
  process.exit(1);
}
const sizeOf = (path) => {
  const file = join(dist, path === "./" ? "index.html" : path);
  if (!existsSync(file)) return null;
  const b = readFileSync(file);
  return { raw: b.length, gz: gzipSync(b, { level: 9 }).length };
};
const build = JSON.parse(readFileSync(join(dist, "build.json"), "utf8"));
const sw = existsSync(join(dist, "sw.js")) ? readFileSync(join(dist, "sw.js"), "utf8") : null;
const core = measureBuild({ build, sw, sizeOf });
// An unminified build's core is about 20 KB larger than what a phone gets: never judge or write it.
const minified = build.minified === true;
if (!minified) console.log("dist/ is not minified, so the core size is not checked or written. Install the minifier with `npm ci --prefix tools/minify --ignore-scripts`, then npm run build.");

const inputs = readBuildInputs(repo, { flags: {} });
const shared = publicInputs({ model: inputs.model, edition: inputs.edition, routeFeatures: inputs.routeFeatures, flags: inputs.flags });
const tapFile = value("--tap");
const tests = tapFile ? Number(readFileSync(tapFile, "utf8").match(/^# pass (\d+)/m)?.[1]) : undefined;
if (tapFile && !Number.isInteger(tests)) {
  console.error(`${tapFile} has no "# pass <n>" line`);
  process.exit(1);
}
const f = facts({ data: shared.data, routes: shared.routes, coreBytes: minified ? core.gz : null, built: build.built ?? null, today: dayIn(inputs.edition.timeZone) });
const values = { ...readme(f, tests), budget: `${CORE_BUDGET_KB} KB`, promise: inputs.edition.about?.promise ?? "" };

let stale = 0;
for (const name of FILES) {
  const file = join(root, name);
  if (!existsSync(file)) continue;
  const text = readFileSync(file, "utf8");
  for (const key of unknownSpans(text, Object.keys(values).concat("tests", "core"))) {
    console.log(`${name}: facts:${key} is not a number this script knows`);
    stale++;
  }
  const result = setSpans(text, values);
  for (const s of result.stale) console.log(`${name}: facts:${s.key} says ${JSON.stringify(s.found)}, should say ${JSON.stringify(s.want)}`);
  if (mode === "write" && result.text !== text) writeFileSync(file, result.text);
  if (mode === "check") stale += result.stale.length;
}
if (mode === "check" && stale > 0) {
  console.log("Run `node scripts/facts.mjs --write` (after npm run build) and commit the result.");
  console.log("On a pull request CI checks the merge with main: if this passes on the branch, merge main in, rebuild, then --write.");
  process.exit(1);
}
if (mode === "check") console.log("Public numbers are current.");
