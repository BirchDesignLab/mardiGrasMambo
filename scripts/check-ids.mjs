import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { appendOnlyProblems } from "../lib/ids-ledger.mjs";

const { values: { base } } = parseArgs({ options: { base: { type: "string" } } });
const { ids } = JSON.parse(readFileSync(new URL("../data/ids.json", import.meta.url), "utf8"));
let problems = [];
if (base !== undefined) {
  const previous = execFileSync("git", ["show", `${base}:data/ids.json`], { encoding: "utf8" });
  problems = appendOnlyProblems(JSON.parse(previous).ids, ids);
} else {
  console.log("append-only check skipped: no base commit");
}
for (const problem of problems) console.log(problem);
console.log(`${ids.length} ledger entries, ${problems.length} problem${problems.length === 1 ? "" : "s"}`);
if (problems.length) process.exitCode = 1;
