// One-off, run once on 12-10-26: reshape the issue board after the whole-project review.
// Date-led milestones, nine epics, a verdict for every open issue (keep, rewrite, merge into
// another, close), and the new issues the plan calls for, each with its parent epic, milestone and
// board fields. Matched by issue number (existing) or exact title (new), so a second --apply
// changes nothing. Stops at the first failed write and prints what was done.
//
// Usage: node scripts/github/2026-12-10-review-board.mjs [--dry-run | --apply] [--words <word list file>]
// --dry-run (the default) reads GitHub and prints every planned change; nothing is written.
// Needs the gh CLI signed in as THobbs23 with repo and project scopes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const argv = process.argv.slice(2);
const APPLY = argv.includes("--apply");
if (APPLY && argv.includes("--dry-run")) { console.error("pick one of --dry-run and --apply"); process.exit(1); }
const wordsAt = argv.indexOf("--words");
const WORDS = wordsAt >= 0 ? readFileSync(argv[wordsAt + 1], "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((p) => new RegExp(p, "i")) : [];

const REPO = "BirchDesignLab/mardiGrasMambo";
const PROJECT_OWNER = "BirchDesignLab";
const PROJECT_NUMBER = 6;
const LOGIN = "THobbs23";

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
const pages = (path) => {
  const all = [];
  for (let p = 1; ; p++) {
    const got = api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${p}`);
    all.push(...got);
    if (got.length < 100) return all;
  }
};

// ---- the plan: data ------------------------------------------------------------------------

const P = ["P0: blocks go-live", "P1: before the season", "P2: this season if time", "P3: later"];
const S1 = "Step 1: Go live", S2 = "Step 2: Backend", S3 = "Step 3: WOW", SD = "Season data", SL = "Later", SO = "Ongoing";

const MILESTONES = {
  M1: { was: "Step 1: Live before the first parade", title: "Ready for the first parade", due: "2027-01-01", description: "Everything that has to be true before the first parade (expected Sat 01-02-27): shipping itself, the date model, offline packs, the live protocol." },
  M2: { was: null, title: "Early season", due: "2027-01-22", description: "The first weeks of the season: front-door pages, season data work, the code sweep, drive-throughs." },
  M3: { was: "Step 3: Toward WOW", title: "Through Mardi Gras", due: "2027-02-09", description: "Through Fat Tuesday (Tue 02-09-27)." },
  M4: { was: null, title: "After the season", due: null, description: "Before the second season and beyond." },
};
const MILESTONES_TO_CLOSE = ["Step 2: Backend and sightings", "2027 season data", "New Orleans and Mobile"];

// Body: what and why, "Done when", yearly hand work.
const B = (what, done, upkeep = "none") =>
  `${what}\n\nDone when:\n${done.map((d) => `- [ ] ${d}`).join("\n")}\n\nYearly hand work: ${upkeep}.`;

// Epics. `number` reuses an existing issue (renamed); otherwise created.
const EPICS = {
  delivery: {
    title: "Epic: Delivery", labels: ["epic", "step-1", "go-live"],
    body: "Every change reaches the live page and backend the same way: merge to main, and the rest runs itself, with a test after it and an undo if the test fails. Includes the pieces that make that safe: map files and the map library fetched by hash, feature flags, page previews, drift and uptime checks, and a runbook.",
    row: { milestone: "M1", step: S1, kind: "Epic", priority: 0, size: "L", who: "Claude", status: "In progress", target: "2026-12-14", upkeep: "None; renew the deploy token if it expires" },
  },
  events: {
    title: "Epic: Events with runs", labels: ["epic", "step-1", "data"],
    body: "The data model moves from a parade with years to a series with dated occurrences, each with a status (confirmed, reported, cancelled, moved, postponed, not held). One module answers when something happens, for the page and the backend alike. A change in structure merges whole or waits; it must prove it changed nothing with a before-and-after comparison of every computed date and screen.",
    row: { milestone: "M1", step: S1, kind: "Epic", priority: 0, size: "XL", who: "Claude", status: "Ready", target: "2026-12-19", upkeep: "None" },
  },
  offline: {
    title: "Epic: Offline packs", labels: ["epic", "step-1"],
    body: "Works with no signal has to be tested, not claimed. Saved files become named packs with hashes, installed whole or not at all. Maps are saved per route group when a parade is opened, every parade shows whether it is ready for no signal, and the page asks the browser to keep what it saved and invites an install on iPhone and Android.",
    row: { milestone: "M1", step: S1, kind: "Epic", priority: 0, size: "L", who: "Claude", status: "Backlog", target: "2026-12-24", upkeep: "None" },
  },
  live: {
    title: "Epic: Live protocol v1", labels: ["epic", "step-2"],
    body: "Live sightings and parking reports get a versioned, cached read, server checks, pooled readings that never look fresher or surer than they are, scoped keys with a kill switch, and corrections from visitors in the backend database. Old phones keep working while the paths are versioned. The first admin key is made after this lands.",
    row: { milestone: "M1", step: S2, kind: "Epic", priority: 0, size: "XL", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
  },
  addresses: {
    title: "Epic: Addresses and pages", labels: ["epic"],
    body: "The front door. Parade ids never change, and every parade gets a real page that previews well when shared and carries event data. A public feed and a calendar feed, and About and the README built from one facts file so the public numbers are true.",
    row: { milestone: "M2", step: undefined, kind: "Epic", priority: 1, size: "L", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
  },
  season: {
    number: 46, was: "Epic: 2027 season data",
    title: "Epic: Season data", labels: null,
    body: "Keeping the season's facts right with little hand work: the weekly bot, source health, the late-December date pass, January's notices, and the tests that guard them. Every date shows its source and the date it was checked.",
    row: { milestone: "M2", step: SD, kind: "Epic", priority: 1, size: "L", who: "Claude", status: "In progress", target: "2027-01-22", upkeep: "A date pass each late December; notices each January" },
  },
  code: {
    number: 50, was: "Epic: Small fixes from code reviews",
    title: "Epic: Code health", labels: null,
    body: "One sweep after the big structures: dead code out, shared constants, lib split by where it runs, finished one-off scripts filed away, short comments, and a browser tour in place of tests that read source. The split of the two large files rides with the structures that touch them.",
    row: { milestone: "M2", step: SO, kind: "Epic", priority: 2, size: "L", who: "Claude", status: "Backlog", target: "2027-01-22", upkeep: "None" },
  },
  grows: {
    number: 48, was: "Epic: Step 3, toward WOW",
    title: "Epic: Grows next", labels: null,
    body: "What comes after the structures, each started on the developer's word. Never on this list: ads or sponsor marks on parade screens, accounts or tracking, clock-time estimates, a hosted platform or paid tier, paid model calls, a region with no proven parser and no local steward.",
    row: { milestone: "M3", step: S3, kind: "Epic", priority: 2, size: "XL", who: "Claude", status: "Backlog", target: "2027-02-09", upkeep: "None" },
  },
  dev: {
    title: "Epic: Developer's list", labels: ["epic", "step-1", "chore"],
    body: "The jobs only the developer can do: account settings, backups, uploads, phone checks and drive-throughs, and the tip service. Reviewing and merging pull requests happens as they arrive and is not tracked here.",
    row: { milestone: "M1", step: SO, kind: "Epic", priority: 0, size: "M", who: "Developer", status: "In progress", target: "2027-01-01", upkeep: "None" },
  },
};

// Every open issue gets a verdict. `was` guards against a different issue under that number.
const VERDICTS = [
  // keep: fields and parent only
  { n: 152, was: "Epic: Admin screen", verdict: "keep", row: { milestone: "M1", step: S1, kind: "Epic", priority: 1, size: "L", who: "Claude", status: "In progress", target: "2027-01-01", upkeep: "None" } },
  { n: 149, was: "\"Buy me a beer\" link", verdict: "keep", parent: "dev", blockedBy: [148], row: { milestone: "M1", step: S1, kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2026-12-31", upkeep: "None" } },
  { n: 148, was: "Decide: which tip service", verdict: "keep", parent: "dev", row: { milestone: "M1", step: S1, kind: "Decision", priority: 2, size: "XS", who: "Developer", status: "Ready", target: "2026-12-27", upkeep: "None" } },
  { n: 126, was: "Plan my day", verdict: "keep", parent: "grows", row: { milestone: "M3", step: S3, kind: "Build", priority: 2, size: "M", who: "Claude", status: "Ready", target: "2027-01-20", upkeep: "None" } },
  { n: 124, was: "Stale-data guard", verdict: "keep", parent: "season", row: { milestone: "M1", step: SD, kind: "Build", priority: 1, size: "S", who: "Claude", status: "Ready", target: "2026-12-31", upkeep: "None" } },
  { n: 108, was: "Source watch", verdict: "keep", parent: "season", row: { milestone: "M2", step: SO, kind: "Review", priority: 2, size: "XS", who: "Developer", status: "Ready", upkeep: "Reading the weekly issue, a few minutes a week" } },
  { n: 94, was: "One merge commit carries a real address", verdict: "keep", parent: "dev", row: { milestone: "M1", step: S1, kind: "Chore", priority: 2, size: "XS", who: "Developer", status: "Backlog", target: "2026-12-31", upkeep: "None" } },

  // rewrite: new title and body
  { n: 157, was: "On-the-ground QA pass", verdict: "rewrite", parent: "dev", blockedBy: ["firstkey"],
    title: "On-the-ground QA pass with the admin screen",
    body: B("Over the coming month the developer drives or walks routes with the admin screen open and records what is seen: traced routes, boxed-in streets, lots, posted closures and signs. After each outing a script pulls the notes into one pull request to merge. The individual checks are #14, #52 and #53.",
      ["The first admin key exists (it waits for the live protocol work)", "The Coast routes the developer can reach are driven or walked, with the notes pulled and merged", "Routes in New Orleans and Mobile stay marked as not checked by a person unless someone looks"],
      "a drive-through each January"),
    row: { milestone: "M2", step: SO, kind: "Review", priority: 1, size: "M", who: "Developer", status: "Backlog", target: "2027-01-22", upkeep: "A drive-through each January" } },
  { n: 125, was: "Rain-out watch", verdict: "rewrite", parent: "season", blockedBy: ["deploy"],
    title: "Rain-out watch: daily source check in season, shown on the page",
    body: B("Parades get moved and rained out, often by a post on the organiser's page the day before. From early January to Mardi Gras, run the source watcher daily and show what it finds: a parade whose source page changed since its last check says \"Its source page changed on <date>. Check it before you go.\" with the link, and words like postponed, cancelled, rescheduled or weather near the parade's name raise a stronger note. It never changes a date by itself; data changes still go through a pull request.",
      ["A scheduled run rebuilds and ships the notes now that deploys run on merge, or the worker serves a small file the page reads when online (decide in the pull request)", "A test shows a changed source and a cancellation word each raising their note", "Phones that saved the page see the note when they next have signal"],
      "reading what it flags"),
    row: { milestone: "M2", step: SD, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2027-01-15", upkeep: "Reading what it flags" } },
  { n: 55, was: "Which way out", verdict: "rewrite", parent: "grows",
    title: "Parked: clock-time estimates (how long, which way out, clear of you, alarm for your spot)",
    body: B("Four ideas that all need a clock time or a position estimate: how long this will take us, which way out, clear of you about, and an alarm for your spot. The developer ruled no clock times, so they are parked together, and the lead-float phone (#24) waits with them. A version that uses a real sighting with its age and no clock estimate may fit; decide that when this is reviewed. Merged here from #57, #127 and #128.",
      ["Reviewed after the season, with real sightings data in hand", "Each idea is dropped, or rebuilt without a clock estimate, and the decision is written here"]),
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "M", who: "Claude", status: "Backlog", upkeep: "None" } },
  { n: 53, was: "Review the boxed-in streets", verdict: "rewrite", parent: "dev",
    title: "Review the boxed-in streets on the Coast routes",
    body: B("Each traced route carries the streets it cuts off from the rest of town, marked unreviewed until a person looks. Check the Coast routes in the route preview (`node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`), largest first. New Orleans and Mobile routes stay labeled as not checked by a person.",
      ["Each Coast route's boxed-in streets are checked, and its `boxedIn.review` becomes `developer-reviewed` or a note says what is wrong", "Done in the same pass as #14"],
      "recheck a route's boxed-in streets when the route changes"),
    row: { milestone: "M2", step: S3, kind: "Review", priority: 2, size: "S", who: "Developer", status: "Ready", target: "2027-01-22", upkeep: "Recheck when a route changes" } },
  { n: 52, was: "Real-phone test pass", verdict: "rewrite", parent: "dev",
    title: "Real-phone test pass on the live address",
    body: B("Check the live page on a real phone away from the home network, the way a visitor would use it, in all three regions. This catches what a desktop browser cannot: speed, memory, touch, location, Safari's own behaviour. The airplane-mode check has its own issue under Offline packs. This also takes the two open boxes left over from the redesign.",
      ["The list, a parade with a map, a parade with none, the day page and About load in each region on mardigrasmambo.app", "Show where I am, add to calendar, share and share my spot work", "Safari on an iPhone, and the home-screen steps on the About page", "Installing the page on Android, if a device is at hand", "The new look on a real phone in sun and at night, and the window sign printed once"]),
    row: { milestone: "M1", step: S1, kind: "Review", priority: 0, size: "S", who: "Developer", status: "Ready", target: "2026-12-27", upkeep: "None" } },
  { n: 50, was: "Epic: Small fixes from code reviews", verdict: "rewrite", epic: "code" },
  { n: 48, was: "Epic: Step 3, toward WOW", verdict: "rewrite", epic: "grows" },
  { n: 46, was: "Epic: 2027 season data", verdict: "rewrite", epic: "season" },
  { n: 38, was: "Events alongside parades", verdict: "rewrite", parent: "grows",
    title: "Mambo all year: events that are not parades",
    body: B("Parades first, then events. The new data model gives every series a shape (a route now; an area or a set of venues reserved), so adding a kind of event is entries and a screen, not a rebuild. Start only when the developer says; the work goes behind a flag until it is ready for visitors.",
      ["The first non-parade kind is chosen", "Its shape is built behind a flag and checked with the same comparison as the parades", "Its yearly upkeep is counted before it ships"],
      "one to three hours per kind of event"),
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "L", who: "Claude", status: "Backlog", upkeep: "One to three hours per kind of event" } },
  { n: 24, was: "A phone on a lead float", verdict: "rewrite", parent: "grows",
    title: "A phone on a lead float: parked until a krewe asks",
    body: B("A phone riding at the front of a parade would give a real position with its age. It is parked until a krewe asks for it; do not plan around an answer. It builds on admin keys, which exist.",
      ["A krewe says yes and a pilot is built, or the idea is dropped for the season"],
      "about ten minutes per krewe per season"),
    row: { milestone: "M4", step: SL, kind: "Outreach", priority: 3, size: "L", who: "Someone else", status: "Backlog", upkeep: "About ten minutes per krewe per season" } },
  { n: 23, was: "Ask cities whether they post", verdict: "rewrite", parent: "grows",
    title: "Ask cities and the transit authority about first aid, lost-child, restrooms and route files",
    body: B("First aid, lost-child, restroom and accessible-viewing locations are shown only where an official source posts them; nothing was found for the Mississippi cities. Ask the cities in all three regions, and ask the transit authority for its route map file and bus changes each January (this absorbs #22). Mobile already posts some help points; those go into the January notices pass (#19), so the asks are not the only path.",
      ["One short email per city or authority, sent", "Anything an official source posts is added with its source and checked date", "Do not plan around answers"],
      "one email per city each January"),
    row: { milestone: "M4", step: SL, kind: "Outreach", priority: 3, size: "S", who: "Developer", status: "Backlog", upkeep: "One email per city each January" } },
  { n: 19, was: "January 2027", verdict: "rewrite", parent: "season",
    title: "January: type the season's closure, bus and tow notices",
    body: B("Each January, read the cities' and the transit authority's pages for the season's closures, bus changes, tow rules and posted help, in all three regions, and type them in as notices. Many sources are read by script now; the rest are by hand. Until typed, last season's notices keep showing, labeled as last season's.",
      ["Notices for the season entered, each with source and checked date", "Pages that could not be read are listed as known gaps", "Mobile's posted help points included"],
      "about 13 city pages plus the New Orleans and Mobile pages each January"),
    row: { milestone: "M2", step: SD, kind: "Data", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2027-01-15", upkeep: "About 13 city pages plus the New Orleans and Mobile pages each January" } },
  { n: 18, was: "Late December", verdict: "rewrite", parent: "season",
    title: "Late December: 2027 date pass",
    body: B("The Coast's season list is usually published in the last week of December. Within 48 hours of it, enter what two separate readings agree on, for all three regions. The weekly bot (Thursdays) is the main path; the TV station lists are read on or after 12-26. The Jefferson Parish pages and the Northshore tourism list are known gaps for automated reads.",
      ["The Coast list read and every date two sources agree on entered", "Each date shows its source and checked date", "Gaps listed, not guessed"],
      "within 48 hours of the Coast list each late December"),
    row: { milestone: "M1", step: SD, kind: "Data", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-31", upkeep: "Within 48 hours of the Coast list each late December" } },
  { n: 17, was: "Deploy the report worker", verdict: "rewrite", parent: "live", blockedBy: ["keys"],
    title: "Corrections from visitors: into the database, read in the admin screen",
    body: B("The \"Something wrong?\" form posts to the backend database, with the same guards as sightings, and the corrections are read in the admin screen. There is no separate inbox repository (this absorbs #9). The form turns on with the first admin key, when someone can read what arrives.",
      ["The form posts to the worker and a report shows in the admin screen with its parade, text and age", "A report can be marked handled", "The privacy line lists what the form sends", "The form's switch in `data/site.json` is set only once a key exists, and a test report from a phone arrives"],
      "reading the corrections, a few minutes a week"),
    row: { milestone: "M1", step: S2, kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "Reading the corrections, a few minutes a week" } },
  { n: 16, was: "Task 9: go-live checklist", verdict: "rewrite", parent: "delivery",
    title: "Go-live gate for the first parade",
    body: B("The first publish and the checks on the built page are done. This is the gate that remains: each item is its own issue or check, and what was checked is written down with the date.",
      ["Real-phone pass (#52)", "Airplane-mode drill on the live address (under Offline packs)", "The update path once on the live address: a data change reaches a phone that saved the page", "The corrections path works (#17) or the form stays off", "What was checked, and when, written down"]),
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "S", who: "Claude", status: "Backlog", target: "2027-01-01", upkeep: "None" } },
  { n: 14, was: "Review the six weak routes", verdict: "rewrite", parent: "dev",
    title: "Review the traced routes on the Coast, route by route",
    body: B("Every Coast route is traced by script and stays unreviewed until the developer checks it in the route preview (`node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`). Start with Moss Point, then Gemini, Nereids and North Bay, then the routes added from earlier years' maps and the parades with no published map (this absorbs #15: a session traces, the developer checks). New Orleans and Mobile routes are checked by script and labeled so.",
      ["Each Coast route is marked developer-reviewed, or a note says what is wrong", "Loop directions confirmed where a route is a loop"],
      "recheck a route when it moves"),
    row: { milestone: "M2", step: S1, kind: "Review", priority: 1, size: "S", who: "Developer", status: "Ready", target: "2027-01-22", upkeep: "Recheck a route when it moves" } },
  { n: 21, was: "Decide: Picayune", verdict: "rewrite", parent: "grows",
    title: "Decide: Picayune (Krewe of the Pearl), in or out?",
    body: B("The reason for leaving Picayune out was the plan to wait for the whole-area expansion, and that has happened. Add it near the Coast as a small entry if its 2027 date can be read from a source; otherwise leave it out for 2027. Stays open until the season ends.",
      ["In or out is decided", "If in, its date and source are entered like any other parade"]),
    row: { milestone: "M4", step: SL, kind: "Decision", priority: 3, size: "XS", who: "Developer", status: "Backlog", upkeep: "None" } },
];

// merge: close with a comment naming the issue it merged into
VERDICTS.push(
  { n: 128, was: "Clear of you about", verdict: "merge", into: 55, reason: "A clock-time idea, parked with the other three." },
  { n: 127, was: "How long will this take us", verdict: "merge", into: 55, reason: "A clock-time idea, parked with the other three." },
  { n: 57, was: "Alarm for your spot", verdict: "merge", into: 55, reason: "A clock-time idea, parked with the other three." },
  { n: 99, was: "Redesign follow-ups", verdict: "merge", into: 52, reason: "The two open boxes (real phone and Safari, print the sign once) moved there; the rest shipped." },
  { n: 22, was: "Ask the transit authority", verdict: "merge", into: 23, reason: "Route files are traced by script now; what is left is detours and bus changes, asked together with the cities." },
  { n: 15, was: "Decide: routes with no published map", verdict: "merge", into: 14, reason: "Decided: a session traces them and the developer checks, in the same review." },
  { n: 9, was: "Private inbox repo", verdict: "merge", into: 17, reason: "Corrections now go into the backend database and are read in the admin screen; no inbox repository." },
);

// close: one-line reason
VERDICTS.push(
  { n: 156, was: "First deploy on the business", verdict: "close", reason: "Done 12-10-26: the page and the backend are live on the business account. What was left moved to the Offline packs drill and the first admin key.", state: "completed" },
  { n: 112, was: "Epic: Season data with next to no hand work", verdict: "close", reason: "All four children are done; the weekly bot and the parsers exist. Follow-ups live in the Season data epic.", state: "completed" },
  { n: 47, was: "Epic: Step 2, backend and sightings", verdict: "close", reason: "All six children are done; the Live protocol v1 epic carries what is next.", state: "completed" },
  { n: 39, was: "Epic: New Orleans and Mobile", verdict: "close", reason: "All seven children are done; the three regions are built. Gaps (routes still in words) are tracked under Season data.", state: "completed" },
  { n: 37, was: "Group: krewes and businesses", verdict: "close", reason: "All four children are done.", state: "completed" },
  { n: 34, was: "Group: picking a spot", verdict: "close", reason: "All three children are done.", state: "completed" },
  { n: 33, was: "Group: comforts on the day", verdict: "close", reason: "The finished ideas shipped; the last one (alarm for your spot) is parked in #55.", state: "completed" },
  { n: 49, was: "Epic: Asking other people", verdict: "close", reason: "Replaced by the Grows next epic; its asks moved there (#23 absorbed #22; #24 is parked).", state: "not_planned" },
  { n: 51, was: "Epic: After the season", verdict: "close", reason: "Replaced by the \"After the season\" milestone and the Grows next epic; its issues moved there.", state: "not_planned" },
  { n: 45, was: "Epic: Step 1, live before the first parade", verdict: "close", reason: "Replaced by the \"Ready for the first parade\" milestone and the new epics; its open issues moved there.", state: "not_planned" },
);

// Epics and groups that close as finished or replaced.
const EPICS_CLOSED = new Set([45, 47, 112, 39, 37, 34, 33, 49, 51]);

// New issues, by epic. `key` is for blocked-by links.
const U = { milestone: "M1", step: SD, priority: 0, who: "Claude", target: "2026-12-14" }; // urgent season-data items
const NEW = [
  // ---- Delivery (target 12-14)
  { key: "deploy", epic: "delivery", title: "Deploy on merge to main, with a smoke test and a rollback", labels: ["go-live", "step-1", "automation"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Ready", target: "2026-12-14", upkeep: "Renew the deploy token if it expires" },
    body: B("Today the page and the backend go out from one computer. Make a merge to main run the checks and the build, deploy the page, apply database migrations, deploy the backend, then test the live address and undo the deploy if the test fails. One run at a time; pull requests from forks never get secrets.",
      ["A merge deploys with no second click", "The smoke test checks that the live version equals the commit, the health path, one live read and the security headers", "A failed smoke test rolls back both page and backend and opens an issue", "Actions are pinned by commit"],
      "renew the deploy token if it expires") },
  { key: "assets", epic: "delivery", title: "Map files as release assets, and the map library at a pinned version", labels: ["go-live", "step-1"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "M", who: "Claude", status: "Ready", target: "2026-12-14", upkeep: "Re-cut the map per region each year (a script, about 15 minutes)" },
    body: B("The map files and the map library are not in the repository, so only one computer can build the full page. Put the map files in a release on this public repository and fetch them by SHA-256; fetch the map library from the npm registry at its pinned version and hash. Neither is committed.",
      ["A clean checkout builds the full page in CI, map included", "A wrong hash fails the build", "`site/map/README.md` says how a new cut is published"],
      "re-cut the map per region each year (a script, about 15 minutes)") },
  { key: "flags", epic: "delivery", title: "Feature flags: off on the live page, on in previews", labels: ["step-1"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-14", upkeep: "None" },
    body: B("Bigger work (events, year-round, anything not ready for visitors) has to merge and ship dark. A named list of flags in the build config, each off on the live page and on in previews; a device with an admin key can turn a flag on for itself.",
      ["Flags are declared in one place", "CI builds and tests once with every flag on and once with every flag off", "A device with an admin key can switch one on for itself"]) },
  { key: "previews", epic: "delivery", title: "A page preview for every pull request", labels: ["step-1"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-14", upkeep: "None" },
    body: B("So a pull request can be opened on a real phone before it merges, each one gets a preview address posted on it. Pull requests from forks never get secrets or deploys.",
      ["A preview address is posted on each pull request from the repository", "Flags are on in the preview", "A fork's pull request gets no preview and no secrets"]) },
  { key: "drift", epic: "delivery", title: "Drift and uptime checks that each keep one issue", labels: ["step-1", "automation"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-14", upkeep: "None" },
    body: B("Live must equal main, and a failure must be seen. A scheduled check opens or updates one issue when the live version and main differ; a free uptime check every 30 minutes does the same when the page or the backend does not answer.",
      ["The drift check runs on a schedule and keeps one issue", "The uptime check covers the page and the health path", "Both close their issue when things are right again"]) },
  { key: "runbook", epic: "delivery", title: "Runbook, a restore drill and numbered database migrations", labels: ["step-1", "documentation"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-14", upkeep: "None" },
    body: B("Write `docs/runbook.md`: pause live intake, roll back, post a status, revoke a key, restore the database. Do one restore on a scratch database. Move the database to numbered migrations; test adopting them on a scratch database first, since the adoption step has not been tried.",
      ["The runbook covers the five tasks above", "A restore from an export is proved on a scratch database", "Migrations are numbered and applied by the deploy"]) },

  // ---- Events with runs (target 12-19)
  { key: "model", epic: "events", title: "Series and occurrences: the data model, its migration and a before-and-after comparison", labels: ["step-1", "data"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "XL", who: "Claude", status: "Ready", target: "2026-12-19", upkeep: "None" },
    body: B("A parade becomes a series with a permanent id, former ids, a kind, a shape and dated occurrences with a status, per region. One data file per region is the source of truth, and the text patcher goes. A script migrates the data, and a comparison of every computed date, label, calendar file and screen for every parade, before and after, must be empty or the change does not merge.",
      ["The migration script and the comparison are in the repository", "The comparison is empty for all parades", "A slim form of the comparison stays in CI"]) },
  { key: "occ", epic: "events", title: "One occurrences module for the page and the backend", labels: ["step-1", "data"], blockedBy: ["model"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Backlog", target: "2026-12-19", upkeep: "None" },
    body: B("One module answers \"when is it\": the occurrences of a series in a season, the season of a date, and today. The page, calendar files, share links and the backend all read it, and the 23 direct reads of the years table go through it. The backend then computes dates itself, so Expected and moved dates are accepted (today it refuses sightings on every Expected date).",
      ["No code outside the module reads the years table", "The backend accepts sightings on Expected and moved dates", "A test covers each occurrence status"]) },
  { key: "status", epic: "events", title: "Occurrence status and the status layer on the page", labels: ["step-1", "data"], blockedBy: ["occ"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-19", upkeep: "None" },
    body: B("An occurrence is confirmed, reported, cancelled, moved (with where it moved from), postponed or not held. The page keeps its two labels (Confirmed, Expected) and shows a same-day status on top, with its source and age, never editing the dated record; git gets the change at the next pull request. The backend's side of posting a status is under Live protocol v1.",
      ["All six statuses render, each with a test", "A same-day status shows with its source and age and does not change the record", "One checked date is shown, as now"]) },
  { key: "resume", epic: "events", title: "Refresh on resume: today, the season and its rows stay right", labels: ["step-1"], blockedBy: ["occ"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-19", upkeep: "None" },
    body: B("A phone left open overnight must not show yesterday as today. The page recomputes today, the season and its rows when it resumes, every 15 minutes while visible and at midnight, and rechecks for a new version.",
      ["A test moves the clock across midnight and the screen follows", "Resuming from the background refreshes the rows", "A new version is noticed without a reload"]) },
  { key: "history", epic: "events", title: "Keep route versions from now on", labels: ["step-1", "routes"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "S", who: "Claude", status: "Backlog", target: "2026-12-19", upkeep: "None" },
    body: B("Routes barely change, but when one does the old line should not be lost. A changed route moves the old line to `data/routes/history/`, and seasons are never overwritten. Each season can name its own route version and order (Mobile's letters and New Orleans's order change each year).",
      ["Retracing a changed route keeps the old line in history", "A season can point at a route version", "A test covers a route that changes"]) },

  // ---- Offline packs (target 12-24)
  { key: "packs", epic: "offline", title: "Packs and atomic, hash-checked installs", labels: ["step-1"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Ready", target: "2026-12-24", upkeep: "None" },
    body: B("A pack is a named set of files with hashes and sizes in the build manifest: core, a region's data, one route group's map, the map code, admin. An install covers everything the phone has saved, is checked by hash, and switches on at the next cold start, so a data update can never leave a phone with less than before. The page shows the date of the list it is showing.",
      ["A data update shipped while a phone is offline leaves its saved region intact", "A failed or partial install changes nothing", "The date of the shown list is on screen"]) },
  { key: "maps", epic: "offline", title: "Maps per route group, saved when a parade is opened", labels: ["step-1"], blockedBy: ["packs"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Backlog", target: "2026-12-24", upkeep: "None" },
    body: B("Picking New Orleans silently downloads 16.8 MB today. Picking a region should save its data only (about 100 to 130 KB); opening a parade saves its map and says the size. Add Save my day and a Saved on this phone list with a Remove button. A region reached by a link is shown for that visit and changes nothing. Compare zoom 14 with 15 in a browser before locking the map detail.",
      ["No region download over 1 MB happens without a tap", "Opening a parade saves its map and states the size", "Saved on this phone lists everything with Remove", "The zoom 14 versus 15 choice is made on a phone and written down"]) },
  { key: "ready", epic: "offline", title: "Ready check per parade: Ready, Not saved, Saving, At risk, Cannot save, Stale", labels: ["step-1"], blockedBy: ["packs"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "M", who: "Claude", status: "Backlog", target: "2026-12-24", upkeep: "None" },
    body: B("\"Works with no signal\" has to be something a person can see. A check per parade reads every file the parade needs from the cache only, checks the hashes, and stamps the time. It shows on the parade, day and Today screens.",
      ["All six states render", "The check reads from the cache only, never the network", "The result shows the time it was run"]) },
  { key: "invite", epic: "offline", title: "Keep storage, and install invites for iPhone and Android", labels: ["step-1"], blockedBy: ["packs"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-24", upkeep: "None" },
    body: B("Safari clears sites unvisited for seven days and Android cannot install the page today. After the first save, ask the browser to keep the storage and show the answer. Invite an install: the iPhone steps, Android's install prompt (needs PNG and maskable icons), at most every 14 days and three times. Detect in-app browsers (Facebook, Instagram) and say to open Safari or Chrome.",
      ["Storage is requested after the first save and the answer is shown", "Android shows an install prompt and the page installs", "The invite follows the 14-day, three-time limit", "An in-app browser is told what to do"]) },
  { key: "drillci", epic: "offline", title: "Offline drill in CI on every pull request", labels: ["step-1"], blockedBy: ["packs"],
    row: { milestone: "M1", step: S1, kind: "Build", priority: 0, size: "M", who: "Claude", status: "Backlog", target: "2026-12-24", upkeep: "None" },
    body: B("Save a parade, ship a data change, go offline, kill the page, reopen it. The same drill runs in CI on every pull request, and the phone can run the same check and show the result with its time. The build also fails when a route's box leaves its map pack.",
      ["The drill runs in CI and fails the pull request when it breaks", "The route-on-map check fails the build when a route leaves its map", "The phone shows the drill result with its time"]) },
  { key: "drillphone", epic: "offline", title: "Airplane-mode drill on a real phone", labels: ["step-1", "review"], blockedBy: ["ready"],
    row: { milestone: "M1", step: S1, kind: "Review", priority: 0, size: "S", who: "Developer", status: "Backlog", target: "2026-12-24", upkeep: "None" },
    body: B("On an iPhone, as a browser tab and from the home screen: save a parade, turn on airplane mode, close the page and reopen it, and open the parade, its map and the day page. Android stays unverified until someone has a device.",
      ["The drill passes as a tab", "The drill passes from the home screen", "What was tried and the result are noted here"]) },

  // ---- Live protocol v1 (target 12-30)
  { key: "read", epic: "live", title: "A versioned live read with an edge cache and slower polling", labels: ["step-2"],
    row: { milestone: "M1", step: S2, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
    body: B("Put the backend under `/v1` (old paths keep answering until June 2027). One read, `GET /v1/live`, returns pooled sightings, parking, status and the poll interval, cached for 20 seconds at the edge. The page polls every 90 to 120 seconds, only near roll time, and backs off when there is nothing. Over quota, the page says live reports are resting and everything else keeps working.",
      ["`GET /v1/live` is served from the edge cache", "Old paths still answer", "Polling is limited to near roll time and backs off when empty", "Over quota, a plain message shows and the rest of the page works"]) },
  { key: "gates", epic: "live", title: "Server gates and pooled readings", labels: ["step-2"], blockedBy: ["read"],
    row: { milestone: "M1", step: S2, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
    body: B("Today the backend trusts any report and the newest beats a crowd. Add checks: route length per group, the start window, the end never ahead of the front, caps per event, the daily cap as one counter row, parking filtered by distance. Pool the rest: the largest recent cluster and its median, never backwards; one report shows as one report, muted; age bands; loops read \"on this stretch\"; parking needs two reports. Nothing new is stored about senders.",
      ["A test for each gate and each pooled state", "One report shows as one report", "Nothing about senders is stored beyond today's fields"]) },
  { key: "keys", epic: "live", title: "Scoped keys, status from a keyed hand, and a kill switch per event", labels: ["step-2", "admin"], blockedBy: ["read"],
    row: { milestone: "M1", step: S2, kind: "Build", priority: 0, size: "L", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
    body: B("Keys become scoped and expiring, with capabilities such as `live:post`, `live:status`, `live:hide`, `reports:read` and notes. A keyed hand can post a status (rolled, delayed, cancelled, moved, ended) that shows as its own banner with its source and age, and can switch live readings off for one event.",
      ["Capabilities are checked on the server for each action", "A posted status shows as a banner with source and age", "The kill switch hides live readings for one event within a minute", "Revoking a key works"]) },
  { key: "late", epic: "live", title: "Sightings sent late from no signal: queued with their real age", labels: ["step-2"], blockedBy: ["read"],
    row: { milestone: "M1", step: S2, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
    body: B("A sighting made with no signal should not be lost or look fresh when it arrives. Queue it on the phone and send it within 20 minutes with its real age; after that, keep it on the phone only.",
      ["A queued sighting is sent with its real age", "After 20 minutes it is not sent", "The phone says what happened to it"]) },
  { key: "logs", epic: "live", title: "Error-only logs, a health path and a generated privacy line", labels: ["step-2"],
    row: { milestone: "M1", step: S2, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
    body: B("Failures should be seen without recording visitors. Log errors only, with no address and no request body. Add a health path the uptime check can call. Generate the About page's privacy line from the backend's validators, so what leaves the phone is exactly what About says (readings kept \"within about a day\").",
      ["Logs hold errors only, no address and no body", "The health path answers", "CI fails when a field is sent that the privacy line does not list"]) },
  { key: "photos", epic: "live", title: "Admin photos: capped near 300 KB, deleted after each pull", labels: ["step-2", "admin"], blockedBy: ["keys"],
    row: { milestone: "M1", step: S2, kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2026-12-30", upkeep: "None" },
    body: B("Photos from QA notes are redrawn on the phone and should stay small. Cap them near 300 KB and delete each one from the database once the pull script has taken it.",
      ["A photo over the cap is refused or shrunk", "A photo is deleted after the pull script reads it"]) },

  // ---- Addresses and pages (target 01-08)
  { key: "ids", epic: "addresses", title: "Permanent parade ids and a ledger of every id ever published", labels: ["enhancement"],
    row: { milestone: "M2", step: undefined, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
    body: B("An address must never break. Ids never change, former ids still resolve, and a retired parade keeps its page. A ledger records every id ever published, and CI fails when one stops resolving.",
      ["The ledger exists and is generated", "CI fails when a ledger id does not resolve", "A renamed parade's old id lands on the new page"]) },
  { key: "pages", epic: "addresses", title: "A real page per parade, with previews and event data", labels: ["enhancement"], blockedBy: ["ids", "occ"],
    row: { milestone: "M2", step: undefined, kind: "Build", priority: 1, size: "L", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
    body: B("Write a real page at `/p/<id>/` at build time from the same pure views: title, description, preview image, event data with its status, and the canonical address. The app takes over once loaded, and every `#/p/<id>` link keeps working. Shares and the window sign's QR code move to the new form, with a shared spot after the `#` so no server sees it. Add a sitemap and a preview image per region and per parade.",
      ["A built page for each parade shows well when shared", "Old hash links still work", "The sitemap and preview images are built with the site"]) },
  { key: "feed", epic: "addresses", title: "Public feed v1 and a calendar feed", labels: ["enhancement"], blockedBy: ["ids"],
    row: { milestone: "M2", step: undefined, kind: "Build", priority: 2, size: "M", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
    body: B("A feed a program can read, apart from the phone's own data: regions, events, routes and closures, and a calendar it can subscribe to. It has a schema and an attribution line in every file. The phone's own data paths are declared internal.",
      ["The feed and the calendar feed are published with each deploy", "A schema describes the files", "Each file carries its attribution"]) },
  { key: "facts", epic: "addresses", title: "About and the README built from one facts file", labels: ["documentation"],
    row: { milestone: "M2", step: undefined, kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
    body: B("Public numbers must be true. Generate the figures in About and the README at build from one facts file. About gains a line saying it is made by Birch Design Lab, a link to the source, and a plain line that it is free, with no ads and no accounts; the wording may change.",
      ["Figures in About and the README come from the facts file", "CI fails when a figure drifts", "About carries the maker line, the source link and the free line"]) },

  // ---- Season data: the urgent three (12-14), then the rest
  { key: "fixtures", epic: "season", title: "Tests on fixtures, not on this week's data", labels: ["data", "chore"],
    row: { ...rowOf(U), kind: "Chore", size: "M", status: "Ready", upkeep: "None" },
    body: B("The weekly bot's first run is due 12-17, and it fails its own tests on the first real change because the tests pin live counts. Move the tests to fixtures under `tests/fixtures/`, and keep one \"real data passes the checker\" test with no counts in it.",
      ["No test pins a count that changes with the season's data", "Fixtures cover the checker's rules", "A data change like the bot's passes the tests"]) },
  { key: "parsers", epic: "season", title: "Point the three source parsers at their 2027 pages", labels: ["data"],
    row: { ...rowOf(U), kind: "Data", size: "S", status: "Ready", upkeep: "Check the addresses each season" },
    body: B("Three parsers still read 2026 pages, so they find nothing new for 2027. Point them at the 2027 pages and rerun the parse and the agreement rules.",
      ["Each parser reads its 2027 page", "The source-health line shows each parser's count", "The addresses to check each season are listed beside the parser"],
      "check the addresses each season") },
  { key: "recut", epic: "season", title: "Recut the Coast map for all 22 routes, with a build check that each route sits on its map", labels: ["data", "routes"],
    row: { ...rowOf(U), kind: "Data", size: "M", status: "Ready", upkeep: "Re-cut when a route moves out of its band" },
    body: B("Gautier, Lizana and Moss Point draw on a blank map because they sit outside the first cut. Recut the Coast map band to cover all 22 routes (the street data download was approved for this), and make the build fail when a route's box leaves its map.",
      ["Every Coast route shows on its map", "The build fails when a route box is outside its map", "The new cut is published with the map files"],
      "re-cut when a route moves out of its band") },
  { key: "botpr", epic: "season", title: "Bot opens a pull request only on real changes, and holds near-duplicate names", labels: ["data", "automation"],
    row: { milestone: "M1", step: SD, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2026-12-17", upkeep: "Reading the bot's pull request each Thursday" },
    body: B("The weekly bot should say nothing when nothing changed, and should not offer a duplicate: a dry run listed a parade already in the data under a slightly different name as new. A name close to an existing parade is held for a person instead of offered.",
      ["No pull request opens when the data would not change", "A near-duplicate name is held, with the match shown", "A test covers both"],
      "reading the bot's pull request each Thursday") },
  { key: "health", epic: "season", title: "Source health line, and a finder for each season's new pages", labels: ["data", "source-watch"],
    row: { milestone: "M2", step: SD, kind: "Build", priority: 1, size: "M", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "Reading the line weekly in season" },
    body: B("A source that silently stops being read is the main risk to the data. Show a line per source: how many parades it gave, its newest season, and the change since the last run, and be loud in season when a parser reads nothing. Add a finder that proposes each season's new pages.",
      ["Each source has a health line in the bot's pull request or issue", "A parser that reads nothing in season is flagged loudly", "The finder lists candidate pages for a new season"],
      "reading the line weekly in season") },
  { key: "echo", epic: "season", title: "Echo test and a check-data rule for sites that only project dates", labels: ["data"],
    row: { milestone: "M2", step: SD, kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
    body: B("A tourism list that repeats a date the page computed is no new evidence. Add an echo test so such a list adds no confirmation, while its names and times are kept. Add a `check-data` rule for the one site that projects dates: its dates are never used, its route words are allowed.",
      ["A repeated computed date does not raise a date to Confirmed", "The checker rejects a date sourced only from the projection site"]) },
  { key: "checklist", epic: "season", title: "Move the yearly season checklist into the tracked docs", labels: ["data", "documentation"],
    row: { milestone: "M2", step: SD, kind: "Chore", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-01-08", upkeep: "None" },
    body: B("The checklist of what to recheck each season (dates, closures and buses, posted rules and help, routes, sources that cannot be read by script) lives only on one computer. Put a version without names in `docs/` so a contributor can run the season.",
      ["`docs/` holds the checklist, region by region", "Known gaps (routes still in words, pages that refuse automated reads) are listed"],
      "the checklist is the yearly work, about a day") },

  // ---- Code health
  { key: "dead", epic: "code", title: "Remove dead code and unused exports; share geometry and date constants", labels: ["chore"],
    row: { milestone: "M2", step: SO, kind: "Chore", priority: 2, size: "M", who: "Claude", status: "Backlog", target: "2027-01-22", upkeep: "None" },
    body: B("After the structures land, sweep out what nothing uses and gather the copies of the same geometry and date constants into one place each.",
      ["No unused export remains (a check lists them)", "Geometry and date constants have one home each", "Tests still pass with an empty before-and-after comparison"]) },
  { key: "libsplit", epic: "code", title: "Split `lib/` into browser, node and shared folders", labels: ["chore"],
    row: { milestone: "M2", step: SO, kind: "Chore", priority: 2, size: "L", who: "Claude", status: "Backlog", target: "2027-01-22", upkeep: "None" },
    body: B("`lib/` mixes code that runs on the phone, in scripts and in both. Split it by where it runs. This removes the two lists that are kept by hand today, and the two large files (`site/app.mjs`, `lib/views.mjs`) split along the same lines.",
      ["Each file sits in the folder for where it runs", "The two hand-kept lists are gone", "The offline core stays under its budget"]) },
  { key: "scripts", epic: "code", title: "File finished one-off scripts under `scripts/done/` with an index", labels: ["chore"],
    row: { milestone: "M2", step: SO, kind: "Chore", priority: 3, size: "S", who: "Claude", status: "Backlog", target: "2027-01-22", upkeep: "None" },
    body: B("Finished one-off scripts stay in the repository as a record, but should not crowd the live tools. Move them to `scripts/done/<kind>/` with an index saying what each did and when.",
      ["Finished one-offs are under `scripts/done/<kind>/`", "An index lists each with its date and purpose", "`scripts/README.md` points to the index"]) },
  { key: "comments", epic: "code", title: "Short comments rule, and a browser tour in place of source-grep tests", labels: ["chore"],
    row: { milestone: "M2", step: SO, kind: "Chore", priority: 3, size: "M", who: "Claude", status: "Backlog", target: "2027-01-22", upkeep: "None" },
    body: B("Comments earn their place: say why, never what, and keep to one line unless a trap needs more. Put that rule in `CONTRIBUTING.md` and apply it. Replace the tests that read source text with a browser tour that drives the page.",
      ["The rule is in `CONTRIBUTING.md` and applied across the code", "A browser tour covers the screens the source-grep tests guarded", "The source-grep tests are gone"]) },

  // ---- Grows next
  { key: "myblock", epic: "grows", title: "My block's season: every date a route passes near a saved spot", labels: ["enhancement", "step-3"],
    row: { milestone: "M3", step: S3, kind: "Build", priority: 2, size: "M", who: "Claude", status: "Backlog", target: "2027-02-09", upkeep: "None" },
    body: B("Save a spot and get every date a route passes near it, with posted closure and tow times, as a list and as a calendar file. It serves the people a parade happens to. Nothing leaves the phone.",
      ["A saved spot lists the routes and dates near it", "Closure and tow times show with their source", "The calendar file imports in a phone's calendar", "The spot never leaves the phone"]) },
  { key: "broadside", epic: "grows", title: "Printed broadside: one page per town per season", labels: ["enhancement", "step-3"],
    row: { milestone: "M3", step: S3, kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-02-09", upkeep: "None" },
    body: B("One printable page per town per season with a QR code and the checked date shown large, for a bulletin board or a shop window.",
      ["A page per town prints on one sheet", "The QR code opens that town", "The checked date is large and the page says to check the source on the day"]) },
  { key: "rain", epic: "grows", title: "Rain at roll time: the forecast at the start corner", labels: ["enhancement", "step-3"],
    row: { milestone: "M3", step: S3, kind: "Build", priority: 2, size: "S", who: "Claude", status: "Backlog", target: "2027-02-09", upkeep: "None" },
    body: B("Show the National Weather Service forecast at a parade's start corner for its roll time, with its source and when it was fetched. The request carries the corner, not the visitor.",
      ["The forecast shows with its source and fetch time", "The request names the corner only", "With no signal the page says the forecast is not available"]) },
  { key: "near", epic: "grows", title: "Near here, these dates: a link or QR code for a hotel desk", labels: ["enhancement"],
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "S", who: "Claude", status: "Backlog", upkeep: "None" },
    body: B("A link or QR code that opens the parades near a given address, for a hotel desk or a rental listing to hand out.",
      ["A link opens the nearby parades for an address", "A printable QR code is offered"]) },
  { key: "changed", epic: "grows", title: "What changed this year, and a weekend block a site can embed", labels: ["enhancement"],
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "M", who: "Claude", status: "Backlog", upkeep: "None" },
    body: B("A page that says what changed since last season: new parades, moved dates, changed routes. And a small weekend block another site can embed, linking back.",
      ["The changed-since-last-season page builds from the data", "An embeddable weekend block works on a plain page"]) },
  { key: "display", epic: "grows", title: "Display mode for a TV in a bar or lobby", labels: ["enhancement"],
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "S", who: "Claude", status: "Backlog", upkeep: "None" },
    body: B("A full-screen view of today's and tomorrow's parades for a TV in a bar or a lobby. It refreshes by itself and has no controls to touch.",
      ["The view fills a TV and needs no interaction", "It refreshes by itself and says when it last did"]) },
  { key: "push", epic: "grows", title: "Cancel and move alerts by push, opt-in per parade", labels: ["enhancement"],
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "L", who: "Claude", status: "Backlog", upkeep: "None" },
    body: B("Tell someone when a parade they chose is cancelled or moved. It stores a push address, so it needs the developer's yes and a new line in the privacy statement, and its sending limits are unchecked.",
      ["The developer says yes, with the privacy line agreed", "Opt-in is per parade and easy to undo", "A cancel or move reaches a test phone"]) },
  { key: "reportcard", epic: "grows", title: "Season report card and a dataset release", labels: ["enhancement"],
    row: { milestone: "M4", step: SL, kind: "Build", priority: 3, size: "S", who: "Claude", status: "Backlog", upkeep: "About 30 minutes after each season" },
    body: B("After Fat Tuesday, publish what the season looked like (how many dates were right, what changed, what the guide missed) and release the season's data as a dataset with its schema.",
      ["The report card is published", "The dataset is released with its schema and attribution"],
      "about 30 minutes after each season") },

  // ---- Developer's list
  { key: "settings", epic: "dev", title: "Account settings by hand: deploy token, HTTPS, rate limit, Actions permission, two-factor, auto-renew", labels: ["go-live", "step-1", "chore"],
    row: { milestone: "M1", step: S1, kind: "Chore", priority: 0, size: "S", who: "Developer", status: "Ready", target: "2026-12-14", upkeep: "Check the domain's auto-renew each year" },
    body: B("Settings only the developer can change, some of which the delivery work needs. Each is a few minutes.",
      ["A scoped deploy token is stored as a repository secret", "Always Use HTTPS and HSTS are on for the domain", "The one free rate-limit rule is on the api host", "\"Allow GitHub Actions to create and approve pull requests\" is on, for the weekly bot", "Two-factor is on for every account involved, and the domain's auto-renew is on"],
      "check the domain's auto-renew each year") },
  { key: "backup", epic: "dev", title: "Back up what only one computer holds", labels: ["chore"],
    row: { milestone: "M1", step: S1, kind: "Chore", priority: 1, size: "S", who: "Developer", status: "Ready", target: "2026-12-20", upkeep: "Repeat the backup each season" },
    body: B("The private notes, rulings and plans, and the downloaded street files and map cuts, exist on one computer. Back them up somewhere else, and write a manifest of the downloaded files (name, size, source, date) so they can be fetched again.",
      ["The private notes folder is copied somewhere off this computer", "A manifest lists the downloaded street and map files with their sources"],
      "repeat the backup each season") },
  { key: "social", epic: "dev", title: "Upload the three-region social preview in the repository settings", labels: ["chore"],
    row: { milestone: "M1", step: S1, kind: "Chore", priority: 2, size: "XS", who: "Developer", status: "Ready", target: "2026-12-27", upkeep: "None" },
    body: B("The picture was built for the Coast and then redrawn for three regions (#93 made the first one). The picture is uploaded by hand: Settings, General, Social preview. Run `node scripts/build-social-preview.mjs` for the current image first.",
      ["The current image is uploaded", "A shared link to the repository shows it"]) },
  { key: "firstkey", epic: "152", title: "Make the first admin key", labels: ["admin", "step-2"], blockedBy: ["keys", "gates"],
    row: { milestone: "M1", step: S2, kind: "Chore", priority: 1, size: "XS", who: "Developer", status: "Backlog", target: "2027-01-01", upkeep: "None" },
    body: B("The first device key is made after the live protocol work lands, so it is born with scopes and an expiry. It lets the developer's phone post status from anywhere (a rain-out, a move), read corrections, and do QA notes if that changes. Turn the corrections form on at the same time (#17).",
      ["The key is made with `scripts/admin/new-key.mjs` and its scopes and expiry noted", "A status post from the phone shows on the page", "The corrections form is switched on"]) },
];

function rowOf(u) { return { milestone: u.milestone, step: u.step, priority: u.priority, who: u.who, target: u.target }; }

// ---- text rules (the repo is public) ---------------------------------------------------------

const DASH = String.fromCharCode(8212);
const lint = (where, text) => {
  const bad = [];
  if (text.includes(DASH)) bad.push("em dash");
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)) bad.push("email address");
  if (/\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.test(text)) bad.push("phone number");
  if (/(^|[^\w])[A-Za-z]:[\\/](?!\/)/.test(text) || /\/Users\//.test(text)) bad.push("local path");
  if (/private\//i.test(text) || /planning notes/i.test(text)) bad.push("pointer to private notes");
  if (WORDS.some((re) => re.test(text))) bad.push("word list");
  return bad.map((b) => `${where}: ${b}`);
};

// ---- helpers for running ---------------------------------------------------------------------

const done = [];
let planned = 0;
const change = (desc, fn) => {
  if (!APPLY) { planned++; log(`    PLAN ${desc}`); return null; }
  log(`    DO   ${desc}`);
  try { const r = fn(); done.push(desc); return r; } catch (e) {
    log(`\nFAILED: ${desc}\n${String(e.stderr ?? e.message).slice(0, 600)}`);
    log(`\nDone before the failure (${done.length}):\n${done.map((d) => `  - ${d}`).join("\n") || "  (nothing)"}`);
    process.exit(1);
  }
};
const norm = (s) => (s ?? "").replace(/\r\n/g, "\n").trim();
const indent = (s, n = 8) => s.split("\n").map((l) => " ".repeat(n) + l).join("\n");

// ---- read state (read-only) ------------------------------------------------------------------

const login = run(["api", "user", "-q", ".login"]);
log(`mode: ${APPLY ? "APPLY" : "dry run (nothing is written)"}   gh account: ${login}`);
if (login !== LOGIN) {
  if (APPLY) { console.error(`signed in as ${login}, not ${LOGIN}; stopping before any write`); process.exit(1); }
  log(`WARNING: --apply would stop here: signed in as ${login}, not ${LOGIN}`);
}

const issues = pages(`repos/${REPO}/issues?state=all`).filter((i) => !i.pull_request);
const byNum = new Map(issues.map((i) => [i.number, i]));
const byTitle = new Map();
for (const i of issues) if (!byTitle.has(i.title)) byTitle.set(i.title, i);
const liveMs = pages(`repos/${REPO}/milestones?state=all`);
const liveLabels = new Set(pages(`repos/${REPO}/labels`).map((l) => l.name));

const projQ = `query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id fields(first:50){nodes{... on ProjectV2FieldCommon{id name dataType} ... on ProjectV2SingleSelectField{options{id name}}}}}}}`;
const proj = gql(projQ, { o: PROJECT_OWNER, n: PROJECT_NUMBER }).user.projectV2;
const field = (n) => proj.fields.nodes.find((f) => f.name === n);
const itemsQ = `query($o:String!,$n:Int!,$c:String){user(login:$o){projectV2(number:$n){items(first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{id content{... on Issue{number}} fieldValues(first:30){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldDateValue{date field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{name}}}}}}}}}}`;
const items = new Map(); // issue number -> { id, v: { Status, Step, ... } }
for (let cursor = null; ;) {
  const page = gql(itemsQ, { o: PROJECT_OWNER, n: PROJECT_NUMBER, c: cursor }).user.projectV2.items;
  for (const it of page.nodes) {
    if (!it.content?.number) continue;
    const v = {};
    for (const fv of it.fieldValues.nodes) {
      const name = fv.field?.name;
      if (!name || name === "Title") continue;
      v[name] = fv.name ?? fv.date ?? fv.text;
    }
    items.set(it.content.number, { id: it.id, v });
  }
  if (!page.pageInfo.hasNextPage) break;
  cursor = page.pageInfo.endCursor;
}

// ---- check the plan against what is there -----------------------------------------------------

const problems = [];
const epicTexts = Object.entries(EPICS).flatMap(([k, e]) => [[`epic ${k} title`, e.title], [`epic ${k} body`, e.body]]);
const texts = [
  ...Object.values(MILESTONES).map((m) => [`milestone ${m.title}`, `${m.title}\n${m.description}`]),
  ...epicTexts,
  ...VERDICTS.flatMap((v) => [[`#${v.n} title`, v.title ?? ""], [`#${v.n} body`, v.body ?? ""], [`#${v.n} reason`, v.reason ?? ""]]),
  ...NEW.flatMap((n) => [[`new ${n.key} title`, n.title], [`new ${n.key} body`, n.body]]),
];
for (const [where, text] of texts) problems.push(...lint(where, text));

const opt = (fname) => new Set(field(fname).options.map((o) => o.name));
const rows = [
  ...Object.entries(EPICS).map(([k, e]) => [`epic ${k}`, e.row]),
  ...VERDICTS.filter((v) => v.row).map((v) => [`#${v.n}`, v.row]),
  ...NEW.map((n) => [`new ${n.key}`, n.row]),
];
for (const [where, r] of rows) {
  if (!MILESTONES[r.milestone]) problems.push(`${where}: milestone ${r.milestone}`);
  if (r.step !== undefined && !opt("Step").has(r.step)) problems.push(`${where}: Step option ${r.step}`);
  if (!opt("Kind").has(r.kind)) problems.push(`${where}: Kind ${r.kind}`);
  if (!opt("Size").has(r.size)) problems.push(`${where}: Size ${r.size}`);
  if (!opt("Who").has(r.who)) problems.push(`${where}: Who ${r.who}`);
  if (!opt("Status").has(r.status)) problems.push(`${where}: Status ${r.status}`);
  if (!P[r.priority]) problems.push(`${where}: priority ${r.priority}`);
}
const titles = [...Object.values(EPICS).map((e) => e.title), ...VERDICTS.filter((v) => v.title).map((v) => v.title), ...NEW.map((n) => n.title)];
for (const t of titles) if (titles.filter((x) => x === t).length > 1) problems.push(`duplicate planned title: ${t}`);
for (const n of NEW) for (const l of n.labels) if (!liveLabels.has(l)) problems.push(`new ${n.key}: no label ${l}`);
for (const e of Object.values(EPICS)) for (const l of e.labels ?? []) if (!liveLabels.has(l)) problems.push(`epic ${e.title}: no label ${l}`);
const newKeys = new Set(NEW.map((n) => n.key));
for (const v of VERDICTS) {
  if (v.parent && !EPICS[v.parent]) problems.push(`#${v.n}: parent ${v.parent}`);
  for (const b of v.blockedBy ?? []) if (typeof b === "string" && !newKeys.has(b)) problems.push(`#${v.n}: blocked-by key ${b}`);
}
for (const n of NEW) {
  if (!EPICS[n.epic] && !byNum.has(Number(n.epic))) problems.push(`new ${n.key}: epic ${n.epic}`);
  for (const b of n.blockedBy ?? []) if (!newKeys.has(b)) problems.push(`new ${n.key}: blocked-by key ${b}`);
}
for (const v of VERDICTS) {
  const live = byNum.get(v.n);
  if (!live) { problems.push(`#${v.n}: no such issue`); continue; }
  const titleOk = live.title.startsWith(v.was) || live.title === v.title || (v.epic && live.title === EPICS[v.epic].title);
  if (!titleOk) problems.push(`#${v.n}: title is "${live.title}", expected it to start with "${v.was}"`);
}
const verdictNums = new Set(VERDICTS.map((v) => v.n));
const openNow = issues.filter((i) => i.state === "open").map((i) => i.number);
const ownTitles = new Set(titles); // issues an earlier run of this script made
for (const n of openNow.filter((x) => !verdictNums.has(x) && !ownTitles.has(byNum.get(x).title))) problems.push(`#${n} is open and has no verdict: ${byNum.get(n).title}`);
if (VERDICTS.length !== 41) problems.push(`expected 41 verdicts, have ${VERDICTS.length}`);
if (problems.length) {
  log("\nPROBLEMS (nothing was written):\n" + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
log(`checked: ${VERDICTS.length} verdicts cover every open issue; ${titles.length} planned titles are unique; text rules pass${WORDS.length ? " (word list included)" : " (no word list given)"}`);

// ---- project writes ---------------------------------------------------------------------------

const ensureItem = (n) => {
  if (items.has(n)) return items.get(n);
  const c = byNum.get(n).node_id;
  let id;
  try {
    id = gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`, { p: proj.id, c }).addProjectV2ItemById.item.id;
  } catch {
    // The board's own auto-add can get there first; then the item is looked up instead.
    const found = gql(`query($c:ID!){node(id:$c){... on Issue{projectItems(first:20){nodes{id project{id}}}}}}`, { c }).node.projectItems.nodes.find((i) => i.project.id === proj.id);
    if (!found) throw new Error(`#${n} could not be added to the board or found on it`);
    id = found.id;
  }
  items.set(n, { id, v: {} });
  return items.get(n);
};
const setField = (item, fname, value) => {
  const f = field(fname);
  if (fname === "Target") gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:Date!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{date:$v}}){clientMutationId}}`, { p: proj.id, i: item.id, f: f.id, v: value });
  else if (fname === "Yearly upkeep") gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{text:$v}}){clientMutationId}}`, { p: proj.id, i: item.id, f: f.id, v: value });
  else {
    const o = f.options.find((x) => x.name === value);
    gql(`mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$v}}){clientMutationId}}`, { p: proj.id, i: item.id, f: f.id, v: o.id });
  }
  item.v[fname] = value;
};
const wanted = (r) => ({ Status: r.status, Step: r.step, Kind: r.kind, Priority: P[r.priority], Size: r.size, Who: r.who, Target: r.target, "Yearly upkeep": r.upkeep });
const setFields = (n, r) => {
  const cur = n ? items.get(n)?.v ?? {} : {};
  const diffs = Object.entries(wanted(r)).filter(([k, v]) => v !== undefined && cur[k] !== v);
  if (!diffs.length) return;
  change(`board fields ${n ? `#${n}` : "(new)"}: ${diffs.map(([k, v]) => `${k}=${v}`).join(", ")}`, () => {
    const item = ensureItem(n);
    for (const [k, v] of diffs) setField(item, k, v);
  });
};

// ---- issue writes -----------------------------------------------------------------------------

const msNum = {}; // M1..M4 -> milestone number
const msLabel = (key) => MILESTONES[key].title;
const createdIssue = (c) => { byNum.set(c.number, c); byTitle.set(c.title, c); return c.number; };
const parentOf = (n) => { const u = byNum.get(n)?.parent_issue_url; return u ? Number(u.split("/").pop()) : null; };
const epicNum = {}; // epic key -> issue number
const parentNum = (p) => (EPICS[p] ? epicNum[p] : Number(p));
const parentName = (p) => (EPICS[p] ? EPICS[p].title : `#${p}`);
const linkParent = (n, p) => {
  const pn = parentNum(p);
  if (n && pn && parentOf(n) === pn) return;
  change(`sub-issue of ${parentName(p)}${pn && EPICS[p] ? ` (#${pn})` : ""}${n ? ` <- #${n}` : ""}`, () => {
    api(`repos/${REPO}/issues/${pn}/sub_issues`, "POST", { sub_issue_id: byNum.get(n).id, replace_parent: true });
    byNum.get(n).parent_issue_url = `https://api.github.com/repos/${REPO}/issues/${pn}`;
  });
};
const syncIssue = (n, { title, body, milestone }) => {
  const live = byNum.get(n);
  const patch = {};
  if (title !== undefined && live.title !== title) patch.title = title;
  if (body !== undefined && norm(live.body) !== norm(body)) patch.body = body;
  const wantMs = msNum[milestone];
  const msDiffers = wantMs ? live.milestone?.number !== wantMs : live.milestone?.title !== msLabel(milestone);
  if (milestone && msDiffers) patch.milestone = wantMs ?? null;
  if (!Object.keys(patch).length) return false;
  const what = [patch.title && `title -> "${patch.title}"`, patch.body && "body", "milestone" in patch && `milestone -> ${msLabel(milestone)}`].filter(Boolean).join(", ");
  change(`#${n} update ${what}`, () => {
    const updated = api(`repos/${REPO}/issues/${n}`, "PATCH", patch);
    Object.assign(byNum.get(n), { title: updated.title, body: updated.body, milestone: updated.milestone });
  });
  if (!APPLY && patch.body) log(indent(body));
  return true;
};
const createIssue = (spec, milestone) => {
  change(`create "${spec.title}" [${spec.labels.join(", ")}] milestone ${msLabel(milestone)}`, () => {
    const c = api(`repos/${REPO}/issues`, "POST", { title: spec.title, body: spec.body, labels: spec.labels, milestone: msNum[milestone] });
    return createdIssue(c);
  });
  if (!APPLY) log(indent(spec.body));
  return APPLY ? byTitle.get(spec.title).number : null;
};

// ---- 1. milestones ----------------------------------------------------------------------------

const count = { ms: { renamed: 0, created: 0, closed: 0 }, epics: { created: 0, renamed: 0, closed: 0 }, issues: { keep: 0, rewrite: 0, merge: 0, close: 0 }, newBy: {} };
log("\n== 1. Milestones ==");
for (const [key, m] of Object.entries(MILESTONES)) {
  const found = liveMs.find((x) => x.title === m.title);
  const old = !found && m.was ? liveMs.find((x) => x.title === m.was) : null;
  const body = { title: m.title, description: m.description, ...(m.due ? { due_on: `${m.due}T12:00:00Z` } : {}) };
  log(`  ${key} ${m.title}${m.due ? ` (due ${m.due})` : ""}`);
  if (found) {
    msNum[key] = found.number;
    if (key !== "M4" && (found.description !== m.description || (found.due_on ?? "").slice(0, 10) !== m.due)) {
      change(`milestone #${found.number} update description and due date`, () => api(`repos/${REPO}/milestones/${found.number}`, "PATCH", body));
    } else log("    (already there)");
  } else if (old) {
    msNum[key] = old.number; count.ms.renamed++;
    change(`rename milestone #${old.number} "${old.title}" -> "${m.title}", due ${m.due}`, () => api(`repos/${REPO}/milestones/${old.number}`, "PATCH", body));
  } else {
    count.ms.created++;
    msNum[key] = change(`create milestone "${m.title}", due ${m.due}`, () => api(`repos/${REPO}/milestones`, "POST", body).number) ?? null;
  }
}

// ---- 2. epics ---------------------------------------------------------------------------------

log("\n== 2. Epics ==");
for (const [key, e] of Object.entries(EPICS)) {
  const reuse = e.number;
  log(`\n  ${e.title}${reuse ? ` (reuses #${reuse}, was "${e.was}")` : ""}`);
  if (reuse) {
    epicNum[key] = reuse;
    if (byNum.get(reuse).title !== e.title) count.epics.renamed++;
    syncIssue(reuse, { title: e.title, body: e.body, milestone: e.row.milestone });
    setFields(reuse, e.row);
    continue;
  }
  const exists = byTitle.get(e.title);
  if (exists) {
    epicNum[key] = exists.number;
    log(`    (#${exists.number} already exists)`);
    if (exists.state === "open") { syncIssue(exists.number, { milestone: e.row.milestone }); setFields(exists.number, e.row); }
    continue;
  }
  count.epics.created++;
  epicNum[key] = createIssue({ title: e.title, body: e.body, labels: e.labels }, e.row.milestone);
  setFields(epicNum[key], e.row);
}

// ---- 3. verdicts ------------------------------------------------------------------------------

log("\n== 3. Verdicts for the open issues ==");
const blocks = []; // [child ref, blocker ref] to link at the end
const finalTitle = (n) => VERDICTS.find((v) => v.n === n)?.title ?? byNum.get(n).title;
const order = { keep: 0, rewrite: 1, merge: 2, close: 3 };
for (const v of [...VERDICTS].sort((a, b) => order[a.verdict] - order[b.verdict])) {
  const live = byNum.get(v.n);
  count.issues[v.verdict]++;
  log(`\n  #${v.n} ${v.verdict.toUpperCase()}  ${live.title}`);
  if (live.state === "closed") { log("    (already closed; left alone)"); continue; }
  if (v.verdict === "keep" || v.verdict === "rewrite") {
    if (v.epic) { log(`    rewritten as ${EPICS[v.epic].title} (see Epics above)`); continue; }
    if (v.title && v.title !== live.title) log(`    new title: ${v.title}`);
    syncIssue(v.n, { title: v.title, body: v.body, milestone: v.row.milestone });
    if (v.parent) linkParent(v.n, v.parent);
    setFields(v.n, v.row);
    for (const b of v.blockedBy ?? []) blocks.push([v.n, b]);
  } else {
    const text = v.verdict === "merge" ? `Merged into #${v.into}: ${finalTitle(v.into)}. ${v.reason}` : `Closing: ${v.reason}`;
    log(`    comment: ${text}`);
    const have = pages(`repos/${REPO}/issues/${v.n}/comments`).some((c) => norm(c.body) === norm(text));
    if (!have) change(`#${v.n} comment`, () => api(`repos/${REPO}/issues/${v.n}/comments`, "POST", { body: text }));
    change(`#${v.n} close (${v.verdict === "merge" ? "not_planned" : v.state})`, () => {
      api(`repos/${REPO}/issues/${v.n}`, "PATCH", { state: "closed", state_reason: v.verdict === "merge" ? "not_planned" : v.state });
      byNum.get(v.n).state = "closed";
    });
    setFields(v.n, { status: "Done" });
  }
}
count.epics.closed = VERDICTS.filter((v) => v.verdict === "close" && EPICS_CLOSED.has(v.n)).length;

// ---- 4. new issues ----------------------------------------------------------------------------

const newNum = {};
function newIssue(spec) {
  log(`\n  NEW  ${spec.title}`);
  const existing = byTitle.get(spec.title);
  let n;
  if (existing) {
    n = existing.number;
    newNum[spec.key] = n;
    if (existing.state === "closed") { log(`    (#${n} exists and is closed; left alone)`); return; }
    log(`    (#${n} already exists)`);
    syncIssue(n, { milestone: spec.row.milestone });
  } else {
    n = createIssue(spec, spec.row.milestone);
    newNum[spec.key] = n;
  }
  linkParent(n, spec.epic);
  setFields(n, spec.row);
  for (const b of spec.blockedBy ?? []) blocks.push([n ?? `new:${spec.key}`, b]);
}
log("\n== 4. New issues ==");
for (const [ekey, e] of Object.entries(EPICS)) {
  const mine = NEW.filter((n) => n.epic === ekey);
  if (!mine.length) continue;
  log(`\n  Under ${e.title}: ${mine.length}`);
  count.newBy[e.title] = mine.length;
  for (const spec of mine) newIssue(spec);
}
for (const target of [...new Set(NEW.filter((n) => !EPICS[n.epic]).map((n) => n.epic))]) {
  const mine = NEW.filter((n) => n.epic === target);
  const name = `#${target} ${byNum.get(Number(target)).title}`;
  log(`\n  Under ${name}: ${mine.length}`);
  count.newBy[name] = mine.length;
  for (const spec of mine) newIssue(spec);
}

// ---- 5. blocked-by links ----------------------------------------------------------------------

log("\n== 5. Blocked-by links ==");
const refNum = (r) => (typeof r === "number" ? r : newNum[String(r).replace("new:", "")]);
const refName = (r) => (typeof r === "number" ? `#${r}` : `(new) ${NEW.find((x) => x.key === String(r).replace("new:", "")).title}`);
let linksNeeded = 0;
for (const [childRef, blockRef] of blocks) {
  const child = refNum(childRef);
  const block = refNum(blockRef);
  if (child && block) {
    const have = tryApi(`repos/${REPO}/issues/${child}/dependencies/blocked_by`);
    if (Array.isArray(have) && have.some((x) => x.number === block)) continue;
  }
  linksNeeded++;
  change(`${refName(childRef)} blocked by ${refName(blockRef)}`, () =>
    api(`repos/${REPO}/issues/${child}/dependencies/blocked_by`, "POST", { issue_id: byNum.get(block).id }));
}
if (!linksNeeded) log("  (none needed)");

// ---- 6. close the old milestones --------------------------------------------------------------

log("\n== 6. Close the old milestones ==");
const verdictClosed = (n) => { const v = VERDICTS.find((x) => x.n === n); return Boolean(v && (v.verdict === "merge" || v.verdict === "close")); };
for (const title of MILESTONES_TO_CLOSE) {
  const m = liveMs.find((x) => x.title === title);
  if (!m) { log(`  ${title}: not found`); continue; }
  if (m.state === "closed") { log(`  ${title}: already closed`); continue; }
  const openLeft = issues.filter((i) => i.milestone?.number === m.number && i.state === "open" && !verdictClosed(i.number)).map((i) => i.number);
  log(`  ${title}: ${openLeft.length ? `open issues that move out first: ${openLeft.map((n) => `#${n}`).join(" ")}` : "no open issues left"}`);
  count.ms.closed++;
  change(`close milestone "${title}"`, () => {
    // Asks for the issues themselves: the milestone's own open count lags after issues are moved.
    const left = api(`repos/${REPO}/issues?milestone=${m.number}&state=open&per_page=5`).length;
    if (left) throw new Error(`milestone "${title}" still has open issues`);
    api(`repos/${REPO}/milestones/${m.number}`, "PATCH", { state: "closed" });
  });
}

// ---- 7. board lanes of closed issues ----------------------------------------------------------

log("\n== 7. Closed issues whose board lane is not Done ==");
let lanes = 0;
for (const [n, it] of items) {
  const live = byNum.get(n);
  if (live && live.state === "closed" && it.v.Status !== "Done") {
    lanes++;
    log(`  #${n} ${live.title}  (${it.v.Status ?? "no status"})`);
    setFields(n, { status: "Done" });
  }
}
if (!lanes) log("  (none)");

// ---- summary ----------------------------------------------------------------------------------

const noStep = [
  ...Object.values(EPICS).filter((e) => e.row.step === undefined).map((e) => e.title),
  ...NEW.filter((n) => n.row.step === undefined).map((n) => n.title),
];
log("\n== Summary ==");
log(`milestones: renamed ${count.ms.renamed}, created ${count.ms.created}, to close ${count.ms.closed}`);
log(`epics: created ${count.epics.created}, renamed ${count.epics.renamed}, closed ${count.epics.closed}`);
log(`issues: kept ${count.issues.keep}, rewritten ${count.issues.rewrite}, merged ${count.issues.merge}, closed ${count.issues.close}`);
log(`new issues: ${Object.values(count.newBy).reduce((a, b) => a + b, 0)} (${Object.entries(count.newBy).map(([k, v]) => `${k.replace("Epic: ", "")} ${v}`).join("; ")})`);
log(`no fitting Step option (left empty): ${noStep.length}\n${noStep.map((t) => `  - ${t}`).join("\n")}`);
log(APPLY ? `\nApplied: ${done.length} writes.` : `\nDry run: ${planned} writes planned. Nothing was written.`);
