// CI: what a phone downloads, against two budgets, read from the build's own manifest.
//   1. Offline core: the shared core plus the largest region's data, gzipped, against CORE_BUDGET_KB (budget-lib.mjs).
//      With FLAGS_DIST (a build with every flag on) the same measure of that build is held to the same budget.
//   2. One parade ready with its map: that, plus the map code and the largest map pack, as
//      transfer bytes (the map is already compressed), against 5 MB. A build with no map packs
//      has no such line (the map files are not in the repo, so CI may build without them).
// A build from before packs (no `packs` in build.json) is read from the lists in sw.js: line 1 only.
// With BASE_DIST set to another build (main's), shows what this change adds or saves.
// Build first: npm run build
//   node scripts/ci/budget.mjs
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { publish, kb, bar } from "./publish.mjs";
import { CORE_BUDGET_KB, PARADE_BUDGET_BYTES, compareBuilds, measureBuild } from "./budget-lib.mjs";

const dist = fileURLToPath(new URL("../../dist/", import.meta.url));

function readDir(dir) {
  const sizeOf = (path) => {
    const file = join(dir, path === "./" ? "index.html" : path);
    if (!existsSync(file)) return null;
    const b = readFileSync(file);
    return { raw: b.length, gz: gzipSync(b, { level: 9 }).length };
  };
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null);
  const buildText = read("build.json");
  return { build: buildText ? JSON.parse(buildText) : {}, sw: read("sw.js"), sizeOf };
}
// The optional build is loaded apart, so a folder that is not a build or has unreadable JSON is reported, not thrown.
function readOptional(dir) {
  if (!existsSync(join(dir, "build.json")) && !existsSync(join(dir, "sw.js"))) return { error: "the folder has neither build.json nor sw.js" };
  try {
    return readDir(dir);
  } catch (e) {
    return { error: e.message };
  }
}
const measureDir = (dir, allDir) => measureBuild({ ...readDir(dir), all: allDir ? readOptional(allDir) : undefined });

// FLAGS_DIST: a build with every flag on; its line 1 is held to the same budget.
const flagsDir = process.env.FLAGS_DIST;
const now = measureDir(dist, flagsDir || null);
// In CI every build is minified (tools/minify); a build.json saying otherwise fails the check.
const builtJson = existsSync(join(dist, "build.json")) ? JSON.parse(readFileSync(join(dist, "build.json"), "utf8")) : {};
const unminified = Boolean(process.env.CI) && builtJson.minified !== true;
const baseDir = process.env.BASE_DIST;
const base = baseDir && (existsSync(join(baseDir, "build.json")) || existsSync(join(baseDir, "sw.js"))) ? measureDir(baseDir) : null;
const vs = compareBuilds(now, base);
const ok = now.ok && now.parade.ok && !unminified; // now.ok holds line 1 and the every-flag line
const signed = (n) => (n === 0 ? "no change" : Math.abs(n) < 100 ? `${n > 0 ? "+" : ""}${n} bytes` : `${n > 0 ? "+" : ""}${kb(n)} KB`);
const pct = (n, of) => `${Math.round((n / of) * 100)}% used`;
const baseOf = (path) => base?.core.find((f) => f.path === path);
const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2);

const files = [...now.core].sort((a, b) => b.gz - a.gz);
const gone = base ? base.core.filter((f) => !now.core.some((n) => n.path === f.path)) : [];
const p = now.parade;
const md = [
  "## Phone budget",
  "",
  `### Offline core: ${now.coreOk ? "within budget" : "**over budget**"}`,
  "",
  unminified ? "**This build is not minified** (build.json `minified` is not true): install esbuild with `npm ci --prefix tools/minify --ignore-scripts` before the build.\n" : "",
  `To work with no signal a phone saves **${kb(now.gz)} KB** gzipped (${kb(now.raw)} KB raw, ${now.core.length} files) of a **${CORE_BUDGET_KB} KB** budget${now.region ? `: the core and the largest region, \`${now.region}\`` : ""}.`,
  "",
  `\`${bar(now.gz / 1024 / CORE_BUDGET_KB, 30)}\` ${pct(now.gz / 1024, CORE_BUDGET_KB)}`,
  "",
  now.every?.error ? `Every flag on: not measured (${now.every.error}). Report only; it does not fail the check.` : now.every ? `Every flag on: **${kb(now.every.gz)} KB** gzipped (${kb(now.every.raw)} KB raw) of the **${CORE_BUDGET_KB} KB** budget, ${pct(now.every.gz / 1024, CORE_BUDGET_KB)}${now.every.ok ? "" : ", **over**"}${now.every.only.length ? `. Only it has: ${now.every.only.map((f) => `\`${f}\``).join(", ")}` : ""}. ${now.every.ok ? "Within budget." : "**Over budget: this fails the check.**"}` : "",
  "",
  now.held.length ? `Also on the phone, not counted: ${now.held.map((f) => `\`${f.path}\` ${kb(f.gz)} KB`).join(", ")} gzipped.` : "",
  "",
  vs ? `Against main: **${signed(vs.core)}** gzipped (main: ${kb(base.gz)} KB${base.mode === "sw" ? ", read from its worker's lists" : ""}).` : "",
  "",
  `### One parade ready with its map: ${p.none ? "not measured" : p.ok ? "within budget" : "**over budget**"}`,
  "",
  p.none
    ? `Not measured: ${p.reason}.`
    : `One parade ready takes **${mb(p.bytes)} MB** over the wire (${p.files.length} files) of a **${mb(PARADE_BUDGET_BYTES)} MB** ceiling: the core, \`${p.region}\`, the map code and \`${p.map}\`. Text counts gzipped; map and font files are already compressed and count as they are.`,
  "",
  p.none ? "" : `\`${bar(p.bytes / PARADE_BUDGET_BYTES, 30)}\` ${pct(p.bytes, PARADE_BUDGET_BYTES)}`,
  "",
  !p.none && vs ? (vs.parade === null ? "Against main: not compared (main lists no packs or no map packs)." : `Against main: **${signed(vs.parade)}** (main: ${mb(base.parade.bytes)} MB).`) : "",
  "",
  now.extra.length ? `The map adds ${kb(now.extra.reduce((s, f) => s + f.gz, 0))} KB gzipped, saved after the first visit.` : "",
  "",
  "<details><summary>Every file in the offline core</summary>",
  "",
  `| File | Raw KB | Gzip KB | Share |${base ? " vs main |" : ""}`,
  `|---|---:|---:|---|${base ? "---:|" : ""}`,
  ...files.map((f) => {
    const was = baseOf(f.path);
    const diff = base ? ` ${was ? signed(f.gz - was.gz) : "new"} |` : "";
    return `| \`${f.path}\` | ${kb(f.raw)} | ${kb(f.gz)} | \`${bar(f.gz / now.gz, 15)}\` |${diff}`;
  }),
  ...gone.map((f) => `| ~~\`${f.path}\`~~ | | | | removed |`),
  "",
  "</details>",
].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
publish("budget", md);
process.exitCode = ok ? 0 : 1;
