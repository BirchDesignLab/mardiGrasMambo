// One-off, 12-17-26: file what the 12-16 data night left: the routes still missing, the review of the
// 29 routes added that night, a docs and README refresh, and regions grouped by state. Leftover dates
// go on the Louisiana date pass issue as a comment. Safe to run again: issues are matched by title and
// only filled in or corrected; a comment is posted once (matched by its first line).
//
// Usage: node scripts/github/2026-12-17-file-routes-and-regions.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-17-file-routes-and-regions.mjs <owner/repo> <project owner> <project number>");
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
const NOTE = "Filed 12-17-26 after PRs #315 to #319.";

const ISSUES = {
  routes: {
    title: "Routes for the 163 parades still without one",
    labels: ["routes", "season-data"],
    milestone: "Ready for the first parade", parent: 46,
    step: "Season data", kind: "Data", priority: 1, size: "M", who: "Claude", status: "In progress", target: "2026-12-31",
    upkeep: "Routes carry forward; recheck each season's announcements",
    body: `On 12-16-26, 170 of 304 parades had no route. A Codex read found leads for 117 of them, and a second Codex pass reopened every page. From those leads, #317 and #319 drew 29 routes; #319 placed landmarks at their nearest cross street, with a label, on the developer's ruling. #318 then added 22 parades, all without routes. That leaves 163 of 326.

- [ ] 31 leads are map-only or partial: read each published map and write the streets it shows.
- [ ] 38 leads were skipped by the landmark lane: water routes, landmarks not named in the street data, two possible turns, or no endpoints. Recheck for a newer page.
- [ ] 53 parades had no lead: read again near the season, when krewes post routes.
- [ ] The 22 parades added in #318: a first route read.
- [ ] Acadiana has no drawn route yet, so it has no map; its first route brings a map cut.

Each new route lands \`unreviewed\` (the review is its own issue). Maps are cut again as routes land outside them. ${NOTE}`,
  },
  review: {
    title: "Review the 29 routes drawn on 12-16",
    labels: ["routes", "review"],
    milestone: "Ready for the first parade", parent: 46,
    step: "Season data", kind: "Review", priority: 1, size: "M", who: "Developer", status: "Backlog", target: "2027-01-15",
    upkeep: "Check each against the season's route announcement",
    body: `All \`unreviewed\` in \`data/route-defs.json\`, drawn from written routes (\`text\`), none from a map:

- **#317 (10):** Chewbacchus, Bosom Buddies, Mystic Krewe of Music (Westbank), Kuties, Sparta (Saraland), Mystic Mutts, Fort Morgan, Harambee (Shreveport); Covington and Saint Jude joined existing groups.
- **#319 (19):** landmarks placed at the nearest cross street, each with a label on the page. Thibodaux (Shaka, Cleophas, Chronos), Lake Charles (Omega, Zydeco, Oak Park), Orange Beach (two), Dauphin Island (two), Mandeville, Mosaique, Driftwood, Grand Isle, Mid City Gras, Ascension Mambo, Denham Springs, Pineville; Nandi joined the Westbank line.

Look at these first:
- [ ] Nandi's page says "Bergeron Road"; the parish and the street data say Berger Road.
- [ ] Grand Isle and Gonzales fill a gap between named streets with the only connecting street.
- [ ] The Thibodaux line crosses a short break in Audubon Avenue at a roundabout.

Preview: \`node scripts/preview-routes.mjs\`, then \`node scripts/serve-preview.mjs\`. Set \`review\` to \`reviewed\` or note what is wrong. ${NOTE}`,
  },
  docs: {
    title: "Docs and README refresh",
    labels: ["documentation", "chore"],
    milestone: "Ready for the first parade", parent: 50,
    step: "Ongoing", kind: "Chore", priority: 1, size: "M", who: "Claude", status: "Ready", target: "2026-12-20",
    upkeep: "A read-through each season",
    body: `The developer's lead item for the next session. Since the docs were last read through, the page gained:
- five Louisiana regions;
- the flagged features (My block, Broadside, Weather, Near here, What changed, Embed, Display);
- feature packs and the esbuild minify, with a 160 KB core budget;
- the weather cron;
- the lane engine for Codex;
- 326 parades and 77 drawn route lines.

- [ ] \`README.md\`: what the page is, the regions, the numbers (\`node scripts/facts.mjs --write\`), how to run it.
- [ ] \`docs/*.md\`, \`CONTRIBUTING.md\`, \`SECURITY.md\`, \`worker/README.md\`, \`site/map/README.md\`, \`scripts/README.md\`, \`scripts/ci/tours/README.md\`: current, short, no stale steps.
- [ ] Public copy rules: no individual named, no email-shaped values, no em dashes, feet and miles.

Do this before the regions change shape (the next issue), or alongside it, so the docs describe the new shape once. ${NOTE}`,
  },
  states: {
    title: "Regions by state: states at the top, divisions within",
    labels: ["regions"],
    milestone: "Ready for the first parade", parent: 46,
    step: "Season data", kind: "Build", priority: 1, size: "L", who: "Claude", status: "Backlog", target: "2026-12-31",
    upkeep: "None beyond adding a division when the developer adds a place",
    body: `The developer's direction (12-16-26): group the regions by state, with divisions within each state, instead of eight flat regions. Today: Mississippi Gulf Coast (3 counties), New Orleans area, Mobile and Baldwin, and five Louisiana regions.

- [ ] A plan first. Decide:
  - how state and division appear in \`data/regions/\` and in addresses (\`/coast/\` and the other region addresses must keep working);
  - how the region picker, the offline packs, the feed and the worker rules follow;
  - what moves where.
- [ ] Regions stay data, never code.
- [ ] Offline: a phone still saves the core plus the chosen division, and the 160 KB core budget holds.
- [ ] Phone checks after the change: \`REPORT=flags node scripts/ci/phone.mjs\` on an all-flags build, the offline drill, and the real-phone pass (#52).

Candidates outside today's regions, found and not yet checked (the developer decides on more places):
- Inland Alabama: 13, including Huntsville, Auburn, Gadsden, Decatur, Cullman, Wetumpka, Millbrook, Prattville, Hoover and Headland.
- Inland Mississippi: 7, including Picayune (#21), Hattiesburg, Laurel, Meridian and Olive Branch.
- Louisiana parishes with no region: 11, including Napoleonville, Gramercy, Cameron, Leesville, Farmerville, Many, Logansport, Coushatta, Bastrop and Winnfield.

The list with sources is in the 12-16 handoff notes. ${NOTE}`,
  },
};

const COMMENTS = [
  [292, `Leftovers from the 12-16 missing-parade search (#318), for this pass:
- Krewe of King Cake Children's Parade, Thibodaux, 2027-01-17 at 10:30: its only source is a ticket page whose address the public record check refuses. Find the organizer's or the town's page.
- Woodworth Mardi Gras parade (Rapides): latest date found is 2025.
- Greensburg Mardi Gras in the Country (St. Helena): could not be verified.
- Clinton Mardi Gras in the Country (East Feliciana): reported canceled for 2027.
- Tickfaw River boat parade (Livingston) and a Lake Charles parade: left out because their only source names an individual. Find another source.
- 7 of the 22 parades added carry only a 2026 date.`],
];

// ---- do it ---------------------------------------------------------------------------------
const issuesAll = () => [1, 2, 3, 4].flatMap((p) => api(`repos/${repo}/issues?state=all&per_page=100&page=${p}`));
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

const idOf = new Map();
const issueId = (n) => { if (!idOf.has(n)) idOf.set(n, api(`repos/${repo}/issues/${n}`).id); return idOf.get(n); };
for (const [key, t] of Object.entries(ISSUES)) {
  const p = t.parent;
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

for (const [n, body] of COMMENTS) {
  const first = body.split("\n")[0];
  const have = api(`repos/${repo}/issues/${n}/comments?per_page=100`).some((c) => c.body.startsWith(first));
  if (have) { log("comment already on", n); continue; }
  api(`repos/${repo}/issues/${n}/comments`, "POST", { body });
  log("commented", n);
}
log(Object.entries(num).map(([k, n]) => `${k}=#${n}`).join(" "));
