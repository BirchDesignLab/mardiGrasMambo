// One-off, 12-10-26: file the move to mardigrasmambo.app and the "buy me a beer" link, each with
// its board fields, milestone, parent epic and "blocked by" links. Developer, 12-10-26: "yeah $8-15
// a year is fine for this. i want to get it stood up and running then release it to the public for
// free as an opensource project. tuck in it somewhere 'mardi gras is hectic. did we help you out?
// if so...,' 'buy me a beer' button. file any issues for that to track them please".
// Safe to run again: issues are matched by title and only filled in or corrected.
//
// Usage: GH_TOKEN=$(gh auth token --user BirchDesignLab) \
//   node scripts/github/2026-12-10-file-domain-tip.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-10-file-domain-tip.mjs <owner/repo> <project owner> <project number>");
  process.exit(1);
}
const projectNumber = Number(projectNumberText);
const run = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 }).trim();
const api = (path, method = "GET", body) =>
  JSON.parse(run(["api", path, "-X", method, ...(body ? ["--input", "-"] : [])], body ? JSON.stringify(body) : undefined) || "null");
const tryApi = (...a) => { try { return api(...a); } catch (e) { return { error: String(e.stderr ?? e.message) }; } };
const gql = (query, variables = {}) => {
  const out = JSON.parse(run(["api", "graphql", "--input", "-"], JSON.stringify({ query, variables })));
  if (out.errors) throw new Error(JSON.stringify(out.errors));
  return out.data;
};
const log = (...a) => console.log(...a);

// ---- the plan ------------------------------------------------------------------------------
const MILESTONE = { title: "Step 1: Live before the first parade" };
const NEW_LABELS = [];
const NOTE = "Filed 12-10-26 from the developer's call to buy the domain and release the page free, as open source, with a small tip link.";

const ISSUES = {
  domainBuy: {
    title: "Buy mardigrasmambo.app and add it to the Cloudflare account",
    labels: ["step-1", "go-live"],
    milestone: "regions", parent: 45,
    step: "Step 1: Go live", kind: "Chore", priority: 0, size: "XS", who: "Developer", status: "Ready", target: "2026-12-20",
    upkeep: "Renew the domain once a year (about $8 to $15)",
    body: `The one paid item the developer allowed (12-10-26: "$8-15 a year is fine for this").

- [ ] Buy \`mardigrasmambo.app\`. Registering it through Cloudflare's own registrar puts it on the account the Lab's site already uses with no nameserver step; another registrar works too, with the nameservers pointed at Cloudflare.
- [ ] Turn on auto-renew, so the address cannot lapse mid-season.
- [ ] Say so here; the switch in the code is its own issue.

\`.app\` addresses only open over HTTPS (the whole ending is on the browsers' HTTPS-only list). Cloudflare serves HTTPS by default, so nothing extra is needed. ${NOTE}`,
  },
  domainMove: {
    title: "Move the page's address to mardigrasmambo.app",
    labels: ["step-1", "go-live"],
    milestone: "regions", parent: 45,
    step: "Step 1: Go live", kind: "Build", priority: 0, size: "S", who: "Claude", status: "Backlog", target: "2026-12-22",
    upkeep: "None",
    blockedBy: ["domainBuy"],
    body: `Replace \`mardigrasmambo.birchdesignlab.com\` with \`mardigrasmambo.app\`, in one pull request.

Where the address lives today (four tracked files):
- \`data/site.json\` \`origin\`: share links, calendar files, the window sign's QR code and route cards all follow it at build time
- \`worker/wrangler.jsonc\`: the worker's allowed origin
- \`README.md\`
- \`tests/address.test.mjs\`

Also: the site's custom domain and the worker's route in the hosting setup (\`docs/deploy.md\`), and a fresh social preview if it shows the address (the developer re-uploads that picture in the repo settings). The old address can redirect to the new one, or simply never go live.

Done when: \`npm test\`, \`npm run check\` and \`node scripts/check-dist.mjs <word list>\` pass with the new origin, and nothing tracked still names the old address. ${NOTE}`,
  },
  tipPick: {
    title: "Decide: which tip service and account for \"buy me a beer\"",
    labels: ["step-1"],
    milestone: "regions", parent: 45,
    step: "Step 1: Go live", kind: "Decision", priority: 1, size: "XS", who: "Developer", status: "Ready", target: "2026-12-27",
    upkeep: "None",
    body: `The tip link needs an account to point at. The developer's pick; it must cost nothing to run.

Choices (each free to open; their own fees on tips differ and change, so check each one's current terms):
- Buy Me a Coffee
- Ko-fi
- GitHub Sponsors (also lights up a "Sponsor" button on the repo through \`.github/FUNDING.yml\`)

Under the public repo rules the account must be the Lab's, not a person's name, since the link is committed and shown on the page. Post the link here once it exists. ${NOTE}`,
  },
  tipLink: {
    title: "\"Buy me a beer\" link, tucked in out of the way",
    labels: ["step-1"],
    milestone: "regions", parent: 45,
    step: "Step 1: Go live", kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-31",
    upkeep: "None",
    blockedBy: ["tipPick"],
    body: `A small, unobtrusive tip link in the developer's words: "Mardi Gras is hectic. Did we help you out? If so, buy me a beer." (wording to settle in the pull request).

- Where: the About page, and at most one quiet spot after the useful part of a page (say the end of a parade page, below "Check the source on the day"). Never inside dates, closures, parking or anything someone needs in a hurry; never a pop-up.
- A plain link in \`data/site.json\` (\`tip\`: label and address), shown only when it is set, like the report form. No third-party script, widget or tracking, so the security headers and the offline core budget stay as they are. With no signal the link is simply there for later.
- If the pick is GitHub Sponsors, add \`.github/FUNDING.yml\` too; otherwise a line in the README.
- The About page keeps saying the page is not run by any krewe, city or carnival association, and that it is free and open source.

Done when: the link shows on the built page with \`tip\` set and is absent without it, a test covers both, and the copy check passes. ${NOTE}`,
  },
};

// ---- do it ---------------------------------------------------------------------------------
const issuesAll = () => api(`repos/${repo}/issues?state=all&per_page=100`).concat(api(`repos/${repo}/issues?state=all&per_page=100&page=2`));
const byTitle = new Map(issuesAll().filter((i) => !i.pull_request).map((i) => [i.title, i.number]));

const haveLabels = new Set(api(`repos/${repo}/labels?per_page=100`).map((l) => l.name));
for (const [n, d, c] of NEW_LABELS) if (!haveLabels.has(n)) { api(`repos/${repo}/labels`, "POST", { name: n, description: d, color: c }); log("label", n); }

let ms = api(`repos/${repo}/milestones?state=all&per_page=100`).find((m) => m.title === MILESTONE.title);
if (!ms) throw new Error(`no milestone ${MILESTONE.title}`);
log("milestone", ms.number);

const num = {};
for (const [key, t] of Object.entries(ISSUES)) {
  const existing = t.number ?? byTitle.get(t.title);
  const milestone = t.milestone === "regions" ? ms.number : t.milestone;
  if (existing) {
    api(`repos/${repo}/issues/${existing}`, "PATCH", { title: t.title, body: t.body, labels: t.labels, milestone });
    num[key] = existing;
    log("updated", existing, t.title);
  } else {
    const created = api(`repos/${repo}/issues`, "POST", { title: t.title, body: t.body, labels: t.labels, milestone });
    num[key] = created.number;
    log("created", created.number, t.title);
  }
}
const resolve = (k) => (typeof k === "number" ? k : num[k]);

// Sub-issues and blocked-by
const idOf = new Map();
const issueId = (n) => { if (!idOf.has(n)) idOf.set(n, api(`repos/${repo}/issues/${n}`).id); return idOf.get(n); };
for (const [key, t] of Object.entries(ISSUES)) {
  if (t.parent) {
    const p = resolve(t.parent);
    const kids = api(`repos/${repo}/issues/${p}/sub_issues?per_page=100`).map((x) => x.number);
    if (!kids.includes(num[key])) {
      const r = tryApi(`repos/${repo}/issues/${p}/sub_issues`, "POST", { sub_issue_id: issueId(num[key]), replace_parent: true });
      log(r?.error ? `sub-issue failed ${p} ${num[key]} ${r.error.slice(0, 120)}` : `sub-issue ${p} <- ${num[key]}`);
    }
  }
  for (const b of t.blockedBy ?? []) {
    const have = tryApi(`repos/${repo}/issues/${num[key]}/dependencies/blocked_by`);
    if (Array.isArray(have) && have.some((x) => x.number === resolve(b))) continue;
    const r = tryApi(`repos/${repo}/issues/${num[key]}/dependencies/blocked_by`, "POST", { issue_id: issueId(resolve(b)) });
    log(r?.error ? `blocked-by failed ${num[key]} ${resolve(b)} ${r.error.slice(0, 120)}` : `${num[key]} blocked by ${resolve(b)}`);
  }
}

// Project items and fields
const projQ = `query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id fields(first:50){nodes{... on ProjectV2FieldCommon{id name dataType} ... on ProjectV2SingleSelectField{options{id name}}}}}}}`;
const proj = gql(projQ, { o: projectOwner, n: projectNumber }).user.projectV2;
const field = (n) => proj.fields.nodes.find((f) => f.name === n);
const PRIORITY = ["P0: blocks go-live", "P1: before the season", "P2: this season if time", "P3: later"];
const setSelect = (item, fname, value) => {
  const f = field(fname);
  const o = f.options.find((x) => x.name === value);
  if (!o) throw new Error(`no option ${value} on ${fname}`);
  gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$v}}){clientMutationId}}`, { p: proj.id, i: item, f: f.id, v: o.id });
};
const setDate = (item, value) => gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:Date!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{date:$v}}){clientMutationId}}`, { p: proj.id, i: item, f: field("Target").id, v: value });
const setText = (item, value) => gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{text:$v}}){clientMutationId}}`, { p: proj.id, i: item, f: field("Yearly upkeep").id, v: value });

for (const [key, t] of Object.entries(ISSUES)) {
  const nodeId = api(`repos/${repo}/issues/${num[key]}`).node_id;
  const item = gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`, { p: proj.id, c: nodeId }).addProjectV2ItemById.item.id;
  setSelect(item, "Step", t.step);
  setSelect(item, "Kind", t.kind);
  setSelect(item, "Priority", PRIORITY[t.priority]);
  setSelect(item, "Size", t.size);
  setSelect(item, "Who", t.who);
  setSelect(item, "Status", t.status);
  if (t.target) setDate(item, t.target);
  if (t.upkeep) setText(item, t.upkeep);
  log("fields", num[key]);
}
log(Object.entries(num).map(([k, n]) => `${k}=#${n}`).join(" "));

// Go-live (#16) waits for the new address.
{
  const have = tryApi(`repos/${repo}/issues/16/dependencies/blocked_by`);
  if (!(Array.isArray(have) && have.some((x) => x.number === num.domainMove))) {
    const r = tryApi(`repos/${repo}/issues/16/dependencies/blocked_by`, "POST", { issue_id: issueId(num.domainMove) });
    log(r?.error ? `blocked-by failed 16 ${r.error.slice(0, 120)}` : `16 blocked by ${num.domainMove}`);
  }
}
