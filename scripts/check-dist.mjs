// Go-live check over the built site in dist/ (made by `npm run build`): no em dash, nothing from the
// private word list, no email address, phone number or local path, config ready to publish, and
// an index.html. The word list is one regular expression per line (lines starting
// with # are skipped) and lives outside this repo; pass its path.
//
// Usage: node scripts/check-dist.mjs <word list file> [--allow-unset-origin] [--previews]
// --previews: require every og:image file named by a built page.
// --allow-unset-origin: do not fail on an unset origin, so this can run before the address is chosen.
// Exits 1 when anything is found.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { checkDist, docsProblems, isTextFile } from "../lib/check-dist.mjs";
import { flat, readModel } from "../lib/data-files.mjs";

const args = process.argv.slice(2);
const requirePreviews = args.includes("--previews");
const allowUnsetOrigin = args.includes("--allow-unset-origin");
const [listFile] = args.filter((a) => !a.startsWith("--"));
if (!listFile) {
  console.error("usage: node scripts/check-dist.mjs <word list file> [--allow-unset-origin] [--previews]");
  process.exit(1);
}

const dist = join(fileURLToPath(new URL("..", import.meta.url)), "dist");
if (!existsSync(dist)) {
  console.error("dist/ not found. Run `npm run build` first.");
  process.exit(1);
}

const patterns = readFileSync(listFile, "utf8")
  .split(/\r?\n/)
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((p) => new RegExp(p, "i"));

const files = new Map();
for (const f of readdirSync(dist, { recursive: true })) {
  const rel = String(f).replaceAll("\\", "/");
  const text = isTextFile(rel);
  if ((!text && !requirePreviews) || !statSync(join(dist, rel)).isFile()) continue;
  // A preview check needs binary paths only, even for large map packs.
  files.set(rel, text ? readFileSync(join(dist, rel), "utf8") : null);
}

const editionPath = join(dist, "data", "edition.json");
if (!existsSync(editionPath)) {
  console.error("dist/data/edition.json not found. Run `npm run build` first.");
  process.exit(1);
}
const config = JSON.parse(readFileSync(editionPath, "utf8"));

const source = readModel(join(dist, ".."));
if (!source.ids) throw new Error("data/ids.json is missing");
const problems = checkDist({ files, patterns, config, ids: source.ids, events: flat(source).events, allowUnsetOrigin, requirePreviews });
// The hand-written docs (tracked .md files) get the spelling rule too.
const docs = execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8", cwd: join(dist, "..") }).split("\n").filter(Boolean);
for (const rel of docs) problems.push(...docsProblems(rel, readFileSync(join(dist, "..", rel), "utf8").replaceAll("\r\n", "\n")));
for (const { where, problem } of problems) console.log(`${where}: ${problem}`);
console.log(`${files.size} files and ${docs.length} docs checked, ${problems.length} found`);
process.exit(problems.length ? 1 : 0);
