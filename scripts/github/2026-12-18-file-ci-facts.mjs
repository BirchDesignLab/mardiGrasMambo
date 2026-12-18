// One-off, 12-18-26: file "CI writes the README numbers" under the Delivery epic (#170), with its
// board fields. Safe to run again: the issue is matched by title and only filled in or corrected.
//
// Usage: node scripts/github/2026-12-18-file-ci-facts.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-18-file-ci-facts.mjs <owner/repo> <project owner> <project number>");
  process.exit(1);
}
const projectNumber = Number(projectNumberText);
const run = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 }).trim();
const api = (path, method = "GET", body) =>
  JSON.parse(run(["api", path, "-X", method, ...(body ? ["--input", "-"] : [])], body ? JSON.stringify(body) : undefined) || "null");
const gql = (query, variables = {}) => {
  const out = JSON.parse(run(["api", "graphql", "--input", "-"], JSON.stringify({ query, variables })));
  if (out.errors) throw new Error(JSON.stringify(out.errors));
  return out.data;
};
const log = (...a) => console.log(...a);

const ISSUE = {
  title: "CI writes the README numbers itself",
  labels: ["step-1", "enhancement"],
  milestone: "Early season", parent: 170,
  step: "Step 1: Go live", kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-01-15",
  upkeep: "Less: nobody fixes the README numbers by hand again",
  body: `The README and \`docs/how-it-works.md\` carry public numbers in \`facts\` spans: parades, towns, routes, core size and the test count. CI's Public numbers step checks them on the merge with main and fails when one is stale. Today a person or a lane then fixes them locally: merge main in, install the minifier, build with maps, run the tests for a TAP file, run \`node scripts/facts.mjs --write --tap <file>\`, commit and push. That has tripped several pull requests (343, 347, and a lane worktree for 351), each time because a local build was not minified or lacked maps. PR 352 stops an unminified build from writing a wrong core size, but the hand step remains.

The developer, 12-18-26: "i'd rather the ci do all this in the first place".

Goal: no person or lane runs \`facts.mjs\` by hand; CI keeps the numbers true.

- [ ] Ruling first, one of:
  - **A. Fix on the pull request.** When the numbers are stale, CI commits the rewritten spans to the PR's own branch (same-repository branches only). A push made with the workflow's own token starts no new CI run, so the head commit would have no checks; this needs a token that does start one (a GitHub App or a fine-grained token, set up by the developer, see #222), or the checks must not be required on that commit.
  - **B. Fix after the merge (recommended).** The Public numbers step on a pull request reports but does not fail. After a merge to main, a workflow rebuilds (minified, with maps), runs the tests for the count and, if any span moved, opens or updates one pull request \`bot/facts\`, as the season data bot does with \`bot/season-data\`. The developer merges it like any other.
- [ ] Build the chosen one; the CI workflow and \`scripts/facts.mjs\` are the only code touched.
- [ ] CLAUDE.md, CONTRIBUTING.md and lane briefs drop the "run facts --write" step.
- [ ] Shown on one real pull request that moves a number.`,
};

const issues = [1, 2, 3, 4].flatMap((p) => api(`repos/${repo}/issues?state=all&per_page=100&page=${p}`)).filter((i) => !i.pull_request);
const milestone = api(`repos/${repo}/milestones?state=all&per_page=100`).find((m) => m.title === ISSUE.milestone);
if (!milestone) throw new Error(`no milestone ${ISSUE.milestone}`);
const payload = { title: ISSUE.title, body: ISSUE.body, labels: ISSUE.labels, milestone: milestone.number };
const existing = issues.find((i) => i.title === ISSUE.title)?.number;
const num = existing ?? api(`repos/${repo}/issues`, "POST", payload).number;
if (existing) api(`repos/${repo}/issues/${num}`, "PATCH", payload);
log(existing ? "updated" : "created", num, ISSUE.title);

const kids = api(`repos/${repo}/issues/${ISSUE.parent}/sub_issues?per_page=100`).map((x) => x.number);
if (!kids.includes(num)) {
  api(`repos/${repo}/issues/${ISSUE.parent}/sub_issues`, "POST", { sub_issue_id: api(`repos/${repo}/issues/${num}`).id, replace_parent: true });
  log(`sub-issue ${ISSUE.parent} <- ${num}`);
}

const proj = gql(`query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id fields(first:50){nodes{... on ProjectV2FieldCommon{id name dataType} ... on ProjectV2SingleSelectField{options{id name}}}}}}}`,
  { o: projectOwner, n: projectNumber }).user.projectV2;
const field = (n) => proj.fields.nodes.find((f) => f.name === n);
const PRIORITY = ["P0: blocks go-live", "P1: before the season", "P2: this season if time", "P3: later"];
const setValue = (item, fname, value) =>
  gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:ProjectV2FieldValue!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:$v}){clientMutationId}}`,
    { p: proj.id, i: item, f: field(fname).id, v: value });
const setSelect = (item, fname, name) => {
  const o = field(fname).options.find((x) => x.name === name);
  if (!o) throw new Error(`no option ${name} on ${fname}`);
  setValue(item, fname, { singleSelectOptionId: o.id });
};
const nodeId = api(`repos/${repo}/issues/${num}`).node_id;
const item = gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`, { p: proj.id, c: nodeId }).addProjectV2ItemById.item.id;
setSelect(item, "Step", ISSUE.step);
setSelect(item, "Kind", ISSUE.kind);
setSelect(item, "Priority", PRIORITY[ISSUE.priority]);
setSelect(item, "Size", ISSUE.size);
setSelect(item, "Who", ISSUE.who);
setSelect(item, "Status", ISSUE.status);
setValue(item, "Target", { date: ISSUE.target });
setValue(item, "Yearly upkeep", { text: ISSUE.upkeep });
log("fields", num);
