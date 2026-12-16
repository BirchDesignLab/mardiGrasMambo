// CI: gathers every check's report into one comment on the pull request, and edits that same
// comment on each push instead of adding another. Run by .github/workflows/ci-comment.yml after CI
// finishes, from main's copy, so pull requests from forks get the comment too. Never runs the pull
// request's code: reports are read as text from ci-out/report-*.md.
// Needs: GH_TOKEN, REPO (owner/name), RUN_URL, SHA (the pull request's head commit), and either
//   RUN_ID (the CI run: job results come from the API) or one RESULT_<JOB> per job
//   ("success", "failure", "cancelled" or "skipped");
//   PR (number), or HEAD_REPO (owner/name the head commit came from) to find the open pull request.
//   node scripts/ci/pr-comment.mjs            (DRY_RUN=1 prints the comment instead)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { outDir } from "./publish.mjs";
import { upsertMarkedComment } from "./preview-comment.mjs";

const MARKER = "<!-- mambo-ci -->";
// `job` is the job's name in ci.yml, as the API reports it.
export const JOBS = [
  { key: "CODE", report: "code", job: "Code and data" },
  { key: "SEASON", report: "season", job: "Season dashboard" },
  { key: "BUDGET", report: "budget", job: "Phone budget" },
  { key: "PHONE", report: "phone", job: "Real phone, then no signal" },
  { key: "FLAGS", report: "flags", job: "Every flag on" },
  { key: "OFFLINE_DRILL", report: "offline-drill", job: "Offline drill" },
  { key: "OFFLINE_DRILL_FLAGS", report: "offline-drill-flags", job: "Offline drill, every flag on" },
  { key: "LIVE", report: "live", job: "Live features on a faked parade day" },
  { key: "MIGRATIONS", report: "migrations", job: "Database migrations" },
  { key: "RECORD", report: "record", job: "Public record" },
];
const ICON = { success: "🟢", failure: "🔴", cancelled: "⚪", skipped: "⚪" };
const WORD = { success: "pass", failure: "**fail**", cancelled: "cancelled", skipped: "skipped" };
// GitHub refuses a comment over 65,536 characters; stay well under it.
export const LIMIT = 60000;
// A report's own folded block longer than this stays on the run's summary page only.
const LONG_BLOCK = 1500;

// The API's conclusions, folded into the four words above.
export function resultsFromJobs(jobs) {
  const byName = new Map(jobs.map((j) => [j.name, j.conclusion ?? j.status]));
  const fold = (c) => (c === "success" || c === "skipped" || c === "cancelled" ? c : c ? "failure" : "skipped");
  return Object.fromEntries(JOBS.map((j) => [j.key, fold(byName.get(j.job))]));
}

// The open pull request whose head is this commit from this repository.
export function findPr(pulls, sha, headRepo) {
  return pulls.find((p) => p.head?.sha === sha && p.head?.repo?.full_name === headRepo)?.number ?? null;
}

// The first sentence worth showing from a report: the line after its heading.
function headline(md) {
  const line = md.split("\n").find((l) => l.trim() && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith("`"));
  return (line ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
}

// Each folded block (<details> to its own </details>, nesting counted) longer than LONG_BLOCK
// becomes one line pointing at the run's summary page, which keeps every report whole.
export function foldLong(md, runUrl) {
  const out = [];
  let i = 0;
  while (i < md.length) {
    const start = md.indexOf("<details", i);
    if (start < 0) { out.push(md.slice(i)); break; }
    const tag = /<\/?details\b[^>]*>/g;
    tag.lastIndex = start;
    let depth = 0, end = -1;
    for (let m; (m = tag.exec(md)); ) {
      depth += m[0][1] === "/" ? -1 : 1;
      if (depth === 0) { end = m.index + m[0].length; break; }
    }
    if (end < 0) { out.push(md.slice(i)); break; }
    const block = md.slice(start, end);
    out.push(md.slice(i, start));
    if (block.length > LONG_BLOCK) {
      const title = /<summary>([\s\S]*?)<\/summary>/.exec(block)?.[1].replace(/<[^>]+>/g, "").trim() || "More";
      out.push(`*${title}: on [the run's summary page](${runUrl}).*`);
    } else out.push(block);
    i = end;
  }
  return out.join("");
}

export function commentBody({ results, sha, runUrl }) {
  const failing = results.filter((r) => r.result === "failure");
  const head = [
    MARKER,
    `# ${failing.length ? `🔴 ${failing.length} of ${results.length} checks failing` : "🟢 Every check passed"}`,
    "",
    "| | Check | Headline |",
    "|---|---|---|",
    ...results.map((r) => `| ${ICON[r.result] ?? "⚪"} ${WORD[r.result] ?? r.result} | ${r.job} | ${headline(r.md) || "no report"} |`),
    "",
    `Commit \`${String(sha ?? "").slice(0, 7)}\`. [The full run](${runUrl}) has every log and every report in full, and the **phone-screenshots** artifact holds what the phones saw.`,
    "",
  ];
  const section = (r) => [
    `<details${r.result === "failure" || r.report === "season" ? " open" : ""}><summary><b>${r.job}</b></summary>`,
    "",
    // The season report's own heading repeats the summary line; drop one level of heading noise.
    foldLong(r.md.replace(/^## .*\n+/, ""), runUrl),
    "</details>",
    "",
  ].join("\n");
  const foot = "<sub>Updated on every push. Free to run: Node and Chrome come with the runner, nothing is installed.</sub>";
  // When it runs long, passing checks' sections go first, from the end; failing ones go last.
  const withReport = results.filter((r) => r.md);
  const dropOrder = [...withReport.filter((r) => r.result !== "failure").reverse(), ...withReport.filter((r) => r.result === "failure").reverse()];
  const kept = new Set(withReport.map((r) => r.report));
  const build = () => [...head, ...withReport.filter((r) => kept.has(r.report)).map(section), foot].join("\n");
  let body = build();
  for (const r of dropOrder) {
    if (body.length <= LIMIT) break;
    kept.delete(r.report);
    body = build();
  }
  if (body.length > LIMIT) return body.slice(0, LIMIT - 200) + `\n\n*Cut short: the rest is on [the run's summary page](${runUrl}).*`;
  if (kept.size < withReport.length) return body.replace(foot, `*Some sections left out for length: every report is on [the run's summary page](${runUrl}).*\n\n${foot}`);
  return body;
}

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, stdio: [input ? "pipe" : "ignore", "pipe", "inherit"] });
// Every page of a list from the API, flattened (the jobs list wraps its items in { jobs }).
const ghList = (path) => JSON.parse(gh(["api", "--paginate", "--slurp", path])).flatMap((page) => page.jobs ?? page);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const env = { ...process.env };
  const given = Object.fromEntries(JOBS.filter((j) => env[`RESULT_${j.key}`]).map((j) => [j.key, env[`RESULT_${j.key}`]]));
  const fromApi = env.RUN_ID && !Object.keys(given).length ? resultsFromJobs(ghList(`repos/${env.REPO}/actions/runs/${env.RUN_ID}/jobs`)) : {};
  const results = JOBS.map((j) => {
    const file = `${outDir}report-${j.report}.md`;
    const md = existsSync(file) ? readFileSync(file, "utf8") : "";
    return { ...j, result: given[j.key] ?? fromApi[j.key] ?? "skipped", md };
  });
  const body = commentBody({ results, sha: env.SHA, runUrl: env.RUN_URL });
  if (env.DRY_RUN) {
    console.log(body);
  } else {
    if (!env.PR) {
      const pr = findPr(ghList(`repos/${env.REPO}/pulls?state=open&per_page=100`), env.SHA, env.HEAD_REPO);
      if (!pr) {
        console.log(`No open pull request has ${env.SHA} from ${env.HEAD_REPO} at its head (pushed again since?); nothing posted.`);
        process.exit(0);
      }
      env.PR = String(pr);
    }
    console.log(upsertMarkedComment(MARKER, body, { gh, env }));
  }
}
