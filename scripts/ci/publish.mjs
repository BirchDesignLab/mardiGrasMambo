// Where each CI check sends its Markdown report: the console, the run's summary page, and
// ci-out/report-<name>.md (uploaded so the pull request comment can gather every section).
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const outDir = fileURLToPath(new URL("../../ci-out/", import.meta.url));

export function publish(name, markdown) {
  const md = markdown.endsWith("\n") ? markdown : markdown + "\n";
  console.log(md);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}report-${name}.md`, md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
}

// A bar of `width` blocks, `share` of them filled.
export function bar(share, width = 20) {
  const filled = Math.max(0, Math.min(width, Math.round(share * width)));
  return "█".repeat(filled) + "░".repeat(width - filled);
}

export const kb = (bytes) => (bytes / 1024).toFixed(1);
