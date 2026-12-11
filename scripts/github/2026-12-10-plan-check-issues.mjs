// One-off, run once on 12-10-26: bring the board in line with the cross-check of the task plans.
// Files one issue (the 200 percent text and focus checks, which had none) with its parent epic,
// milestone and board fields, and rewrites four issue bodies whose "Done when" lists no longer
// matched what the plans build. Matched by number or exact title, so a second --apply changes nothing.
//
// Usage: node scripts/github/2026-12-10-plan-check-issues.mjs [--dry-run | --apply] [--words <word list file>]
// Needs the gh CLI signed in as THobbs23 with repo and project scopes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const argv = process.argv.slice(2);
const APPLY = argv.includes("--apply");
const wordsAt = argv.indexOf("--words");
const WORDS = wordsAt >= 0 ? readFileSync(argv[wordsAt + 1], "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((p) => new RegExp(p, "i")) : [];

const REPO = "BirchDesignLab/mardiGrasMambo";
const PROJECT_OWNER = "BirchDesignLab";
const PROJECT_NUMBER = 6;
const LOGIN = "THobbs23";

const run = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 }).trim();
const api = (path, method = "GET", body) =>
  JSON.parse(run(["api", path, "-X", method, ...(body ? ["--input", "-"] : [])], body ? JSON.stringify(body) : undefined) || "null");
const gql = (query, variables = {}) => {
  const out = JSON.parse(run(["api", "graphql", "--input", "-"], JSON.stringify({ query, variables })));
  if (out.errors) throw new Error(JSON.stringify(out.errors));
  return out.data;
};
const log = (...a) => console.log(...a);
const B = (what, done, upkeep = "none") =>
  `${what}\n\nDone when:\n${done.map((d) => `- [ ] ${d}`).join("\n")}\n\nYearly hand work: ${upkeep}.`;

const NEW = {
  title: "Readable at 200% text and usable by keyboard: reflow and focus checks",
  parent: 50,
  milestone: "Early season",
  labels: ["accessibility"],
  fields: { Status: "Backlog", Step: "Ongoing", Kind: "Build", Priority: "P2: this season if time", Size: "M", Who: "Claude", Target: "2027-01-15", "Yearly upkeep": "None" },
  body: B("Every screen has to reflow with nothing cut off at 150 and 200 percent text size on a narrow phone, and keyboard focus has to be visible everywhere. Today several screens overflow at 200 percent and two focus rings fail contrast. The phone check gains reflow and focus checks that fail when a screen breaks, and the stylesheet is fixed with the least change. Nothing looks different at 100 percent. It ships as its own pull request, with the browser tour, ahead of the season's new features.",
    ["The phone check fails on overflow at 150 and 200 percent text, at 320 and 390 px wide", "Every focusable control shows a focus ring that reaches 3:1 contrast", "Screenshots at 100 percent match before and after, apart from the ring"]),
};

const REWRITES = [
  { n: 216, body: B("Show the National Weather Service forecast at a parade's start corner for its roll time, with its source and when it was fetched. The backend reads the forecast on its hourly schedule and the page gets it inside the status reply it already asks for, so a phone never calls the weather service and nothing about a visitor reaches it.",
      ["The forecast shows with its source and fetch time", "No request from the page goes to any host but its own and the backend", "The privacy line and the content policy are unchanged", "With no signal the page shows the last forecast it saved with its age, or nothing"]) },
  { n: 178, body: B("Bigger work (events, year-round, anything not ready for visitors) has to merge and ship dark. A named list of flags in one data file, each off on the live page and on in previews. A feature ships by deleting its flag. The page also honours a device's own copy of the flags; the admin screen's switch for it comes with scoped keys (#195).",
      ["Flags are declared in one place", "CI builds and tests once with every flag on and once with every flag off", "The page honours a device's own copy of the flags"]) },
  { n: 195, body: B("Keys become scoped and expiring, with capabilities such as `live:post`, `live:status`, `live:hide`, `reports:read` and notes. A keyed hand can post a status (rolled, delayed, cancelled, moved, ended) that shows as its own banner with its source and age, and can switch live readings off for one event. The admin screen gains a \"This device\" section where a key that may do so turns a flag on for that device only (#178).",
      ["Capabilities are checked on the server for each action", "A posted status shows as a banner with source and age", "The kill switch hides live readings for one event within a minute", "Revoking a key works", "A device with the right key can switch a flag on for itself"]) },
  { n: 225, body: B("The first device key is made after the live protocol work lands, so it is born with scopes and an expiry. It lets the developer's phone post status from anywhere (a rain-out, a move), read corrections, and do QA notes if that changes. The key itself stays on the computer that made it and the phone that scans it; only its hash goes into the database, through an \"Add admin key\" workflow started by hand from the Actions tab. Turn the corrections form on at the same time (#17).",
      ["The key is made with `scripts/admin/new-key.mjs` and its scopes and expiry noted", "Its hash is added by the \"Add admin key\" workflow", "A status post from the phone shows on the page", "The corrections form is switched on"]) },
];

const DASH = String.fromCharCode(8212);
const lint = (where, text) => {
  const bad = [];
  if (text.includes(DASH)) bad.push("em dash");
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)) bad.push("email address");
  if (/(^|[^\w])[A-Za-z]:[\\/](?!\/)/.test(text) || /\/Users\//.test(text)) bad.push("local path");
  if (/private\//i.test(text)) bad.push("pointer to private notes");
  if (WORDS.some((re) => re.test(text))) bad.push("word list");
  return bad.map((b) => `${where}: ${b}`);
};
const problems = [...lint("new issue", `${NEW.title}\n${NEW.body}`), ...REWRITES.flatMap((r) => lint(`#${r.n}`, r.body))];

const login = run(["api", "user", "-q", ".login"]);
log(`mode: ${APPLY ? "APPLY" : "dry run (nothing is written)"}   gh account: ${login}`);
if (APPLY && login !== LOGIN) { console.error(`signed in as ${login}, not ${LOGIN}; stopping before any write`); process.exit(1); }

const proj = gql(`query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id fields(first:50){nodes{... on ProjectV2FieldCommon{id name} ... on ProjectV2SingleSelectField{options{id name}}}}}}}`, { o: PROJECT_OWNER, n: PROJECT_NUMBER }).user.projectV2;
const field = (n) => proj.fields.nodes.find((f) => f.name === n);
for (const [k, v] of Object.entries(NEW.fields)) {
  if (!field(k)) problems.push(`no board field ${k}`);
  else if (field(k).options && !field(k).options.some((o) => o.name === v)) problems.push(`${k} has no option ${v}`);
}
const milestone = api(`repos/${REPO}/milestones?state=open&per_page=100`).find((m) => m.title === NEW.milestone);
if (!milestone) problems.push(`no milestone ${NEW.milestone}`);
if (problems.length) { log("PROBLEMS (nothing was written):\n" + problems.map((p) => `  - ${p}`).join("\n")); process.exit(1); }

let planned = 0;
let written = 0;
const change = (desc, fn) => {
  if (!APPLY) { planned++; log(`  PLAN ${desc}`); return null; }
  log(`  DO   ${desc}`);
  written++;
  return fn();
};
const norm = (s) => (s ?? "").replace(/\r\n/g, "\n").trim();

for (const r of REWRITES) {
  const live = api(`repos/${REPO}/issues/${r.n}`);
  if (live.state !== "open") { log(`#${r.n}: closed, left alone`); continue; }
  if (norm(live.body) === norm(r.body)) { log(`#${r.n}: body already as planned`); continue; }
  change(`#${r.n} rewrite body (${live.title})`, () => api(`repos/${REPO}/issues/${r.n}`, "PATCH", { body: r.body }));
}

const found = JSON.parse(run(["issue", "list", "--repo", REPO, "--state", "all", "--search", `"${NEW.title}" in:title`, "--json", "number,title,id"])).find((i) => i.title === NEW.title);
let issue = found ? api(`repos/${REPO}/issues/${found.number}`) : null;
if (issue) log(`new issue: #${issue.number} already exists`);
else issue = change(`create "${NEW.title}" [${NEW.labels.join(", ")}] milestone ${NEW.milestone}`, () =>
  api(`repos/${REPO}/issues`, "POST", { title: NEW.title, body: NEW.body, labels: NEW.labels, milestone: milestone.number }));

const parentOf = issue?.parent_issue_url ? Number(issue.parent_issue_url.split("/").pop()) : null;
if (parentOf !== NEW.parent) change(`sub-issue of #${NEW.parent}`, () => api(`repos/${REPO}/issues/${NEW.parent}/sub_issues`, "POST", { sub_issue_id: issue.id, replace_parent: true }));

const itemOf = (nodeId) => gql(`query($c:ID!){node(id:$c){... on Issue{projectItems(first:20){nodes{id project{id} fieldValues(first:30){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldDateValue{date field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{name}}}}}}}}}}`, { c: nodeId }).node.projectItems.nodes.find((i) => i.project.id === proj.id);
let item = issue ? itemOf(issue.node_id) : null;
const have = {};
for (const fv of item?.fieldValues.nodes ?? []) if (fv.field?.name) have[fv.field.name] = fv.name ?? fv.date ?? fv.text;
const diffs = Object.entries(NEW.fields).filter(([k, v]) => have[k] !== v);
if (diffs.length) change(`board fields: ${diffs.map(([k, v]) => `${k}=${v}`).join(", ")}`, () => {
  if (!item) {
    // The board's own auto-add can get there first; then the item is looked up instead.
    try { item = { id: gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`, { p: proj.id, c: issue.node_id }).addProjectV2ItemById.item.id }; }
    catch { item = itemOf(issue.node_id); }
  }
  for (const [k, v] of diffs) {
    const f = field(k);
    const value = k === "Target" ? { date: v } : k === "Yearly upkeep" ? { text: v } : { singleSelectOptionId: f.options.find((o) => o.name === v).id };
    gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:ProjectV2FieldValue!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:$v}){clientMutationId}}`, { p: proj.id, i: item.id, f: f.id, v: value });
  }
});

log(APPLY ? `\nApplied: ${written} writes.${issue ? ` Issue #${issue.number}.` : ""}` : `\nDry run: ${planned} writes planned. Nothing was written.`);
