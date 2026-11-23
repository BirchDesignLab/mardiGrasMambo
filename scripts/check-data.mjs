// Usage: node scripts/check-data.mjs [path-to-parades.json]
import { readFileSync } from "node:fs";
import { checkData } from "../lib/check-data.mjs";

const path = process.argv[2] ?? new URL("../data/parades.json", import.meta.url);
let data;
try {
  data = JSON.parse(readFileSync(path, "utf8"));
} catch (e) {
  console.log(`file: ${e.message}`);
  console.log("0 parades, 1 problems");
  process.exit(1);
}
const problems = checkData(data);
for (const p of problems) console.log(`${p.where}: ${p.problem}`);
const count = Array.isArray(data?.parades) ? data.parades.length : 0;
console.log(`${count} parades, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
