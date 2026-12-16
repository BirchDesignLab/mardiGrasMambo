// One-off, 12-16-26: file what is left after the Louisiana regions landed (PRs 279 and 284), each
// with its board fields, milestone and parent epic, and close the three idea issues that are
// settled (278 landed; 275 and 281 were declined for this repository on PRs 274 and 283).
// Safe to run again: issues are matched by title and only filled in or corrected.
//
// Usage: node scripts/github/2026-12-16-file-louisiana.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-16-file-louisiana.mjs <owner/repo> <project owner> <project number>");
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
const NOTE = "Filed 12-16-26 after the Louisiana regions merged (#279, #284).";
const REGIONS = "`la-acadiana`, `la-bayou`, `la-capital`, `la-southwest`, `la-north`";

const ISSUES = {
  epic: {
    title: "Epic: Louisiana beyond New Orleans",
    labels: ["epic", "regions", "season-data"],
    milestone: "Early season",
    step: "Season data", kind: "Epic", priority: 1, size: "L", who: "Claude", status: "In progress", target: "2027-01-22",
    upkeep: "A date pass each season for about 126 parades until parsers cover the listing pages",
    body: `Five Louisiana regions joined the page on 12-16-26 (${REGIONS}), plus four parades in \`la-nola\`: 126 parades, read by hand from organizer, city, tourism and news pages, each with its source and checked date. Four routes are traced (Lake Charles krewes, Ryan Street, second line; Alexandria downtown), all unreviewed.

The bar for a region is next to no hand work each year. This epic holds what it takes to get Louisiana there, and to give its routes maps.

- Parsers for the listing pages: Visit Baton Rouge and Cajun Coast are in PR #287 (draft); the rest are a sub-issue here.
- The 2027 date pass for these regions.
- Map files for the traced routes.
- A route review by eye.
- Source watch gaps the first trial run showed.

${NOTE}`,
  },
  maps: {
    title: "Map files for the Louisiana routes (Southwest and North Louisiana)",
    labels: ["routes", "regions"],
    milestone: "Early season", parent: "epic",
    step: "Season data", kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2027-01-15",
    upkeep: "None beyond the yearly recut every region already gets",
    body: `The four Louisiana routes in #284 show in words only: \`la-southwest\` and \`la-north\` have no map source, so the build cuts no route group maps for them. \`data/map-files.json\` was left alone on purpose.

- [ ] The developer says yes to the download: cutting a region's map source reads the published map build over the network.
- [ ] Cut each source with \`node scripts/build-map-extract.mjs <build> --region la-southwest\`, then the same for \`la-north\`, from the same map build the other regions use. The boxes come from the traced routes.
- [ ] Publish a new map release from our own pipeline (not from files in a fork), with every region's file, and point \`data/map-files.json\` at it with each file's size and hash.
- [ ] Build: each Louisiana route group gets its map, and the Phone budget and Offline drill checks pass.

Regions with no traced route (\`la-acadiana\`, \`la-bayou\`, \`la-capital\`) need nothing until a route is traced there. ${NOTE}`,
  },
  review: {
    title: "Review the four Louisiana routes in the preview",
    labels: ["routes", "review"],
    milestone: "Early season", parent: "epic",
    step: "Season data", kind: "Review", priority: 2, size: "S", who: "Developer", status: "Backlog", target: "2027-02-01",
    upkeep: "Check each against the season's route announcement (four routes)",
    body: `Traced in #284 and marked \`unreviewed\` in \`data/route-defs.json\`:

- [ ] \`lake-charles-krewes\`: the City's 2026 traffic plan; two corners are joined across short gaps in the open data (Bord du Lac Drive to Lakeshore Drive, Lakeshore Drive to Pine Street)
- [ ] \`lake-charles-ryan\`: Pine and Ryan Streets, south on Ryan Street to Sale Road
- [ ] \`lake-charles-second-line\`
- [ ] \`alexandria-downtown\`

Look at each line in the preview (\`node scripts/preview-routes.mjs\`, then \`node scripts/serve-preview.mjs\`) against the sources it cites, then set \`review\` to \`reviewed\` or note what is wrong. Lake Charles and Alexandria roll Feb 5 to 7, 2027. ${NOTE}`,
  },
  parsers: {
    title: "Parsers for the rest of the Louisiana listing pages",
    labels: ["automation", "season-data", "regions"],
    milestone: "Early season", parent: "epic",
    step: "Season data", kind: "Build", priority: 2, size: "M", who: "Someone else", status: "Backlog", target: "2027-01-22",
    upkeep: "Fix a parser when its page changes layout",
    body: `New Orleans and Mobile need next to no hand work because \`scripts/parse-sources.mjs\` reads their listing pages and the agreement rules move dates from Expected to Reported or Confirmed. Louisiana outside New Orleans was read by hand.

PR #287 (draft) covers Visit Baton Rouge and Cajun Coast. Still by hand, each a page that lists many parades at once:
- [ ] Visit Lake Charles (Southwest Louisiana, 20 parades)
- [ ] Monroe-West Monroe (North Louisiana)
- [ ] Visit Shreveport-Bossier (North Louisiana)
- [ ] Explore Houma (Bayou and River Parishes, 30 parades, none Confirmed yet)

Each parser comes with a saved copy of the page as a test fixture and a test, like the existing ones. Done when a rerun of the parse and agree steps updates these regions with no hand edits, and the weekly season bot picks them up. ${NOTE}`,
  },
  dates: {
    title: "Louisiana 2027 date pass: 44 Expected, 55 Reported",
    labels: ["season-data", "regions", "data"],
    milestone: "Ready for the first parade", parent: "epic",
    step: "Season data", kind: "Data", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-30",
    upkeep: "Every season, until parsers cover the pages",
    body: `Alongside the late-December pass (#18), for ${REGIONS}. At merge: 23 Confirmed (all 23 spot-checked against their pages on 12-16-26), 55 Reported from tourism or news pages, 44 Expected from their usual slot.

- [ ] Recheck each Expected parade for a 2027 organizer or city page; move it to Reported or Confirmed only on a page read that day.
- [ ] Recheck Reported parades for an organizer page that confirms them.
- [ ] Times only where a dated page gives one (Southdowns' time was set to null for that reason).
- [ ] Run the source watch over these sources and read its flags as leads.

The first Louisiana parades in the data roll Sat Jan 16, 2027 (Krewe of Sobek in Shreveport, and Lebeau). ${NOTE}`,
  },
  watch: {
    title: "Source watch: paged listings and \"06 Feb\" style dates",
    labels: ["source-watch", "season-data"],
    milestone: "Early season", parent: 46,
    step: "Season data", kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-01-22",
    upkeep: "None",
    body: `A trial run of the source watch over the Louisiana sources (noted on #278) read 123 pages and flagged 48 parades, mostly noise. Two gaps:

- [ ] Day-first short dates such as "06 Feb" are not read as dates.
- [ ] A listing page that loads more entries behind a "Load More" button is read only as far as its first page (the parish listing).

Done when both read correctly in tests with saved page fixtures, and a rerun over the Louisiana sources flags fewer parades with no date near their name. ${NOTE}`,
  },
};

const CLOSE = [
  [278, "Landed in #279 (122 parades in five regions, plus 4 in the New Orleans area) and #284 (four routes). What is left is filed under the Louisiana epic."],
  [275, "Declined for this repository on #274: the QGIS tooling stays in the contributor's fork, linked from `docs/how-it-works.md` (#286)."],
  [281, "Declined for this repository on #283: places from open map data are leads, not cited sources, so they do not fit the page. Kept in the contributor's fork."],
];

// ---- do it ---------------------------------------------------------------------------------
const issuesAll = () => [1, 2, 3].flatMap((p) => api(`repos/${repo}/issues?state=all&per_page=100&page=${p}`));
const byTitle = new Map(issuesAll().filter((i) => !i.pull_request).map((i) => [i.title, i.number]));
const milestones = api(`repos/${repo}/milestones?state=all&per_page=100`);
const msNumber = (title) => {
  const m = milestones.find((x) => x.title === title);
  if (!m) throw new Error(`no milestone ${title}`);
  return m.number;
};

const num = {};
for (const [key, t] of Object.entries(ISSUES)) {
  const existing = byTitle.get(t.title);
  const payload = { title: t.title, body: t.body, labels: t.labels, milestone: msNumber(t.milestone) };
  if (existing) {
    api(`repos/${repo}/issues/${existing}`, "PATCH", payload);
    num[key] = existing;
    log("updated", existing, t.title);
  } else {
    num[key] = api(`repos/${repo}/issues`, "POST", payload).number;
    log("created", num[key], t.title);
  }
}
const resolve = (k) => (typeof k === "number" ? k : num[k]);

const idOf = new Map();
const issueId = (n) => { if (!idOf.has(n)) idOf.set(n, api(`repos/${repo}/issues/${n}`).id); return idOf.get(n); };
for (const [key, t] of Object.entries(ISSUES)) {
  if (!t.parent) continue;
  const p = resolve(t.parent);
  const kids = api(`repos/${repo}/issues/${p}/sub_issues?per_page=100`).map((x) => x.number);
  if (kids.includes(num[key])) continue;
  const r = tryApi(`repos/${repo}/issues/${p}/sub_issues`, "POST", { sub_issue_id: issueId(num[key]), replace_parent: true });
  log(r?.error ? `sub-issue failed ${p} ${num[key]} ${r.error.slice(0, 120)}` : `sub-issue ${p} <- ${num[key]}`);
}

const projQ = `query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id fields(first:50){nodes{... on ProjectV2FieldCommon{id name dataType} ... on ProjectV2SingleSelectField{options{id name}}}}}}}`;
const proj = gql(projQ, { o: projectOwner, n: projectNumber }).user.projectV2;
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
for (const [key, t] of Object.entries(ISSUES)) {
  const nodeId = api(`repos/${repo}/issues/${num[key]}`).node_id;
  const item = gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`, { p: proj.id, c: nodeId }).addProjectV2ItemById.item.id;
  setSelect(item, "Step", t.step);
  setSelect(item, "Kind", t.kind);
  setSelect(item, "Priority", PRIORITY[t.priority]);
  setSelect(item, "Size", t.size);
  setSelect(item, "Who", t.who);
  setSelect(item, "Status", t.status);
  setValue(item, "Target", { date: t.target });
  setValue(item, "Yearly upkeep", { text: t.upkeep });
  log("fields", num[key]);
}

for (const [n, why] of CLOSE) {
  const i = api(`repos/${repo}/issues/${n}`);
  if (i.state === "closed") { log("already closed", n); continue; }
  api(`repos/${repo}/issues/${n}/comments`, "POST", { body: why });
  api(`repos/${repo}/issues/${n}`, "PATCH", { state: "closed", state_reason: n === 278 ? "completed" : "not_planned" });
  log("closed", n);
}
log(Object.entries(num).map(([k, n]) => `${k}=#${n}`).join(" "));
