// One-off, 12-17-26: file the offline tightening plan under the Offline packs epic (#172), with its
// board fields. Safe to run again: the issue is matched by title and only filled in or corrected.
//
// Usage: node scripts/github/2026-12-17-file-offline-tightening.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-17-file-offline-tightening.mjs <owner/repo> <project owner> <project number>");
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
  title: "Offline tightening: a smaller core and smarter packs",
  labels: ["step-1", "enhancement"],
  milestone: "Early season", parent: 172,
  step: "Step 1: Go live", kind: "Build", priority: 2, size: "L", who: "Claude", status: "Backlog", target: "2027-01-15",
  upkeep: "A budget check after each new feature or region",
  body: `The developer's direction (12-17-26): the offline package needs serious tightening. The core budget is 160 KB (since 12-16). The core is about 146 KB with every flag off, but with every flag on it reached 160.7 KB in #339 (regions by state), before that PR's trim. CI budgets only the flags-off build. The page now covers 13 divisions in 3 states and 351 parades, and more places can come.

- [ ] A plan first, then lanes. Weigh:
  - what has to live in the core, and what can load with a division or a feature;
  - sharding the shared data (the regions index, the parade-to-region index, the former ids) by state or division;
  - feature code out of the core when its flag is on (packs per feature);
  - the size of the minified core per file, from \`tools/minify/\`;
  - budgeting the every-flag build in CI as well.
- [ ] A phone still saves the core plus its chosen division and works with no signal; saved phones keep what they hold.
- [ ] The offline drill and the phone checks pass with every flag off and on.

After #323 and its phone checks.`,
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
