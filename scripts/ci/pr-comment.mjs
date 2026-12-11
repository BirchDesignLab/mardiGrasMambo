// CI: gathers every check's report into one comment on the pull request, and edits that same
// comment on each push instead of adding another. Runs in the workflow's last job.
// Needs: GH_TOKEN, REPO (owner/name), PR (number), RUN_URL, SHA, and one RESULT_<JOB> per job
// ("success", "failure", "cancelled" or "skipped"). Reports are read from ci-out/report-*.md.
//   node scripts/ci/pr-comment.mjs            (DRY_RUN=1 prints the comment instead)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { outDir } from "./publish.mjs";

const MARKER = "<!-- mambo-ci -->";
const JOBS = [
  { key: "CODE", report: "code", title: "Code and data" },
  { key: "SEASON", report: "season", title: "Season dashboard" },
  { key: "BUDGET", report: "budget", title: "Phone budget" },
  { key: "PHONE", report: "phone", title: "Real phone, real Chrome, then no signal" },
  { key: "FLAGS", report: "flags", title: "Every flag on" },
  { key: "LIVE", report: "live", title: "Live features on a faked parade day" },
  { key: "MIGRATIONS", report: "migrations", title: "Database migrations" },
  { key: "RECORD", report: "record", title: "Public record" },
];
const ICON = { success: "🟢", failure: "🔴", cancelled: "⚪", skipped: "⚪" };
const WORD = { success: "pass", failure: "**fail**", cancelled: "cancelled", skipped: "skipped" };

// The first sentence worth showing from a report: the line after its heading.
function headline(md) {
  const line = md.split("\n").find((l) => l.trim() && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith("`"));
  return (line ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
}

const env = process.env;
const results = JOBS.map((j) => {
  const file = `${outDir}report-${j.report}.md`;
  const md = existsSync(file) ? readFileSync(file, "utf8") : "";
  return { ...j, result: env[`RESULT_${j.key}`] ?? "skipped", md };
});
const failing = results.filter((r) => r.result === "failure");
const sha = (env.SHA ?? "").slice(0, 7);

const body = [
  MARKER,
  `# ${failing.length ? `🔴 ${failing.length} of ${results.length} checks failing` : "🟢 Every check passed"}`,
  "",
  "| | Check | Headline |",
  "|---|---|---|",
  ...results.map((r) => `| ${ICON[r.result] ?? "⚪"} ${WORD[r.result] ?? r.result} | ${r.title} | ${headline(r.md) || "no report"} |`),
  "",
  `Commit \`${sha}\`. [The full run](${env.RUN_URL}) has every log, and the **phone-screenshots** artifact holds what the phones saw.`,
  "",
  ...results.filter((r) => r.md).flatMap((r) => [
    `<details${r.result === "failure" || r.report === "season" ? " open" : ""}><summary><b>${r.title}</b></summary>`,
    "",
    // The season report's own heading repeats the summary line; drop one level of heading noise.
    r.md.replace(/^## .*\n+/, ""),
    "</details>",
    "",
  ]),
  "<sub>Updated on every push. Free to run: Node and Chrome come with the runner, nothing is installed.</sub>",
].join("\n");

if (env.DRY_RUN) {
  console.log(body);
} else {
  const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, stdio: [input ? "pipe" : "ignore", "pipe", "inherit"] });
  const mine = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${env.REPO}/issues/${env.PR}/comments`]))
    .flat().find((c) => c.body?.startsWith(MARKER));
  const payload = JSON.stringify({ body });
  if (mine) gh(["api", "-X", "PATCH", `repos/${env.REPO}/issues/comments/${mine.id}`, "--input", "-"], payload);
  else gh(["api", "-X", "POST", `repos/${env.REPO}/issues/${env.PR}/comments`, "--input", "-"], payload);
  console.log(mine ? `Updated comment ${mine.id}` : "Posted a new comment");
}
