// Checks files that will be public: no em dash, no broken characters, and nothing matching a
// private word list (one regular expression per line; lines starting with # are skipped).
// The word list lives outside this repo; pass its path.
//
// Usage: node scripts/check-public-copy.mjs <word list file> [since commit]
// Checks every file changed since that commit (default: HEAD, so uncommitted work), plus dist/.
// Exits 1 when anything is found.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

const [listFile, since = "HEAD"] = process.argv.slice(2);
if (!listFile) {
  console.error("usage: node scripts/check-public-copy.mjs <word list file> [since commit]");
  process.exit(1);
}

const patterns = readFileSync(listFile, "utf8")
  .split(/\r?\n/)
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((p) => new RegExp(p, "i"));

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
const changed = [...git("diff", "--name-only", since), ...git("ls-files", "--others", "--exclude-standard")];
const built = existsSync("dist")
  ? readdirSync("dist", { recursive: true }).map((f) => `dist/${String(f).replaceAll("\\", "/")}`)
  : [];

const EM_DASH = String.fromCharCode(0x2014);
const BROKEN = String.fromCharCode(0xfffd);
const BINARY = /\.(pmtiles|pbf|png|jpg|ico|woff2?)$/;
// Outside code and fonts (with their licence texts) copied into dist/ as they are; not ours to reword.
const OUTSIDE = /^dist\/(vendor|fonts)\//;
let checked = 0;
let hits = 0;
const hit = (msg) => { hits++; console.log(msg); };

for (const file of new Set([...changed, ...built])) {
  if (!existsSync(file) || !statSync(file).isFile() || BINARY.test(file) || OUTSIDE.test(file)) continue;
  checked++;
  const text = readFileSync(file, "utf8");
  if (text.includes(EM_DASH)) hit(`${file}: em dash`);
  if (text.includes(BROKEN)) hit(`${file}: not valid UTF-8`);
  text.split("\n").forEach((line, i) => {
    if (patterns.some((re) => re.test(line))) hit(`${file}:${i + 1}: matches the word list`);
  });
}

console.log(`${checked} files checked, ${hits} found`);
process.exit(hits ? 1 : 0);
