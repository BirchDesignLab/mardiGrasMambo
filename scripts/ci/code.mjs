// CI: tests, the parade data check, the build, and the public copy checks, one after another,
// each in its own folded log group, with a results table on the run's summary page.
// WORD_LIST_FILE names the private word list (one regular expression per line); without it the
// copy checks still catch em dashes, broken characters, email addresses, phone numbers and local paths.
//   node scripts/ci/code.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { outDir, publish } from "./publish.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // diff against nothing: every tracked file
mkdirSync(outDir, { recursive: true });
let words = process.env.WORD_LIST_FILE;
if (!words || !existsSync(words)) {
  words = join(tmpdir(), "mambo-empty-word-list.txt");
  writeFileSync(words, "");
}
const tap = join(outDir, "tests.tap");
const testFiles = () => readdirSync(root, { recursive: true })
  .filter((f) => /\.test\.mjs$/.test(f) && !/(^|[\\/])(node_modules|\.cache|dist|\.git)[\\/]/.test(f)).length;

const hasParent = (ref) => spawnSync("git", ["rev-parse", "--verify", ref], { cwd: root, stdio: "ignore" }).status === 0;
const ledgerArgs = hasParent("HEAD^1") && hasParent("HEAD^2") ? ["--base", "HEAD^1"] : [];

const STEPS = [
  { name: "Unit tests", cmd: ["--test", "--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=tap", `--test-reporter-destination=${tap}`],
    result: () => {
      const t = readFileSync(tap, "utf8");
      const n = (k) => Number(t.match(new RegExp(`^# ${k} (\\d+)`, "m"))?.[1] ?? 0);
      return `${n("pass")} tests passed, ${n("fail")} failed${n("skipped") ? `, ${n("skipped")} skipped` : ""}, across ${testFiles()} files`;
    } },
  { name: "Tests survive a weekly data change", cmd: ["scripts/ci/data-change-check.mjs"] },
  { name: "Parade data", cmd: ["scripts/check-data.mjs"] },
  { name: "Append-only ids ledger", cmd: ["scripts/check-ids.mjs", ...ledgerArgs] },
  { name: "Model rules", cmd: ["scripts/ci/model-rules.mjs"] },
  { name: "Equivalence on fixtures", cmd: ["scripts/ci/equivalence.mjs", "check-fixtures"] },
  { name: "Build", cmd: ["scripts/build-site.mjs"] },
  { name: "Public copy, every tracked file", cmd: ["scripts/check-public-copy.mjs", words, EMPTY_TREE] },
  { name: "Built site, go-live check", cmd: ["scripts/check-dist.mjs", words] },
  { name: "Public numbers", cmd: ["scripts/facts.mjs", "--check", "--tap", tap] },
];

const rows = [];
const details = [];
let failed = 0;
for (const step of STEPS) {
  console.log(`::group::${step.name}`);
  const start = Date.now();
  const r = spawnSync(process.execPath, step.cmd, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const secs = ((Date.now() - start) / 1000).toFixed(1);
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  console.log("::endgroup::");
  const ok = r.status === 0;
  if (!ok) {
    failed++;
    console.log(`::error title=${step.name} failed::${(r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" | ")}`);
  }
  const lastLine = `${r.stdout ?? ""}`.trim().split("\n").filter(Boolean).at(-1) ?? "";
  let detail = lastLine;
  try { if (step.result) detail = step.result(); } catch { /* fall back to the last line */ }
  details.push(detail);
  rows.push(`| ${ok ? "pass" : "**FAIL**"} | ${step.name} | ${detail.replace(/\|/g, "\\|")} | ${secs} s |`);
}

const md = [
  "## Code and data",
  "",
  failed ? `**${failed} of ${STEPS.length} checks failed.**` : `All ${STEPS.length} checks passed: ${details[0]}; ${details[1]}; copy clean.`,
  "",
  "| | Check | Result | Time |",
  "|---|---|---|---:|",
  ...rows,
  "",
  process.env.WORD_LIST_FILE ? "Copy checks ran with the private word list." : "Copy checks ran without the private word list (it is checked by hand before each commit).",
].join("\n");
publish("code", md);
process.exitCode = failed ? 1 : 0;
