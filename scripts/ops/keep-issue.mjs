// Ops: keep one open issue per label. --open files or refreshes it, --note comments on it (opening it
// when none is open), --close comments and closes it.
//   node scripts/ops/keep-issue.mjs --label <label> --title <title>
//     (--open --body-file <file> | --note --body-file <file> | --close --comment <text>)
// Uses the gh CLI; GH_TOKEN and REPO (owner/name) come from the environment and are never printed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function parseKeepArgs(argv) {
  const out = { label: undefined, title: undefined, mode: undefined, bodyFile: undefined, comment: undefined };
  const value = (i, flag) => {
    if (i >= argv.length) throw new Error(`${flag} needs a value`);
    return argv[i];
  };
  let modes = 0;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--label") out.label = value(++i, arg);
    else if (arg === "--title") out.title = value(++i, arg);
    else if (arg === "--body-file") out.bodyFile = value(++i, arg);
    else if (arg === "--comment") out.comment = value(++i, arg);
    else if (arg === "--open" || arg === "--note" || arg === "--close") {
      out.mode = arg.slice(2);
      modes++;
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if (!out.label) throw new Error("--label is required");
  if (!out.title) throw new Error("--title is required");
  if (modes !== 1) throw new Error("give one of --open, --note or --close");
  if (out.mode !== "close" && !out.bodyFile) throw new Error(`--${out.mode} needs --body-file`);
  if (out.mode === "close" && !out.comment) throw new Error("--close needs --comment");
  return out;
}

export function keepIssue({ label, title, mode, bodyFile, comment }, { gh, readFile = (p) => readFileSync(p, "utf8"), env = process.env }) {
  if (!env.GH_TOKEN) throw new Error("GH_TOKEN is not set");
  if (!env.REPO) throw new Error("REPO is not set (owner/name)");
  const repo = ["--repo", env.REPO];
  const found = JSON.parse(gh(["issue", "list", ...repo, "--label", label, "--state", "open", "--json", "number", "--limit", "100"]) || "[]");

  if (mode === "close") {
    for (const { number } of found) gh(["issue", "close", String(number), ...repo, "--comment", comment]);
    return;
  }
  readFile(bodyFile); // fail early on a missing file, before touching anything
  if (found.length && mode === "note") {
    gh(["issue", "comment", String(found[0].number), ...repo, "--body-file", bodyFile]);
    return;
  }
  if (found.length) {
    gh(["issue", "edit", String(found[0].number), ...repo, "--title", title, "--body-file", bodyFile]);
    return;
  }
  const labels = JSON.parse(gh(["label", "list", ...repo, "--search", label, "--json", "name", "--limit", "100"]) || "[]");
  if (!labels.some((l) => l.name === label)) gh(["label", "create", label, ...repo]);
  gh(["issue", "create", ...repo, "--title", title, "--body-file", bodyFile, "--label", label]);
}

const runGh = (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    keepIssue(parseKeepArgs(process.argv.slice(2)), { gh: runGh });
  } catch (err) {
    const detail = String(err.stderr || err.message).trim();
    console.error(`keep-issue: ${detail}`);
    process.exit(1);
  }
}
