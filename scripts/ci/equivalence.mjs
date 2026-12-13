// The before-and-after comparison: snapshots every computed date, label, row, screen, calendar file
// and backend answer of a tree, and compares two snapshots.
//   node scripts/ci/equivalence.mjs baseline <ref> [--flags none|all|<names>]
//     export <ref> into <tmp>/mambo-eq/<sha12>/tree and snapshot it into <tmp>/mambo-eq/<sha12>/snap
//     (reused when already there); prints the path
//   node scripts/ci/equivalence.mjs snapshot <out> [--repo <dir>] [--model <dir>] [--flags none|all|<names>]
//     --flags: which feature flags the snapshot runs with (default none). Snapshot both sides with the same
//     value; a change that deletes a flag compares empty with --flags all (a name a tree lacks is ignored)
//   node scripts/ci/equivalence.mjs compare <before> <after> [--explained <file>] [--all]
//     --explained: a JSON list of { "path": "<glob>", "reason": "<sentence>" }; exits 0 only when
//     every difference is explained
//   node scripts/ci/equivalence.mjs check-fixtures [--update]
//     snapshot the small model in tests/fixtures/equivalence/model with the model adapter and compare it
//     with the committed golden snapshot; --update rewrites the golden (after a change meant to alter
//     the output). Needs no map files and no .cache.
// <tmp> is the system temp folder. The export never touches this repository's index or working tree.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compareDirs, explain, filesIn, reportLines } from "./equivalence/compare.mjs";
import { REPO, exportRef, revParse } from "./equivalence/export.mjs";

export const FIXTURE_MODEL = join(REPO, "tests", "fixtures", "equivalence", "model");
export const FIXTURE_GOLDEN = join(REPO, "tests", "fixtures", "equivalence", "golden");

export const pickAdapter = (repoDir) => (existsSync(join(repoDir, "lib", "occurrences.mjs")) ? "model" : "legacy");

async function writeSnapshot(out, { repo, model, flags }) {
  const kind = pickAdapter(repo);
  const adapter = new URL(`./equivalence/adapter-${kind}.mjs`, import.meta.url);
  if (!existsSync(adapter)) throw new Error(`${repo} needs the ${kind} adapter, which is not written yet`);
  const files = await (await import(adapter.href)).snapshotFiles({ repo, model, flags });
  if (existsSync(out) && readdirSync(out).length > 0) {
    if (!existsSync(join(out, "current.json"))) throw new Error(`${out} is not empty and holds no snapshot; pick another folder`);
    rmSync(out, { recursive: true, force: true });
  }
  for (const [path, value] of files) {
    const target = join(out, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
  }
  return kind;
}

// File counts per folder (html by screen), and how many rows the rows files hold.
function summary(dir) {
  const files = filesIn(dir);
  const counts = new Map();
  for (const f of files) {
    const parts = f.split("/");
    const key = parts[0] === "html" ? (parts.length > 2 ? `html/${parts[1]}` : f) : parts.length > 1 ? parts[0] : f;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = files.filter((f) => f.startsWith("rows/")).reduce((n, f) => n + JSON.parse(readFileSync(join(dir, f), "utf8")).length, 0);
  return [...[...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `${k}: ${n}`), `rows in the rows files: ${rows}`, `files: ${files.length}`];
}

// The fixture model's snapshot against the golden one. A checkout may give the golden files CRLF
// line ends, and the calendar files carry them by rule, so both sides are compared as LF.
// Returns { code, lines }.
export async function checkFixtures({ update = false, golden = FIXTURE_GOLDEN, model = FIXTURE_MODEL, repo = REPO } = {}) {
  const work = mkdtempSync(join(tmpdir(), "mambo-eq-fixtures-"));
  try {
    const now = join(work, "now");
    await writeSnapshot(now, { repo, model });
    if (update) {
      rmSync(golden, { recursive: true, force: true });
      cpSync(now, golden, { recursive: true });
      return { code: 0, lines: [`golden updated: ${filesIn(golden).length} files in ${golden}`] };
    }
    if (!existsSync(join(golden, "current.json"))) {
      return { code: 1, lines: [`no golden snapshot in ${golden}; run: node scripts/ci/equivalence.mjs check-fixtures --update`] };
    }
    const lf = (from, to) => {
      for (const file of filesIn(from)) {
        mkdirSync(dirname(join(to, file)), { recursive: true });
        writeFileSync(join(to, file), readFileSync(join(from, file), "utf8").replaceAll("\r\n", "\n"));
      }
      return to;
    };
    const kept = lf(golden, join(work, "golden"));
    const fresh = lf(now, join(work, "fresh"));
    const diffs = compareDirs(kept, fresh);
    const compared = new Set([...filesIn(kept), ...filesIn(fresh)]).size;
    const explanation = explain(diffs, []);
    return { code: explanation.unexplained.length === 0 ? 0 : 1, lines: reportLines(compared, diffs, explanation) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function option(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  if (args[i + 1] === undefined || args[i + 1].startsWith("--")) throw new Error(`${name} needs a value`);
  return args[i + 1];
}

const USAGE = "usage: equivalence.mjs baseline <ref> | snapshot <out> [--repo <dir>] [--model <dir>] [--flags none|all|<names>] | compare <before> <after> [--explained <file>] [--all] | check-fixtures [--update]";

export async function main(argv) {
  const [cmd, first, second] = argv;
  if (cmd === "baseline" && first) {
    const sha = revParse(first);
    const flags = option(argv, "--flags") ?? "none";
    const dir = join(tmpdir(), "mambo-eq", flags === "none" ? sha.slice(0, 12) : `${sha.slice(0, 12)}-flags-${flags.replace(/[^A-Za-z0-9,-]/g, "_")}`);
    const snap = join(dir, "snap");
    if (!existsSync(join(snap, "current.json"))) {
      const { tree } = exportRef(sha, dir);
      const part = join(dir, "snap.part");
      rmSync(part, { recursive: true, force: true });
      await writeSnapshot(part, { repo: tree, flags });
      rmSync(snap, { recursive: true, force: true });
      renameSync(part, snap);
    }
    for (const line of summary(snap)) console.log(line);
    console.log(snap);
    return 0;
  }
  if (cmd === "snapshot" && first) {
    const repo = resolve(option(argv, "--repo") ?? REPO);
    const model = option(argv, "--model");
    const out = resolve(first);
    const kind = await writeSnapshot(out, { repo, model: model === undefined ? undefined : resolve(model), flags: option(argv, "--flags") ?? "none" });
    for (const line of summary(out)) console.log(line);
    console.log(`${kind} snapshot of ${repo}: ${out}`);
    return 0;
  }
  if (cmd === "compare" && first && second && !first.startsWith("--") && !second.startsWith("--")) {
    const file = option(argv, "--explained");
    const explained = file === undefined ? [] : JSON.parse(readFileSync(file, "utf8"));
    const diffs = compareDirs(first, second);
    const compared = new Set([...filesIn(first), ...filesIn(second)]).size;
    const explanation = explain(diffs, explained);
    for (const line of reportLines(compared, diffs, explanation, { all: argv.includes("--all") })) console.log(line);
    return explanation.unexplained.length === 0 ? 0 : 1;
  }
  if (cmd === "check-fixtures" && (first === undefined || first === "--update")) {
    const { code, lines } = await checkFixtures({ update: first === "--update" });
    for (const line of lines) console.log(line);
    return code;
  }
  console.error(USAGE);
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
