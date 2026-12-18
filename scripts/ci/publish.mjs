// Where each CI check sends its Markdown report: the console, the run's summary page, and
// ci-out/report-<name>.md (uploaded so the pull request comment can gather every section).
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const outDir = fileURLToPath(new URL("../../ci-out/", import.meta.url));

// `append` adds this section after what the report file already holds (a second run of one check);
// by default the file is overwritten. `dir` is where the file goes: ci-out/ unless a test says so.
export function publish(name, markdown, { append = false, dir = outDir } = {}) {
  const md = markdown.endsWith("\n") ? markdown : markdown + "\n";
  console.log(md);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `report-${name}.md`);
  if (append && existsSync(file)) appendFileSync(file, "\n" + md);
  else writeFileSync(file, md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
}

// A bar of `width` blocks, `share` of them filled.
export function bar(share, width = 20) {
  const filled = Math.max(0, Math.min(width, Math.round(share * width)));
  return "█".repeat(filled) + "░".repeat(width - filled);
}

export const kb = (bytes) => (bytes / 1024).toFixed(1);
