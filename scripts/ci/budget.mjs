// CI: what a phone downloads on its first visit, against a budget.
// "First visit" is exactly the list the service worker saves for offline use (PRECACHE in
// dist/sw.js). The map and its code are saved after that, one by one, and are counted apart:
// they are not in the repo, so CI builds without them. The fonts are core files when the build has
// them (dist/fonts/*.woff2 in PRECACHE); when it does not, a fixed reserve is added to the core total.
// With BASE_DIST set to another build (main's), shows what this change adds or saves.
// Build first: npm run build
//   node scripts/ci/budget.mjs
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { publish, kb, bar } from "./publish.mjs";

const BUDGET_GZ_KB = 150; // everything needed to work offline, gzipped
// The two web fonts are not in the repo, so CI builds without them. They belong to the offline core,
// so a build without them keeps this much of the budget free for them (two woff2 files, already compressed).
const FONT_RESERVE_KB = 45;
const dist = fileURLToPath(new URL("../../dist/", import.meta.url));

function measure(dir) {
  const sw = readFileSync(join(dir, "sw.js"), "utf8");
  const list = (marker) => JSON.parse(sw.match(new RegExp(`const ${marker} = (\\[.*?\\]);`, "s"))[1]);
  const size = (path) => {
    const b = readFileSync(join(dir, path === "./" ? "index.html" : path));
    return { path: path === "./" ? "index.html" : path, raw: b.length, gz: gzipSync(b, { level: 9 }).length };
  };
  const pre = list("PRECACHE"); // "./" is index.html, so it is counted once
  // A phone saves the shared core and the data of the region it picked: the largest region counts.
  const regionMatch = sw.match(/const REGIONS = (\{.*?\});\r?\n/s);
  const regions = regionMatch ? JSON.parse(regionMatch[1]) : {};
  const regionData = Object.values(regions).map((files) => files.map(([p]) => p).filter((p) => p.startsWith("data/") && existsSync(join(dir, p))).map(size));
  const largest = regionData.sort((x, y) => y.reduce((s, f) => s + f.gz, 0) - x.reduce((s, f) => s + f.gz, 0))[0] ?? [];
  const core = [...pre.filter((p) => !(p === "index.html" && pre.includes("./"))).map(size), ...largest];
  const fonts = pre.some((p) => /^fonts\/.*\.woff2$/.test(p));
  const reserve = fonts ? 0 : FONT_RESERVE_KB * 1024;
  const extra = list("EXTRA").map(([p]) => p).filter((p) => existsSync(join(dir, p))).map(size);
  const sum = (files, k) => files.reduce((s, f) => s + f[k], 0);
  return { core, extra, raw: sum(core, "raw"), gz: sum(core, "gz") + reserve, reserve, extraGz: sum(extra, "gz") };
}

const now = measure(dist);
const base = process.env.BASE_DIST && existsSync(join(process.env.BASE_DIST, "sw.js")) ? measure(process.env.BASE_DIST) : null;
const ok = now.gz / 1024 <= BUDGET_GZ_KB;
const signed = (n) => (n === 0 ? "no change" : Math.abs(n) < 100 ? `${n > 0 ? "+" : ""}${n} bytes` : `${n > 0 ? "+" : ""}${kb(n)} KB`);
const baseOf = (path) => base?.core.find((f) => f.path === path);

const files = [...now.core].sort((a, b) => b.gz - a.gz);
const gone = base ? base.core.filter((f) => !now.core.some((n) => n.path === f.path)) : [];
const md = [
  "## Phone budget",
  "",
  `To work with no signal a phone saves **${kb(now.gz - now.reserve)} KB** gzipped (${kb(now.raw)} KB raw, ${now.core.length} files) of a **${BUDGET_GZ_KB} KB** budget: ${ok ? "within budget" : "**over budget**"}.`,
  "",
  now.reserve ? `The fonts are not in this build; ${FONT_RESERVE_KB} KB is reserved for them. The budget is checked against ${kb(now.gz)} KB.` : "",
  "",
  `\`${bar(now.gz / 1024 / BUDGET_GZ_KB, 30)}\`${Math.round((now.gz / 1024 / BUDGET_GZ_KB) * 100)}% used`,
  "",
  base ? `Against main: **${signed(now.gz - base.gz)}** gzipped (main: ${kb(base.gz)} KB).` : "",
  "",
  now.extra.length
    ? `The map adds ${kb(now.extraGz)} KB gzipped, saved after the first visit.`
    : "The map files are not in the repo, so this build has none; the map is saved after the first visit and is not counted here.",
  "",
  "<details><summary>Every file</summary>",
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
