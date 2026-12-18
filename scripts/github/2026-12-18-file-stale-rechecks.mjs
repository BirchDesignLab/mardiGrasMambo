// One-off, 12-18-26: file the hand recheck of runs the season bot cannot read, under #46, with its
// board fields. Safe to run again: the issue is matched by title and only filled in or corrected.
//
// Usage: node scripts/github/2026-12-18-file-stale-rechecks.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-18-file-stale-rechecks.mjs <owner/repo> <project owner> <project number>");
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
  title: "Recheck by hand the runs the season bot cannot read, before the stale guard fails",
  labels: ["data", "season-data"],
  milestone: "Ready for the first parade", parent: 46,
  step: "Season data", kind: "Data", priority: 1, size: "S", who: "Claude", status: "Ready", target: "2026-12-24",
  upkeep: "Each season: the runs on the season PR's Not rechecked list, a few times before Mardi Gras",
  body: `In season the data check fails every pull request once a run dated within 21 days was last checked more than 7 days ago. The season data bot moves \`checked\` only when it can read a page that still names the date. On the 12-18 run it could not for 23 runs: pages that time out (Cajun Coast's whole site, the Bayou Mardi Gras Association), refuse plain reads (Cullman, Lake Arthur), give a 503 (Freret), or name a second date near the parade (D'Ville, Opelousas, Tee-Mamou Iota).

When each starts failing if nobody rechecks it:

- 12-26: Bayou Mardi Gras Association (01-16)
- 12-27: D'Ville (01-17)
- 01-09 to 01-10: Freret, Lake Arthur, Lake Charles Zydeco
- 01-15 to 01-19: Adonis, Baldwin, Dionysius, Galatea, Hannibal, Nike, Amani, Hera, Hephaestus, Franklin, Siracusaville (Cajun Coast); Lake Charles Barkus, Omega, Children's stroll; Cullman; Eunice, Opelousas, Tee-Mamou Iota

Leads to settle on the way: the Lake Charles events page shows Feb 9 2027 near Barkus (data 02-06), and the parade blog shows Jan 30 near the Zydeco parade (data 01-31).

- [ ] Each run reread from a page and rechecked, or its disagreement recorded
- [ ] Runs whose pages cannot be read at all are listed for a person
- [ ] The two Lake Charles leads settled`,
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
