// CI: the tests must survive the weekly data bot. Copies the repo, changes data/parades.json the
// way the bot does (a date confirmed, a date added, every checked date moved), then rebuilds the
// worker data and runs the data check and the whole test suite on the copy.
//   node scripts/ci/data-change-check.mjs
import { spawnSync, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { resolveSlot } from "../../lib/carnival.mjs";

const YEAR = "2027";
const CHECKED = "2026-12-17";
const COAST = "ms-coast";

// A changed copy of the parade data; the input is left alone.
export function mutateLikeTheBot(data) {
  const out = structuredClone(data);
  const coast = out.parades.filter((p) => p.region === COAST);
  const confirm = coast.find((p) => p.years?.[YEAR]?.status === "reported");
  const add = coast.find((p) => !p.years?.[YEAR]);
  for (const p of out.parades) if (p.years?.[YEAR]) p.years[YEAR].checked = CHECKED;
  if (confirm) {
    out.sources["ci-fixture-city"] = { name: "Fixture city page", kind: "city", url: "https://example.test/city" };
    Object.assign(confirm.years[YEAR], { status: "confirmed", sources: ["ci-fixture-city"], checked: CHECKED });
  }
  if (add) {
    out.sources["ci-fixture-news"] = { name: "Fixture news story", kind: "news", url: "https://example.test/news" };
    add.years[YEAR] = { date: resolveSlot(add.slot, Number(YEAR)), time: null, status: "reported", sources: ["ci-fixture-news"], checked: CHECKED };
  }
  return out;
}

function run() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const copy = join(tmpdir(), `mambo-data-change-${process.pid}`);
  rmSync(copy, { recursive: true, force: true });
  // New files count too, so a fixture not yet committed still comes along.
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    .toString("utf8").split("\0").filter(Boolean);
  for (const f of files) {
    if (!existsSync(join(root, f))) continue;
    mkdirSync(dirname(join(copy, f)), { recursive: true });
    copyFileSync(join(root, f), join(copy, f));
  }
  const file = join(copy, "data", "parades.json");
  const mutated = mutateLikeTheBot(JSON.parse(readFileSync(file, "utf8")));
  if (!mutated.sources["ci-fixture-city"]) console.warn("warning: no reported Coast entry to confirm; that change was not tested");
  if (!mutated.sources["ci-fixture-news"]) console.warn("warning: no Coast parade without a 2027 entry; the added date was not tested");
  writeFileSync(file, `${JSON.stringify(mutated, null, 2)}\n`);

  const steps = [
    ["rebuild the worker data", ["scripts/build-worker-data.mjs"]],
    ["parade data check", ["scripts/check-data.mjs"]],
    ["unit tests", ["--test"]],
  ];
  for (const [name, args] of steps) {
    const r = spawnSync(process.execPath, args, { cwd: copy, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) {
      process.stdout.write(r.stdout ?? "");
      process.stderr.write(r.stderr ?? "");
      console.error(`Data change check failed at: ${name}. The copy is kept at ${copy}`);
      process.exit(1);
    }
  }
  rmSync(copy, { recursive: true, force: true });
  console.log("Data change check passed: the tests survive a confirmed date, an added date and moved checked dates.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run();
