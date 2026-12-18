// One-off, 12-18-26: file the follow-up to the offline tightening guards (#340, Task 4) under #340, with its
// board fields. Safe to run again: the issue is matched by title and only filled in or corrected.
//
// Usage: node scripts/github/2026-12-18-file-esbuild-guard.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-18-file-esbuild-guard.mjs <owner/repo> <project owner> <project number>");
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
  title: "Core import guard on esbuild's import graph",
  labels: ["step-1", "enhancement"],
  milestone: "Early season", parent: 340,
  step: "Step 1: Go live", kind: "Build", priority: 3, size: "S", who: "Claude", status: "Backlog", target: "2027-02-28",
  upkeep: "None",
  body: `The offline tightening plan's Task 4 added two guards in \`lib/tree-shake.mjs\`: a core file may import only core files, and an export of a core module that only map or admin code uses is listed. Both read the JavaScript as text, and four kinds of unusual code get past them (accepted as known limits, 12-17-26; written in the guard's header comment):

- an import by site-root path or with a query (\`/lib/../../map.mjs?v=1\`) escapes the core guard;
- the stranded-export check counts the name as text, so a shadowing parameter or an object method of the same name hides a stranded export;
- an \`export { x }\` list with no semicolon swallows the statements after it;
- a regular expression after \`if (...)\` is read as division, so import-like text in the pattern counts as an import.

The budget line, the equivalence compare and the offline drills still catch a core file that reaches into map code.

- [ ] A ruling first: whether \`npm test\` may use esbuild (today it is installed only in \`tools/minify/\` for builds that deploy; the root stays dependency-free).
- [ ] If yes: build the import graph from esbuild's metafile, which closes the first, third and fourth. The second needs names per importer, which the metafile does not give; say how it is handled or keep it as a limit.
- [ ] The guard's tests cover each case above.`,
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
