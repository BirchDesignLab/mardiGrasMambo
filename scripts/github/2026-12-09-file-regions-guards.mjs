// One-off, 12-09-26: file the New Orleans and Mobile expansion, the data automation it needs,
// the robustness guards and the new ideas, each with its board fields, milestone, parent epic and
// "blocked by" links. Developer, 12-09-26: "file allllllll this to the project please. and fill
// them in properly".
// Safe to run again: issues are matched by title and only filled in or corrected.
//
// Usage: GH_TOKEN=$(gh auth token --user BirchDesignLab) \
//   node scripts/github/2026-12-09-file-regions-guards.mjs BirchDesignLab/mardiGrasMambo BirchDesignLab 6
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/2026-12-09-file-regions-guards.mjs <owner/repo> <project owner> <project number>");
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
const MILESTONE = {
  title: "New Orleans and Mobile",
  due: "2027-01-22",
  description: "The second and third regions, this season, built so the yearly data needs next to no hand work. Mobile's first 2027 parade is Fri 01-22-27.",
};
const NEW_LABELS = [
  ["regions", "New Orleans, Mobile and other regions", "0e8a16"],
  ["automation", "Cuts the yearly hand work", "5319e7"],
];

const NOTE = "Filed 12-09-26 from the developer's call to build New Orleans and Mobile this season with little to no hand work.";

// key: { title, body, labels, milestone ("regions" | number), parent (key or issue number),
//        step, kind, priority (0-3), size, who, status, target, upkeep, blockedBy }
const ISSUES = {
  regions: {
    number: 39,
    title: "Epic: New Orleans and Mobile",
    labels: ["epic", "regions"],
    milestone: "regions",
    step: "Step 3: WOW", kind: "Epic", priority: 1, size: "XL", who: "Claude", status: "Ready", target: "2027-01-22",
    upkeep: "Kept small by the automation epic: parsed sources, a weekly bot pull request, automated route checks",
    body: `The page covers the New Orleans area and the Mobile area this season, next to the Mississippi Coast, with next to no hand work each year.

**Scope (developer, 12-09-26)**
- New Orleans: Orleans and Jefferson parishes first; St. Tammany and St. Bernard after ("i'd like whole metro but will settle for orleans and jefferson").
- Mobile: Mobile city, Baldwin County and the Mobile County towns.
- Mississippi go-live is unchanged and comes first.

**Size, from a first look (12-09-26)**
| Area | 2026 parades | Routes |
|---|---:|---|
| Orleans | about 44 | Uptown Routes A to G, Mid-City (Endymion), Central City, Westbank, walking krewes in the Quarter and Marigny |
| Jefferson | about 13 | one Metairie route (Veterans), one Westbank route, Kenner |
| St. Tammany, St. Bernard | about 20 | one per town |
| Mobile | about 45 | Routes A to H and Texas St; A carries most |
| Baldwin and Mobile County towns | about 15 | one per town |

**Sources worth parsing**: the New Orleans City Council's Carnival motion (late January), mardigrasneworleans.com/parades (2027 listed by traditional day), Jefferson Parish's Carnival Season dashboard, RTA's yearly Mardi Gras pages, Visit Mobile's 2027 schedule PDF (out now, text layer), the City of Mobile's Mardi Gras pages.

The data already carries a region on every parade, so this adds regions, not a rebuild. ${NOTE}`,
  },
  automation: {
    title: "Epic: Season data with next to no hand work",
    labels: ["epic", "automation"],
    milestone: "regions",
    step: "Season data", kind: "Epic", priority: 1, size: "L", who: "Claude", status: "Ready", target: "2027-01-08",
    upkeep: "Merging one bot pull request a week in season",
    body: `Developer, 12-09-26: "little to no hand work will be done here so we need to figure out how to automate it."

Today each season's dates, notices and routes are read and typed by hand. For three regions and about 170 parades that does not scale. The aim: sources are parsed by scripts, rules decide what a parsed fact is worth, a bot opens one pull request a week with the changes, and checks stand in for hand review. The honesty rules do not move: every date keeps its source and checked date, and anything not checked by a person stays labeled so on the page.

Works for the Mississippi Coast too (the WLOX and WXXV lists, organiser pages). ${NOTE}`,
  },
  arch: {
    title: "Regions in the code: picker, per-region data and offline core, per-region addresses",
    labels: ["regions", "step-3"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Build", priority: 1, size: "L", who: "Claude", status: "Ready", target: "2026-12-20",
    upkeep: "None",
    body: `Make the page serve more than one region without a phone saving all of them.

- A region picker on first visit, remembered; a way to switch. Each region has its own address (for example \`/nola\`, \`/mobile\`, \`/coast\`), so links and the window sign land in the right place.
- Per-region data files and offline core: a phone saves only the region it picked. The core budget (150 KB) applies per region.
- Drive times, closures, places, krewe cards and notices split by region; the double-header check stays within a region unless a pair crosses (Coast to Mobile is under an hour).
- The tracing and extract scripts take a region instead of the hard-coded Mississippi box and file names (\`build-street-extract\`, \`trace-routes\`, \`trace-closures\`, \`find-streets\`, \`build-boxed-in\`, \`build-lots\`, \`build-sit-down\`, \`build-drive-times\`).
- Region names, time zone (all Central), Fat Tuesday shared.

Done when: the Coast works as today at its own address, a second test region builds and works offline on its own, and CI's phone and live checks run per region. ${NOTE}`,
  },
  extracts: {
    title: "Street files and map bands for Louisiana and Alabama",
    labels: ["regions", "routes", "data"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Data", priority: 1, size: "M", who: "Claude", status: "Ready", target: "2026-12-14",
    upkeep: "Once a year with the Mississippi files: download, cut, rerun",
    body: `Developer's yes (12-09-26) to download the Louisiana and Alabama street files from Geofabrik and cut the free Protomaps map around the new routes, the same way as the Mississippi files. Nothing downloaded is committed.

- Street extracts for the New Orleans metro (Orleans, Jefferson, St. Tammany, St. Bernard) and the Mobile area (Mobile and Baldwin counties).
- A map band per region, sized like the Coast's (about 7 MB), saved after the core.
- \`site/map/README.md\` and \`scripts/build-street-extract.mjs\` say how to repeat it.

Done when: both extracts exist under \`.cache\`, \`find-streets\` works for a New Orleans and a Mobile street, and each region's band file builds. ${NOTE}`,
  },
  nola: {
    title: "New Orleans: Orleans and Jefferson parades and routes",
    labels: ["regions", "data", "routes"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Data", priority: 1, size: "L", who: "Claude", status: "Backlog", target: "2027-01-05",
    upkeep: "Merge the bot's date pull requests; read route warnings when the council motion lands",
    blockedBy: ["arch", "extracts", "parsers"],
    body: `About 57 parades, entered from parsed sources (no hand typing), each with its region, slot and sources.

- Dates: mardigrasneworleans.com/parades and neworleans.com have 2027 by traditional day now (reported); the City Council's motion in late January confirms schedule, start times and route assignments.
- Routes: the shared routes first (Uptown Routes A to G, Endymion's Mid-City route, Central City, Westbank, Metairie's Veterans route, Kenner). Most Orleans parades share the Uptown route, so a handful of traced lines covers most of the list. The walking krewes in the Quarter and Marigny (Vieux, Barkus, 'tit Rex, Chewbacchus, Joan of Arc and others) each get a short route where one is published, else route in words or none.
- \`follows\` for the parades that roll right behind another (Hermes, d'Etat, Morpheus; Zulu, Rex, Elks, Crescent City and so on).
- First parade: Joan of Arc, Wed 01-06-27. Fat Tuesday 02-09-27.

Done when: Orleans and Jefferson parades show with sources, shared routes are traced and pass the automated route checks, and the page labels every route unreviewed. ${NOTE}`,
  },
  northshore: {
    title: "New Orleans metro: St. Tammany and St. Bernard parades",
    labels: ["regions", "data", "routes"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Data", priority: 2, size: "M", who: "Claude", status: "Backlog", target: "2027-01-25",
    upkeep: "Highest of the new areas: one source per town, no single official list",
    blockedBy: ["nola"],
    body: `The developer's preferred scope is the whole metro. About 20 parades: Slidell, Covington, Mandeville, Madisonville, Abita Springs, Pearl River, Bush, Folsom (St. Tammany) and Nemesis in Chalmette (St. Bernard).

No single official list was found (12-09-26); each town posts its own. Parsers or the source watcher should carry each town's page so the yearly pass stays a review, not a hunt. One route per town, in words where no map is published.

Done when: these parades show with sources and a route in words or a traced line, and their sources are in the watcher. ${NOTE}`,
  },
  mobile: {
    title: "Mobile and Baldwin: parades and routes",
    labels: ["regions", "data", "routes"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Data", priority: 1, size: "L", who: "Claude", status: "Backlog", target: "2027-01-15",
    upkeep: "Re-parse Visit Mobile's PDF each year; one source per Baldwin town",
    blockedBy: ["arch", "extracts", "parsers"],
    body: `About 45 Mobile parades and about 15 in Baldwin County and the Mobile County towns.

- Mobile dates: Visit Mobile's 2027 schedule PDF is out (12-09-26) with a text layer: dates, times and a route letter per parade. Tourism source, so "reported" until the City of Mobile's StoryMap or schedule confirms. First 2027 parade: Conde Cavaliers, Fri 01-22-27.
- Mobile routes: A (most downtown parades), B (MAMGA, Fat Tuesday), C (Order of Myths), D (the Lundi Gras parades on the north side), E (King Elexis motorcade), F (Infant Mystics and Order of Doves), G (Maids of Mirth), H (Mystics of Time), and Texas St. Eight or nine lines cover the city.
- Towns: Fairhope, Daphne, Orange Beach, Gulf Shores, Foley, Elberta, Fort Morgan, Dauphin Island, Prichard, Saraland and others; Mobile County's Mardi Gras page lists several.

Done when: Mobile and the towns show with sources, Mobile's routes are traced and pass the automated route checks, and every route is labeled unreviewed. ${NOTE}`,
  },
  notices: {
    title: "New regions: posted parking, tow, rules, transit and help notices",
    labels: ["regions", "data"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Data", priority: 2, size: "M", who: "Claude", status: "Backlog", target: "2027-01-25",
    upkeep: "Re-read each city's pages when they update in January",
    blockedBy: ["nola", "mobile"],
    body: `Only what an official page posts, each with its source and checked date, as on the Coast.

- New Orleans: ladders six feet back, no tents, generators, open flames, confetti or pets (City Council page); no parking on Uptown routes two hours before and after; Bourbon Street closed to cars the last weekend. RTA's yearly Mardi Gras pages and PDF (detours start 4 hours before Uptown parades for streetcars, 2 hours for buses).
- Jefferson: the Carnival dashboard and JP Transit's service changes.
- Mobile: gold and purple signs (no parking 2 hours before to 2 hours after), Bayou and Scott Streets closed to parking for the season, the impound lot under I-10, glass and Silly String banned, no pets downtown, lost children taken to Central Precinct at 55 N. Water St, the portable toilet map.
- First aid and lost-child stations only where posted; New Orleans posted none that was found.

Done when: each new city with a posted rule shows it with its source, and the season pass lists what to recheck. ${NOTE}`,
  },
  copy: {
    title: "Page copy, About, README and window sign for three regions",
    labels: ["regions", "step-3"],
    milestone: "regions", parent: "regions",
    step: "Step 3: WOW", kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-27",
    upkeep: "None",
    blockedBy: ["arch"],
    body: `"Every parade on the Coast" and the Coast's tagline, About line, first-timer card, calendar files, social preview, README and window sign assume one region. Make each say its region, and the README's "Where it stands" cover all three.

Done when: no screen or file says "the Coast" for a New Orleans or Mobile parade, and the copy check passes. ${NOTE}`,
  },
  parsers: {
    title: "Source parsers: schedules into candidate entries",
    labels: ["automation", "data"],
    milestone: "regions", parent: "automation",
    step: "Season data", kind: "Build", priority: 1, size: "L", who: "Claude", status: "Ready", target: "2026-12-23",
    upkeep: "Fix a parser when a site changes its layout (the watcher says when)",
    body: `One small parser per source, each turning a page or PDF into candidate entries: parade name, date, time, place, route letter, and the source with the date read. No network in tests: each parser is tested on a saved copy kept outside the repo or a minimal fixture written for the test.

First sources:
- Visit Mobile's schedule PDF (text layer).
- mardigrasneworleans.com/parades and neworleans.com (New Orleans by traditional day).
- The New Orleans City Council's Carnival motion (schedule, times, route letters, block-by-block route text).
- Jefferson Parish's Carnival dashboard.
- The WLOX and WXXV season lists for the Coast.

Name matching: a parser's names are matched to parade ids by a small alias table, and an unmatched name is reported as a possible new parade, never added silently. ${NOTE}`,
  },
  rules: {
    title: "Agreement rules: what a parsed fact is worth",
    labels: ["automation", "data"],
    milestone: "regions", parent: "automation",
    step: "Season data", kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-23",
    upkeep: "None",
    blockedBy: ["parsers"],
    body: `Turn candidates into data the way a person would, by rule, so no one has to.

- An organiser, city or transit source makes a date Confirmed; tourism or news makes it Reported; nothing parsed makes Expected.
- Two sources that disagree: record both and keep the stronger, with a note; never pick silently (the data rules).
- A time is taken only from the source that gave the date, or from a stronger one.
- A candidate never removes a parade; a parade missing from a list is reported, not dropped.

Unit-tested against the honesty rules. ${NOTE}`,
  },
  botpr: {
    title: "Weekly bot pull request with the season's data changes",
    labels: ["automation", "data"],
    milestone: "regions", parent: "automation",
    step: "Season data", kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2027-01-08",
    upkeep: "Merging one pull request a week in season",
    blockedBy: ["parsers", "rules"],
    body: `The source watcher already runs weekly and keeps one issue. Add a second step: run the parsers and rules, and when the data would change, open (or update) one pull request with the edits, each line citing its source, plus the possible new parades for the developer to say yes or no to. The developer merges; nobody types dates.

Runs on GitHub Actions' free minutes. Never pushes to \`main\`; never merges. ${NOTE}`,
  },
  routechecks: {
    title: "Automated route checks in place of hand review",
    labels: ["automation", "routes"],
    milestone: "regions", parent: "automation",
    step: "Season data", kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-30",
    upkeep: "Read the warnings a check raises",
    blockedBy: ["extracts"],
    body: `Hand review of every traced line will not happen for three regions. Checks that catch what a reviewer would:

- The traced length against a length or duration the source states, where one does.
- Start and end within a block of the corners the source names.
- One connected line, no doubling back unless the source says so, no leg over 2 miles on a street the source does not name.
- Route text parsed from the source (the City Council's block-by-block text in New Orleans) written into \`route-defs\` by script, so tracing starts from the source's own words.

A route that passes stays labeled "unreviewed" on the page (honesty rule) but carries "checked by script"; one that fails falls back to route in words. ${NOTE}`,
  },
  stale: {
    title: "Stale-data guard",
    labels: ["data", "step-1"],
    milestone: 2, parent: 46,
    step: "Season data", kind: "Build", priority: 1, size: "S", who: "Claude", status: "Ready", target: "2026-12-31",
    upkeep: "None; it points at the work instead",
    body: `During the season a date whose sources were last read long ago may have moved. Make that visible and stop it shipping by accident.

- The data check warns, and in season fails, when a parade within the next 21 days has a checked date older than 14 days (numbers to tune).
- The page says "Checked N days ago" in plain words once a check is older than a week, next to the source link.
- The season dashboard in CI lists the oldest checks first.

Done when: a test shows a stale date failing the in-season check and the page's wording. ${NOTE}`,
  },
  rainout: {
    title: "Rain-out watch: daily source check in season, shown on the page",
    labels: ["data", "source-watch", "step-3"],
    milestone: 2, parent: 46,
    step: "Season data", kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2027-01-15",
    upkeep: "None beyond reading what it flags",
    blockedBy: [16],
    body: `Parades get moved and rained out, often by a post on the organiser's page the day before. From early January to Mardi Gras, run the source watcher daily (free Actions minutes) and ship what it finds with the site:

- A parade whose source page changed since its last check shows "Its source page changed on <date>. Check it before you go." with the link. No guess at what changed.
- Words like postponed, cancelled, rescheduled or weather near the parade's name raise the same note more prominently.
- Never changes a date by itself; the data change still goes through a pull request.

Needs the deployed site (go-live #16) so a daily rebuild reaches phones; phones that saved the page see it when they next have signal. ${NOTE}`,
  },
  planday: {
    title: "Plan my day: one timeline across parades and towns",
    labels: ["step-3"],
    milestone: 4, parent: 48,
    step: "Step 3: WOW", kind: "Build", priority: 2, size: "M", who: "Claude", status: "Ready", target: "2027-01-20",
    upkeep: "None",
    body: `Pick parades (in one region or across, say the Coast and Mobile on the same Saturday) and get one plan, saved on the phone and shareable by link:

- A timeline of the picked parades with roll times and the double-header check between each pair (drive times are estimates, labeled).
- For each: where to park from the posted notices and lots, the boxed-in streets to avoid and from about when, sun side and sit-down spots.
- Calendar file with all of them; works with no signal.

Builds only on data the page already has. ${NOTE}`,
  },
  howlong: {
    title: "How long will this take us (C3)",
    labels: ["step-3", "estimate"],
    milestone: 5, parent: 48,
    step: "Later", kind: "Build", priority: 3, size: "S", who: "Claude", status: "Backlog",
    upkeep: "Float counts or durations per parade each year",
    body: `From the idea list: the time from the first float reaching a spot to the last float leaving it, so a family or someone who cannot stand long knows it is 40 minutes, not two hours. Always labeled an estimate.

Developer, 12-09-26: a good idea, but it relies on data we cannot count on getting (a float count or duration per parade). Filed for when krewe cards or sources give enough of them; until then nothing is shown. ${NOTE}`,
  },
  clear: {
    title: "Clear of you about (C17)",
    labels: ["step-3", "estimate"],
    milestone: 5, parent: 48,
    step: "Later", kind: "Build", priority: 3, size: "S", who: "Claude", status: "Backlog",
    upkeep: "Float counts or durations per parade each year",
    body: `From the idea list: when the last float passes your spot, and when the whole route is done, with the note that streets can stay shut for cleanup. The second-most asked-for thing in the app reviews. Always labeled an estimate.

Developer, 12-09-26: a good idea, but it relies on data we cannot count on getting (float counts or durations). Filed for when that data exists; until then nothing is shown. ${NOTE}`,
  },
};

// ---- do it ---------------------------------------------------------------------------------
const issuesAll = () => api(`repos/${repo}/issues?state=all&per_page=100`).concat(api(`repos/${repo}/issues?state=all&per_page=100&page=2`));
const byTitle = new Map(issuesAll().filter((i) => !i.pull_request).map((i) => [i.title, i.number]));

const haveLabels = new Set(api(`repos/${repo}/labels?per_page=100`).map((l) => l.name));
for (const [n, d, c] of NEW_LABELS) if (!haveLabels.has(n)) { api(`repos/${repo}/labels`, "POST", { name: n, description: d, color: c }); log("label", n); }

let ms = api(`repos/${repo}/milestones?state=all&per_page=100`).find((m) => m.title === MILESTONE.title);
if (!ms) ms = api(`repos/${repo}/milestones`, "POST", { title: MILESTONE.title, description: MILESTONE.description, due_on: `${MILESTONE.due}T23:59:59Z` });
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
