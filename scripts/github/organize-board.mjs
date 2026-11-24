// One-off, 11-24-26: organize the GitHub repo's issues and project board.
// Milestones, labels, project fields (Step, Kind, Priority, Size, Who, Target, Yearly upkeep),
// status lanes, epics with sub-issues, "blocked by" links, new issues (split bundles, review
// tasks, small fixes from code reviews), the merged pull requests, and the board's readme.
// Safe to run again: everything is matched by title or number and only filled in or corrected.
//
// Usage: node scripts/github/organize-board.mjs <owner/repo> <project owner> <project number>
// Needs the gh CLI signed in with repo and project scopes.
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumberText] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumberText) {
  console.error("usage: node scripts/github/organize-board.mjs <owner/repo> <project owner> <project number>");
  process.exit(1);
}
const projectNumber = Number(projectNumberText);
const [owner, name] = repo.split("/");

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

const MILESTONES = {
  step1: { title: "Step 1: Live before the first parade", due: "2027-01-01", description: "The smallest useful version, public before the first parade (expected Sat 01-02-27)." },
  data: { title: "2027 season data", due: "2027-01-20", description: "This season's dates, notices and the yearly passes that keep them right." },
  step2: { title: "Step 2: Backend and sightings", due: "2027-01-31", description: "A small free-tier backend, sightings, the schedule window, parking reports." },
  step3: { title: "Step 3: Toward WOW", due: "2027-02-09", description: "Through the season, up to Mardi Gras (Tue 02-09-27)." },
  later: { title: "After the season", due: null, description: "Before the second season and beyond: events, other regions, the source watcher." },
};

const LABELS = [
  ["epic", "A parent issue that groups others", "3e4b9e"],
  ["chore", "A small fix or tidy-up", "c2e0c6"],
  ["review", "Needs a person to look and sign off", "f9d0c4"],
  ["estimate", "Shows an estimate; must be labeled as one everywhere", "fef2c0"],
];

const STEP = ["Step 1: Go live", "Season data", "Step 2: Backend", "Step 3: WOW", "Later", "Ongoing"];
const FIELDS = {
  Step: { options: STEP.map((n, i) => [n, ["RED", "ORANGE", "BLUE", "PURPLE", "GRAY", "GREEN"][i]]) },
  Kind: { options: [["Epic", "PURPLE"], ["Build", "BLUE"], ["Decision", "YELLOW"], ["Data", "GREEN"], ["Review", "ORANGE"], ["Outreach", "PINK"], ["Chore", "GRAY"]] },
  Priority: { options: [["P0: blocks go-live", "RED"], ["P1: before the season", "ORANGE"], ["P2: this season if time", "YELLOW"], ["P3: later", "GRAY"]] },
  Size: { options: [["XS", "GRAY"], ["S", "GREEN"], ["M", "BLUE"], ["L", "PURPLE"], ["XL", "RED"]] },
  Who: { options: [["Developer", "ORANGE"], ["Claude", "BLUE"], ["Someone else", "PINK"]] },
};
const STATUS = [
  ["Backlog", "GRAY", "Not started; may be waiting on something else"],
  ["Ready", "BLUE", "Nothing blocks it; can start now"],
  ["In progress", "YELLOW", "Being worked on"],
  ["In review", "PURPLE", "Waiting on a review or the developer's yes"],
  ["Done", "GREEN", "Finished"],
];
const P = { 0: "P0: blocks go-live", 1: "P1: before the season", 2: "P2: this season if time", 3: "P3: later" };

// Epics: new parent issues.
const EPICS = {
  E1: { title: "Epic: Step 1, live before the first parade", milestone: "step1", step: "Step 1: Go live", priority: 0,
    body: "Everything between the built page and a public address before the first parade (expected Sat 01-02-27).\n\nThe page already lists every parade, works with no signal, shows routes in words and on an offline map, published parking notices, the day page and boxed-in streets. What is left is mostly checking and deciding." },
  E2: { title: "Epic: 2027 season data", milestone: "data", step: "Season data", priority: 1,
    body: "Keeping this season's facts right: the late-December date pass, January's closure, bus and tow notices, and the data questions only the developer can answer.\n\nEvery date shows its source and the date it was checked." },
  E3: { title: "Epic: Step 2, backend and sightings", milestone: "step2", step: "Step 2: Backend", priority: 1,
    body: "A small free-tier backend so sightings and parking reports can be shared, and the schedule window: the second layer, always labeled as an estimate. The page must stay fully useful with all of it switched off." },
  E4: { title: "Epic: Step 3, toward WOW", milestone: "step3", step: "Step 3: WOW", priority: 2,
    body: "The ideas no other parade app has, in rough order of value for effort (`03-ideas` in the project notes). The day page and boxed-in streets are done." },
  E5: { title: "Epic: Asking other people", milestone: null, step: "Ongoing", priority: 2,
    body: "Things only a city, a transit authority or a krewe can give: route files, posted first aid and restroom locations, a phone on a lead float." },
  E6: { title: "Epic: Small fixes from code reviews", milestone: null, step: "Ongoing", priority: 3,
    body: "Minor findings the task reviews deferred. None is visible on the page today; each is a short fix." },
  E7: { title: "Epic: After the season", milestone: "later", step: "Later", priority: 3,
    body: "Scope that waits for the second season: events alongside parades, other regions, Picayune." },
};

// New issues. `key` lets the table below refer to them.
const NEW = [
  { key: "phone", title: "Real-phone test pass", labels: ["step-1", "go-live", "review"],
    body: "Go-live step 5 (`#16`), on a real phone on the home network (`npm run serve`):\n\n- [ ] The list, a parade with a map, a parade with none, the about page\n- [ ] The day page for Sat 01-30 and the two-parade check\n- [ ] A parade with boxed-in streets; Show where I am (inside and outside the loop)\n- [ ] Airplane mode, close and reopen: page, parade and map still load\n- [ ] Add to calendar, share, share my spot\n- [ ] The home-screen hint on an iPhone\n\nAbout 20 minutes. Catches what a desktop browser cannot: speed, memory, touch, location." },
  { key: "boxedReview", title: "Review the boxed-in streets, route by route", labels: ["step-1", "routes", "review", "estimate"],
    body: "Each traced route now carries the streets it cuts off from the rest of town (PR 44), marked unreviewed. Open the route preview (`node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`, then `http://localhost:4173/`) and check each one. Largest first: JCCA 7.8 km, North Bay 7.7 km, Real People 7.2 km.\n\nWhen a route's streets look right, its `boxedIn.review` becomes `developer-reviewed`. Fits in the same pass as the weak routes (`#14`)." },
  { key: "public", title: "Decide: when the repo goes public", labels: ["step-1", "decision"],
    body: "The repo is private. It was written to be public from the start (no names, no private notes; commit emails are the no-reply address). Options: at go-live, after the season, or not at all. Older commits still hold the planning notes that were later moved out; making it public shows them unless history is rewritten first." },
  { key: "wayOut", title: "Which way out", labels: ["step-3", "estimate"],
    body: "Idea C18. While the parade is still running, which direction from your spot is already clear of it. Needs the schedule window (`#27`), because it depends on where the parade is. Labeled as an estimate." },
  // Split from #33
  { key: "parked", parent: 33, title: "Where I parked", labels: ["step-3"], body: "Idea C8. Drop a pin; later an arrow and a distance lead back. Works with no signal. The position never leaves the phone." },
  { key: "alarm", parent: 33, title: "Alarm for your spot", labels: ["step-3", "estimate"], body: "Idea C13. A calendar alert set for 15 minutes before the parade reaches where you stand. Needs the schedule window (`#27`). An estimate." },
  { key: "night", parent: 33, title: "Night mode for night parades", labels: ["step-3"], body: "Idea C16. Dark screen, big type, low battery use. The page already follows the phone's dark setting; this is the bigger-type, lower-power version." },
  { key: "bingo", parent: 33, title: "Throw bingo", labels: ["step-3"], body: "Idea C14. A checklist of throws for kids: beads, cup, doubloon, moon pie, stuffed toy. Works offline." },
  { key: "firstTimer", parent: 33, title: "First-timer card", labels: ["step-3", "data"], body: "Idea C15. What to bring, what the words mean, and each city's posted rules with their source. Yearly: recheck each city's posted rules." },
  // Split from #34
  { key: "sun", parent: 34, title: "Sun side", labels: ["step-3", "estimate"], body: "Idea C5. For a daytime parade, which side of the street has the sun at your back when the floats pass. Worked out from the street's direction and the sun's position." },
  { key: "shortWait", parent: 34, title: "Shortest-wait spot", labels: ["step-3", "estimate"], body: "Idea C4. The stretch where arrive, watch, leave is shortest, and the stretch that gives latecomers the most time. Needs the schedule window (`#27`)." },
  { key: "sitDown", parent: 34, title: "Sit-down spots", labels: ["step-3"], body: "Idea C9. Parks, benches and plazas along the route, from open map data, labeled so. Refreshed with the map." },
  // Split from #37
  { key: "krewe", parent: 37, title: "Krewe cards", labels: ["step-3"], body: "Idea C20. Theme, signature throw, float count, lineup time, how to join; filled in by the krewe and approved. Needs the backend (`#25`). Yearly: approving submissions." },
  { key: "open", parent: 37, title: "Open during the parade list", labels: ["step-3"], body: "Idea C21. Route businesses add themselves: open, restroom for customers, sells king cake. Needs the backend (`#25`). Goes stale; approving submissions." },
  { key: "sign", parent: 37, title: "Window sign for a business", labels: ["step-3", "estimate"], body: "Idea C19. A printable page for one address with the time the parade reaches that door, and a code that opens the page at that spot. Needs the schedule window (`#27`)." },
  { key: "embed", parent: 37, title: "Route card to embed", labels: ["step-3"], body: "Idea C22. A small map a krewe or city can put on its own site, linking back." },
  // Small fixes (E6)
  { key: "hour24", title: "Day strip: label hours past midnight correctly", labels: ["chore"], body: "A lone parade at 8 pm or later gives an axis end of 24 or more, labeled \"12 pm\", \"1 pm\". Not reachable with today's data (latest roll is 7 pm). `lib/view-model.mjs` dayInfo, `lib/views.mjs` hour label." },
  { key: "zeroAxis", title: "Day strip: a zero-width axis gives a NaN label", labels: ["chore"], body: "When startHour equals endHour the scale divides by zero. Guard it and add a test." },
  { key: "roundabout", title: "Drive times: treat roundabouts as one-way", labels: ["chore"], body: "`junction=roundabout` implies one-way in OpenStreetMap; `lib/osm-pbf.mjs` extractRoads ignores it, so roundabouts route both ways. A slight underestimate. Rerun `scripts/build-drive-times.mjs` after." },
  { key: "infinity", title: "Checker: refuse non-finite boxed-in metres", labels: ["chore"], body: "`lib/check-data.mjs` accepts `Infinity` for `boxedIn.metres`. Use `Number.isFinite`." },
  { key: "previewTests", title: "Preview tests: two assertions that cannot fail", labels: ["chore"], body: "`tests/preview.test.mjs` checks that the page text includes `L.polyline` and `boxedIn`, which are always in the inline script. Assert on the drawn data instead." },
  { key: "favicon", title: "Serve a favicon.ico", labels: ["chore"], body: "Browsers ask for `/favicon.ico` and get a 404 (seen in the console). The page has `icon.svg`; copy or link one at the root so the request succeeds." },
];

// Every issue: number or new key -> board fields. kind, who, size, priority, step, milestone,
// parent (epic key or issue number), status (default by state), target, upkeep, blockedBy.
const T = {
  1: { kind: "Build", who: "Claude", size: "M", priority: 0, parent: "E1", milestone: "step1" },
  2: { kind: "Build", who: "Claude", size: "L", priority: 0, parent: "E1", milestone: "step1", upkeep: "Once a year: rerun tracing on a fresh street file" },
  3: { kind: "Build", who: "Claude", size: "L", priority: 0, parent: "E1", milestone: "step1", upkeep: "None" },
  4: { kind: "Build", who: "Claude", size: "M", priority: 0, parent: "E1", milestone: "step1", upkeep: "Re-cut the map only if a route moves out of the band" },
  5: { kind: "Build", who: "Claude", size: "M", priority: 1, parent: "E1", milestone: "step1", upkeep: "About 13 pages each January (see #19)" },
  6: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E1", milestone: "step1", upkeep: "Reading the report inbox" },
  7: { kind: "Build", who: "Claude", size: "S", priority: 0, parent: "E1", milestone: "step1" },
  8: { kind: "Decision", who: "Developer", size: "XS", priority: 0, parent: "E1", milestone: "step1" },
  9: { kind: "Decision", who: "Developer", size: "XS", priority: 2, parent: "E1", milestone: "step1", status: "Backlog" },
  10: { kind: "Decision", who: "Developer", size: "XS", priority: 1, parent: "E1", milestone: "step1", status: "Ready" },
  11: { kind: "Decision", who: "Developer", size: "XS", priority: 1, parent: "E1", milestone: "step1", status: "Ready" },
  12: { kind: "Decision", who: "Developer", size: "XS", priority: 2, parent: "E2", milestone: "data", status: "Ready" },
  13: { kind: "Decision", who: "Developer", size: "XS", priority: 2, parent: "E2", milestone: "data", status: "Ready" },
  14: { kind: "Review", who: "Developer", size: "S", priority: 1, parent: "E1", milestone: "step1", status: "Ready", target: "2026-12-15" },
  15: { kind: "Decision", who: "Developer", size: "XS", priority: 2, parent: "E1", milestone: "step1", status: "Ready" },
  16: { kind: "Build", who: "Claude", size: "M", priority: 0, parent: "E1", milestone: "step1", status: "Backlog", target: "2027-01-01", blockedBy: ["phone", 10] },
  17: { kind: "Build", who: "Claude", size: "S", priority: 2, parent: "E1", milestone: "step1", status: "Backlog", blockedBy: [9], upkeep: "Reading the report inbox" },
  18: { kind: "Data", who: "Claude", size: "S", priority: 1, parent: "E2", milestone: "data", status: "Backlog", target: "2026-12-31", upkeep: "Yearly, after the coast-wide list (late December)" },
  19: { kind: "Data", who: "Claude", size: "M", priority: 1, parent: "E2", milestone: "data", status: "Backlog", target: "2027-01-15", upkeep: "Yearly: about 13 pages each January" },
  20: { kind: "Decision", who: "Developer", size: "XS", priority: 2, parent: "E2", milestone: "data", status: "Ready" },
  21: { kind: "Decision", who: "Developer", size: "XS", priority: 3, parent: "E7", milestone: "later", status: "Backlog" },
  22: { kind: "Outreach", who: "Developer", size: "XS", priority: 2, parent: "E5", status: "Backlog", target: "2027-01-15", upkeep: "One email each January" },
  23: { kind: "Outreach", who: "Developer", size: "S", priority: 2, parent: "E5", status: "Ready" },
  24: { kind: "Outreach", who: "Someone else", size: "L", priority: 3, parent: "E5", status: "Backlog", upkeep: "A willing person per parade" },
  25: { kind: "Build", who: "Claude", size: "L", priority: 1, parent: "E3", milestone: "step2", status: "Backlog", upkeep: "Watching the free-tier limits" },
  26: { kind: "Build", who: "Claude", size: "L", priority: 1, parent: "E3", milestone: "step2", status: "Backlog", blockedBy: [25], upkeep: "Watching for bad reports" },
  27: { kind: "Build", who: "Claude", size: "M", priority: 1, parent: "E3", milestone: "step2", status: "Ready", upkeep: "A pace figure per parade" },
  28: { kind: "Build", who: "Claude", size: "S", priority: 2, parent: "E3", milestone: "step2", status: "Backlog", blockedBy: [26] },
  29: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E3", milestone: "step2", status: "Backlog", blockedBy: [25] },
  30: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E3", milestone: "step2", status: "Backlog", upkeep: "Developer review, town by town" },
  31: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E4", milestone: "step3", upkeep: "Rerun after tracing; one review per route" },
  32: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E4", milestone: "step3", upkeep: "None" },
  33: { kind: "Epic", who: "Claude", size: "L", priority: 2, parent: "E4", milestone: "step3", status: "Backlog" },
  34: { kind: "Epic", who: "Claude", size: "L", priority: 3, parent: "E4", milestone: "step3", status: "Backlog" },
  35: { kind: "Build", who: "Claude", size: "M", priority: 3, parent: "E7", milestone: "later", status: "Backlog" },
  36: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E4", milestone: "step3", status: "Ready", upkeep: "None beyond the January notices" },
  37: { kind: "Epic", who: "Claude", size: "XL", priority: 3, parent: "E4", milestone: "step3", status: "Backlog" },
  38: { kind: "Build", who: "Claude", size: "L", priority: 3, parent: "E7", milestone: "later", status: "Backlog" },
  39: { kind: "Build", who: "Claude", size: "L", priority: 3, parent: "E7", milestone: "later", status: "Backlog", upkeep: "Adding entries, not rebuilding" },
  phone: { kind: "Review", who: "Developer", size: "S", priority: 0, parent: "E1", milestone: "step1", status: "Ready", target: "2026-12-20" },
  boxedReview: { kind: "Review", who: "Developer", size: "S", priority: 1, parent: "E1", milestone: "step1", status: "Ready", target: "2026-12-15" },
  public: { kind: "Decision", who: "Developer", size: "XS", priority: 2, parent: "E1", milestone: "step1", status: "Ready" },
  wayOut: { kind: "Build", who: "Claude", size: "M", priority: 2, parent: "E4", milestone: "step3", status: "Backlog", blockedBy: [27] },
  parked: { kind: "Build", who: "Claude", size: "S", priority: 1, milestone: "step3", status: "Ready" },
  alarm: { kind: "Build", who: "Claude", size: "S", priority: 2, milestone: "step3", status: "Backlog", blockedBy: [27] },
  night: { kind: "Build", who: "Claude", size: "S", priority: 1, milestone: "step3", status: "Ready" },
  bingo: { kind: "Build", who: "Claude", size: "S", priority: 3, milestone: "step3", status: "Ready" },
  firstTimer: { kind: "Build", who: "Claude", size: "S", priority: 2, milestone: "step3", status: "Ready", upkeep: "Recheck each city's posted rules yearly" },
  sun: { kind: "Build", who: "Claude", size: "M", priority: 3, milestone: "step3", status: "Ready" },
  shortWait: { kind: "Build", who: "Claude", size: "S", priority: 3, milestone: "step3", status: "Backlog", blockedBy: [27] },
  sitDown: { kind: "Build", who: "Claude", size: "M", priority: 3, milestone: "step3", status: "Ready", upkeep: "Refreshed with the map" },
  krewe: { kind: "Build", who: "Claude", size: "M", priority: 3, milestone: "step3", status: "Backlog", blockedBy: [25], upkeep: "Approving submissions" },
  open: { kind: "Build", who: "Claude", size: "M", priority: 3, milestone: "step3", status: "Backlog", blockedBy: [25], upkeep: "Approving submissions; goes stale" },
  sign: { kind: "Build", who: "Claude", size: "M", priority: 3, milestone: "step3", status: "Backlog", blockedBy: [27] },
  embed: { kind: "Build", who: "Claude", size: "M", priority: 3, milestone: "step3", status: "Ready" },
  hour24: { kind: "Chore", who: "Claude", size: "XS", priority: 3, parent: "E6", status: "Ready" },
  zeroAxis: { kind: "Chore", who: "Claude", size: "XS", priority: 3, parent: "E6", status: "Ready" },
  roundabout: { kind: "Chore", who: "Claude", size: "XS", priority: 3, parent: "E6", status: "Ready" },
  infinity: { kind: "Chore", who: "Claude", size: "XS", priority: 3, parent: "E6", status: "Ready" },
  previewTests: { kind: "Chore", who: "Claude", size: "XS", priority: 3, parent: "E6", status: "Ready" },
  favicon: { kind: "Chore", who: "Claude", size: "XS", priority: 3, parent: "E6", status: "Ready" },
};
const STEP_BY_MILESTONE = { step1: "Step 1: Go live", data: "Season data", step2: "Step 2: Backend", step3: "Step 3: WOW", later: "Later" };
const PULLS = { 40: "Ongoing", 41: "Ongoing", 42: "Ongoing", 43: "Step 3: WOW", 44: "Step 3: WOW" };
const PULL_KIND = { 40: "Chore", 41: "Chore", 42: "Chore", 43: "Build", 44: "Build" };

const README = `# Parade Day: the board

Every Mardi Gras parade on the Mississippi Gulf Coast on one phone page, working with no signal. Not official.

## How to read it

- **Step**: Step 1 is the version that goes live before the first parade (expected Sat 01-02-27). Season data is this season's facts. Step 2 adds a small backend and sightings. Step 3 is the ideas no other parade app has. Later waits for the second season. Ongoing is upkeep.
- **Priority**: P0 blocks go-live. P1 before the season. P2 this season if there is time. P3 later.
- **Who**: Developer (a decision, a review, a real phone), Claude (building), Someone else (a city, a krewe, the transit authority).
- **Kind**: Epic groups other issues; open one to see its sub-issues and progress. Decision, Review, Data, Build, Outreach, Chore.
- **Yearly upkeep**: the hand work each feature adds every year. The project's rule is to count it and keep it small.
- **Blocked by** links show what has to land first.

## Status lanes

Backlog (not started, maybe waiting), Ready (nothing blocks it), In progress, In review (waiting on a review or the developer's yes), Done.

## Rules that hold everywhere

It is not official. Every date shows its source and the date it was checked. Anything estimated says so every time it appears. No claim of live tracking without a real position and its age. Free to run.

## Suggested views

- **Board**: grouped by Status.
- **Needs you**: Who is Developer, Status is not Done, sorted by Priority.
- **By step**: table grouped by Step, sorted by Priority.
- **Roadmap**: by Target date, grouped by Step.
- **Upkeep**: table showing Title and Yearly upkeep, where upkeep is set.
`;

// ---- run -----------------------------------------------------------------------------------

// Labels
for (const [n, d, c] of LABELS) run(["label", "create", n, "-R", repo, "-d", d, "-c", c, "--force"]);
log("labels ok");

// Milestones
const haveMs = api(`repos/${repo}/milestones?state=all&per_page=100`);
const msNumber = {};
for (const [key, m] of Object.entries(MILESTONES)) {
  let found = haveMs.find((x) => x.title === m.title);
  const body = { title: m.title, description: m.description, ...(m.due ? { due_on: `${m.due}T12:00:00Z` } : {}) };
  found = found ? api(`repos/${repo}/milestones/${found.number}`, "PATCH", body) : api(`repos/${repo}/milestones`, "POST", body);
  msNumber[key] = found.number;
}
log("milestones ok", msNumber);

// Issues: epics and new ones, matched by title
const allIssues = () => JSON.parse(run(["issue", "list", "-R", repo, "--state", "all", "--limit", "500", "--json", "number,title,state,labels"]));
let issues = allIssues();
const byTitle = new Map(issues.map((i) => [i.title, i]));
const num = {}; // key -> issue number
const create = (title, body, labels) => {
  if (byTitle.has(title)) return byTitle.get(title).number;
  const url = run(["issue", "create", "-R", repo, "-t", title, "-b", body, ...labels.flatMap((l) => ["-l", l])]);
  const n = Number(url.split("/").pop());
  byTitle.set(title, { number: n, title, state: "OPEN" });
  log("created", n, title);
  return n;
};
for (const [key, e] of Object.entries(EPICS)) {
  const labels = ["epic", ...(e.step.startsWith("Step 1") ? ["step-1"] : e.step.startsWith("Step 2") ? ["step-2"] : e.step.startsWith("Step 3") ? ["step-3"] : [])];
  num[key] = create(e.title, e.body, labels);
}
for (const n of NEW) num[n.key] = create(n.title, n.body, n.labels);
for (const b of [33, 34, 37]) run(["issue", "edit", String(b), "-R", repo, "--add-label", "epic"]);
const resolve = (k) => (typeof k === "number" ? k : num[k]);

// Milestones on issues
const msFor = (k) => (T[k]?.milestone ? T[k].milestone : null);
for (const k of [...Object.keys(T), ...Object.keys(EPICS)]) {
  const n = /^\d+$/.test(k) ? Number(k) : num[k];
  const ms = EPICS[k] ? EPICS[k].milestone : msFor(k);
  if (ms) api(`repos/${repo}/issues/${n}`, "PATCH", { milestone: msNumber[ms] });
}
log("issue milestones ok");

// Sub-issues
const idOf = new Map();
const issueId = (n) => { if (!idOf.has(n)) idOf.set(n, api(`repos/${repo}/issues/${n}`).id); return idOf.get(n); };
const childrenOf = new Map();
const children = (n) => { if (!childrenOf.has(n)) childrenOf.set(n, new Set(api(`repos/${repo}/issues/${n}/sub_issues?per_page=100`).map((x) => x.number))); return childrenOf.get(n); };
const link = (parent, child) => {
  if (children(parent).has(child)) return;
  const r = tryApi(`repos/${repo}/issues/${parent}/sub_issues`, "POST", { sub_issue_id: issueId(child), replace_parent: true });
  if (r?.error) log("sub-issue failed", parent, child, r.error.slice(0, 160));
  else children(parent).add(child);
};
for (const [k, t] of Object.entries(T)) if (t.parent) link(resolve(t.parent), resolve(/^\d+$/.test(k) ? Number(k) : k));
for (const n of NEW) if (n.parent) link(n.parent, num[n.key]);
log("sub-issues ok");

// Blocked by
for (const [k, t] of Object.entries(T)) {
  for (const b of t.blockedBy ?? []) {
    const n = resolve(/^\d+$/.test(k) ? Number(k) : k);
    const have = tryApi(`repos/${repo}/issues/${n}/dependencies/blocked_by`);
    if (Array.isArray(have) && have.some((x) => x.number === resolve(b))) continue;
    const r = tryApi(`repos/${repo}/issues/${n}/dependencies/blocked_by`, "POST", { issue_id: issueId(resolve(b)) });
    if (r?.error) log("blocked-by failed", n, resolve(b), r.error.slice(0, 160));
  }
}
log("dependencies ok");

// Project: fields
const projQ = `query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id fields(first:50){nodes{... on ProjectV2FieldCommon{id name dataType} ... on ProjectV2SingleSelectField{options{id name}}}}}}}`;
const project = () => gql(projQ, { o: projectOwner, n: projectNumber }).user.projectV2;
let proj = project();
const field = (n) => proj.fields.nodes.find((f) => f.name === n);
const opts = (list) => list.map(([n, color, description = ""]) => ({ name: n, color, description }));
for (const [n, f] of Object.entries(FIELDS)) {
  if (field(n)) continue;
  gql(`mutation($p:ID!,$n:String!,$o:[ProjectV2SingleSelectFieldOptionInput!]){createProjectV2Field(input:{projectId:$p,dataType:SINGLE_SELECT,name:$n,singleSelectOptions:$o}){clientMutationId}}`, { p: proj.id, n, o: opts(f.options) });
  log("field", n);
}
for (const [n, type] of [["Target", "DATE"], ["Yearly upkeep", "TEXT"]]) {
  if (field(n)) continue;
  gql(`mutation($p:ID!,$n:String!){createProjectV2Field(input:{projectId:$p,dataType:${type},name:$n}){clientMutationId}}`, { p: proj.id, n });
  log("field", n);
}
proj = project();
const statusNames = field("Status").options.map((o) => o.name);
if (STATUS.some(([n]) => !statusNames.includes(n))) {
  gql(`mutation($f:ID!,$o:[ProjectV2SingleSelectFieldOptionInput!]){updateProjectV2Field(input:{fieldId:$f,singleSelectOptions:$o}){clientMutationId}}`, { f: field("Status").id, o: opts(STATUS) });
  log("status lanes set");
  proj = project();
}

// Project: items
const itemsQ = `query($o:String!,$n:Int!,$c:String){user(login:$o){projectV2(number:$n){items(first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{id content{... on Issue{number} ... on PullRequest{number}}}}}}}`;
const itemOf = new Map();
let cursor = null;
do {
  const page = gql(itemsQ, { o: projectOwner, n: projectNumber, c: cursor }).user.projectV2.items;
  for (const it of page.nodes) if (it.content?.number) itemOf.set(it.content.number, it.id);
  cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (cursor);
const nodeIdOf = (n) => JSON.parse(run(["api", `repos/${repo}/issues/${n}`])).node_id;
const ensureItem = (n) => {
  if (itemOf.has(n)) return itemOf.get(n);
  const id = gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`, { p: proj.id, c: nodeIdOf(n) }).addProjectV2ItemById.item.id;
  itemOf.set(n, id);
  return id;
};
const setSelect = (item, fname, value) => {
  const f = field(fname);
  const o = f.options.find((x) => x.name === value);
  if (!o) throw new Error(`no option ${value} on ${fname}`);
  gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$v}}){clientMutationId}}`, { p: proj.id, i: item, f: f.id, v: o.id });
};
const setDate = (item, value) => gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:Date!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{date:$v}}){clientMutationId}}`, { p: proj.id, i: item, f: field("Target").id, v: value });
const setText = (item, value) => gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{text:$v}}){clientMutationId}}`, { p: proj.id, i: item, f: field("Yearly upkeep").id, v: value });

issues = allIssues();
const stateOf = new Map(issues.map((i) => [i.number, i.state]));
const parentStep = (t) => (t.parent && EPICS[t.parent] ? EPICS[t.parent].step : null);
const rows = [
  ...Object.entries(T).map(([k, t]) => [resolve(/^\d+$/.test(k) ? Number(k) : k), t]),
  ...Object.entries(EPICS).map(([k, e]) => [num[k], { kind: "Epic", who: "Claude", priority: e.priority, step: e.step, status: "In progress" }]),
];
for (const [n, t] of rows) {
  const item = ensureItem(n);
  const closed = stateOf.get(n) === "CLOSED";
  setSelect(item, "Status", closed ? "Done" : t.status ?? "Backlog");
  setSelect(item, "Step", t.step ?? (t.milestone ? STEP_BY_MILESTONE[t.milestone] : null) ?? parentStep(t) ?? "Ongoing");
  setSelect(item, "Kind", t.kind);
  setSelect(item, "Who", t.who);
  setSelect(item, "Priority", P[t.priority]);
  if (t.size) setSelect(item, "Size", t.size);
  if (t.target) setDate(item, t.target);
  if (t.upkeep) setText(item, t.upkeep);
}
for (const [n, step] of Object.entries(PULLS)) {
  const item = ensureItem(Number(n));
  setSelect(item, "Status", "Done");
  setSelect(item, "Step", step);
  setSelect(item, "Kind", PULL_KIND[n]);
  setSelect(item, "Who", "Claude");
}
log("items ok", itemOf.size);

// Project: description and readme
gql(`mutation($p:ID!,$r:String!,$d:String!){updateProjectV2(input:{projectId:$p,readme:$r,shortDescription:$d}){clientMutationId}}`, {
  p: proj.id, r: README,
  d: "Every Mardi Gras parade on the Mississippi Gulf Coast on one phone page. Works with no signal. Not official.",
});
log("readme ok");
