// One-off, 12-10-26: file the admin screen (an epic and its first jobs), the first deploy on the
// business's Cloudflare account, and the developer's on-the-ground QA pass; close the domain
// purchase. Developer, 12-10-26: "okay well i have the domain. we need to program in some sort of
// admin screen for me to go do on the ground qa which i can do in the coming month. we'll need to
// get this onto cloudflare sooner rather than later." On the admin screen: "we'll need to future
// proof whatever shape this takes". On what to record: "any and everything ... no data harvesting".
// Safe to run again: issues are matched by title and only filled in or corrected.
//
// Usage: GH_TOKEN=$(gh auth token --user BirchDesignLab) \
//   node scripts/github/2026-12-10-file-admin-deploy.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-10-file-admin-deploy.mjs <owner/repo> <project owner> <project number>");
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
const NEW_LABELS = [["admin", "The admin screen and what it does", "5319e7"]];
const NOTE = "Filed 12-10-26 from the developer's call for an admin screen to do QA on the ground, built to grow into other admin jobs, and to get onto Cloudflare soon.";

const ISSUES = {
  adminEpic: {
    title: "Epic: Admin screen",
    labels: ["admin"],
    milestone: "regions",
    step: "Step 1: Go live", kind: "Epic", priority: 0, size: "L", who: "Claude", status: "In progress",
    upkeep: "Make or revoke a device key when a phone changes",
    body: `A screen only the developer (and later, anyone they hand a key to) can use. Its first job is QA on the ground over the coming month; it is built to take on other admin jobs later without a new sign-in.

Shape:
- **Keys, not accounts.** Each device gets its own random key. The worker stores only a hash, a name and a role. A key can be revoked. Nothing about the public is stored.
- **Roles map to capabilities** (one list in the shared code). A new admin job is a new capability and a new section on the screen.
- **Kinds of note are data** (one shared list, each kind with its fields), used by both the screen and the worker, so a new kind is one entry.
- **Git stays the source of truth.** Notes are inputs; a script turns them into a pull request.

Developer, 12-10-26: "the admin screen will start for QA but we'll likely need to build it out for all kinds of stuff. we'll need to future proof whatever shape this takes." ${NOTE}`,
  },
  adminFoundation: {
    title: "Admin foundation: device keys, roles and the admin routes on the worker",
    labels: ["admin", "step-1"],
    milestone: "regions", parent: "adminEpic",
    step: "Step 1: Go live", kind: "Build", priority: 0, size: "M", who: "Claude", status: "In progress", target: "2026-12-14",
    upkeep: "None",
    body: `- \`admin_keys\` table: hash of the key, name, role, made, revoked. The first key is made on the developer's machine by a script that prints the key once and the one database command to store its hash.
- \`/admin/...\` routes on the worker: \`Authorization: Bearer <key>\`, same allowed origin, rate limited, no logging.
- Roles to capabilities in \`lib/admin.mjs\`: \`owner\` can do everything, \`qa\` can add and read notes. An owner can make and revoke keys from the screen.
- \`#/admin\` on the page: paste the key once per device; the screen shows what that key can do. Never linked from the public page; its code is public, only the key opens it.

Done when: tests cover a good key, a wrong key, a revoked key and a missing capability, and the fake backend serves the admin routes. ${NOTE}`,
  },
  qaNotes: {
    title: "QA notes on the ground: the admin screen's first job",
    labels: ["admin", "step-1"],
    milestone: "regions", parent: "adminEpic",
    step: "Step 1: Go live", kind: "Build", priority: 0, size: "L", who: "Claude", status: "In progress", target: "2026-12-18",
    upkeep: "None",
    blockedBy: ["adminFoundation"],
    body: `Record "any and everything" seen on the ground, each note with the spot and the time taken when it is saved.

Kinds to start (one shared list; add more as one entry each): route right here, route wrong here, route reviewed (whole route), closure or barricade, tow or no-parking sign, lot (open, full, gone, price), boxed-in street (trapped or not), timing (rolled, front passed, end passed), restroom or first aid seen, general.

- Works with no signal: notes wait on the phone and send when there is signal; sending twice stores once.
- Optional photo, shrunk and re-encoded on the phone, so nothing inside the file says where or on what phone it was taken.
- Position is read only when a note is saved, never in the background.
- A list of what was sent and what is waiting.

Developer, 12-10-26: "any and everything. now that we're getting the real infrastructure for this i want to make it as useful as possible. no data harvesting". ${NOTE}`,
  },
  qaPull: {
    title: "Pull QA notes into a pull request",
    labels: ["admin", "step-1"],
    milestone: "regions", parent: "adminEpic",
    step: "Step 1: Go live", kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-21",
    upkeep: "Run it after each day of QA",
    blockedBy: ["qaNotes"],
    body: `A script reads the new notes with an owner key and:
- marks routes \`developer-reviewed\` where a "route reviewed" note says so;
- writes a report grouping the rest by parade, each with where on the route it was (miles along), a map link and the photo;
- opens one pull request with the edits it could make, and the report for the rest;
- marks the notes it used, so the next run starts where this one stopped.

The developer, or a session, turns the report's notes into data fixes. ${NOTE}`,
  },
  firstDeploy: {
    title: "First deploy on the business's Cloudflare account: page, backend, mardigrasmambo.app",
    labels: ["step-1", "go-live"],
    milestone: "regions", parent: 45,
    step: "Step 1: Go live", kind: "Chore", priority: 0, size: "S", who: "Developer", status: "Ready", target: "2026-12-17",
    upkeep: "None",
    body: `Mambo goes on the business's Cloudflare account (the Lab's site is on a different account). Nothing in the repo holds an account id or token; whoever is signed in is the account.

- [ ] Sign in: \`npx wrangler login\` in the repo, in the browser that has the business's account, and allow it. Only the developer can do this step.
- [ ] Backend: make the D1 database and the key-value namespace, apply \`worker/schema.sql\`, put the ids in the worker's config, deploy. Steps in \`worker/README.md\`.
- [ ] Make the first admin key (\`scripts/admin/new-key.mjs\`) and store its hash.
- [ ] Page: \`node scripts/deploy-site.mjs <word list>\`, then \`npx wrangler deploy\` with the map files present.
- [ ] Point mardigrasmambo.app at the page (custom domain) and an api address at the worker.
- [ ] Open the address with a signal, then in airplane mode.

The report form stays off until the inbox (#9) is settled; sightings, parking and admin work without it. A session can run every step after sign-in, with the developer's yes for each deploy. ${NOTE}`,
  },
  qaPass: {
    title: "On-the-ground QA pass with the admin screen",
    labels: ["step-1", "go-live"],
    milestone: "regions", parent: 45,
    step: "Step 1: Go live", kind: "Review", priority: 0, size: "L", who: "Developer", status: "Backlog", target: "2027-01-10",
    upkeep: "A drive-through each January once routes are published",
    blockedBy: ["qaNotes", "firstDeploy"],
    body: `The developer drives or walks the routes over the coming month with \`#/admin\` open and records what they see. Covers, where the developer can get to them: the traced routes (#14, #15), boxed-in streets (#53), lots, posted closures and signs, and the real-phone pass (#52).

After each outing, run the pull script (or ask a session to) and merge its pull request. Developer, 12-10-26: "we need to program in some sort of admin screen for me to go do on the ground qa which i can do in the coming month". ${NOTE}`,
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

// The domain is bought: close #146. Go-live (#16) waits on the first deploy.
{
  const i146 = api(`repos/${repo}/issues/146`);
  if (i146.state === "open") {
    api(`repos/${repo}/issues/146/comments`, "POST", { body: `Done: the developer has the domain (12-10-26). It sits on the business's Cloudflare account, where Mambo will be deployed (#${num.firstDeploy}).` });
    api(`repos/${repo}/issues/146`, "PATCH", { state: "closed", state_reason: "completed" });
    log("closed 146");
  }
  const have = tryApi(`repos/${repo}/issues/16/dependencies/blocked_by`);
  if (!(Array.isArray(have) && have.some((x) => x.number === num.firstDeploy))) {
    const r = tryApi(`repos/${repo}/issues/16/dependencies/blocked_by`, "POST", { issue_id: issueId(num.firstDeploy) });
    log(r?.error ? `blocked-by failed 16 ${r.error.slice(0, 120)}` : `16 blocked by ${num.firstDeploy}`);
  }
}
