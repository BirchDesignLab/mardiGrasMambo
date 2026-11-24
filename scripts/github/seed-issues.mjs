// One-off: seed the GitHub repo's issues and project board from the plans, handoffs and open
// questions as they stood on 11-24-26. Safe to run again: existing titles are reused.
// Later on 11-24-26 the notes left the repo: the `docs/` paths below now live in the developer's
// private notes, and the live issues were edited to match.
//
// Usage: node scripts/github/seed-issues.mjs <owner/repo> <project owner> <project number>
// Needs the gh CLI signed in with repo and project scopes (GH_TOKEN works).
// Done work is created closed with Status "Done"; the rest gets Status "Todo".
import { execFileSync } from "node:child_process";

const [repo, projectOwner, projectNumber] = process.argv.slice(2);
if (!repo || !projectOwner || !projectNumber) {
  console.error("usage: node scripts/github/seed-issues.mjs <owner/repo> <project owner> <project number>");
  process.exit(1);
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();

const LABELS = [
  ["step-1", "Step 1: smallest useful version, live before the first parade", "1d76db"],
  ["step-2", "Step 2: backend and sightings", "5319e7"],
  ["step-3", "Step 3: toward WOW", "b60205"],
  ["decision", "Needs the developer's ruling", "fbca04"],
  ["data", "Data entry or checking", "0e8a16"],
  ["routes", "Route tracing or review", "c5def5"],
  ["outreach", "Needs someone outside the project", "d4c5f9"],
  ["go-live", "Deploy and publish steps", "e99695"],
];

const done = (title, labels, body) => ({ title, labels, body, done: true });
const todo = (title, labels, body) => ({ title, labels, body, done: false });

const ISSUES = [
  // Done
  done("Data layer: one file for the 26 parades, with its checker", ["step-1", "data"],
    "`data/parades.json`, `npm run check`, `npm run season`. Plan: `docs/plans/step-1-data.md`."),
  done("Route tracing from open street data, no network", ["step-1", "routes"],
    "`data/route-defs.json`, `data/routes/*.geojson`, `scripts/trace-routes.mjs`, the preview page. Plan: `docs/plans/step-1-routes.md`. 11 routes signed off; the weak six are their own issue."),
  done("Screens Tasks 1-5: view model, links and calendar files, HTML, build, works with no signal", ["step-1"],
    "Plan: `docs/plans/step-1-screens.md`, Tasks 1 to 5."),
  done("Task 6: offline map", ["step-1"],
    "Route line, marks, your dot, shared spot. Map files stay out of the repo (`site/map/README.md`). Not yet tried on a real phone."),
  done("Task 7: parking, first cut (published facts and walk rings)", ["step-1", "data"],
    "23 notices from 9 source pages for 13 parades. `docs/research/parking-facts.md` says what was read and what was not found."),
  done("Task 8: Something wrong? form and report worker (built, not deployed)", ["step-1"],
    "`worker/`, `lib/report.mjs`. `corrections` is still `null`, so the page shows no form. Deploying is its own issue."),
  done("Update path: a page stays on one version until Reload", ["step-1"],
    "Plus `scripts/check-dist.mjs` and Task 9 written as a checklist."),

  // Decisions needed before go-live
  todo("Decide: the name and the page's address", ["step-1", "decision", "go-live"],
    "\"Parade Day\" is a working name. Path or subdomain under the Lab's address, or an address of its own? Session's lean: its own subdomain, so a later move is one change. Blocks go-live (Task 9 step 1) and the report worker.\n\nSource: `docs/05-questions.md` #1."),
  todo("Decide: the repo's public home and a private inbox repo for reports", ["step-1", "decision", "go-live"],
    "Reports land in a private inbox first (ruled 11-23-26). Needs the inbox repository named. This repo is private for now; going public is a separate yes.\n\nSource: `docs/05-questions.md` #9, Task 8 \"Before it can go live\"."),
  todo("Decide: is Step 1 right, and is 01-01-27 the right go-live?", ["step-1", "decision"],
    "Step 1 per `docs/04-recommendation.md`. Is \"expected\" acceptable on a public page until a source confirms?\n\nSource: `docs/05-questions.md` #3 and #4."),
  todo("Decide: \"Reported\" as a third date label", ["step-1", "decision"],
    "Dates listed by a news or tourism source, not yet read on the organiser's or city's page. Acceptable beside Confirmed and Expected?\n\nSource: `docs/05-questions.md` #11."),
  todo("Decide: Long Beach 2027, confirmed or reported?", ["step-1", "decision", "data"],
    "The organiser's page is headed 2027 with a full date in the usual slot, but one line still says \"Our 2026 Parade\". Entered as confirmed, with a note."),
  todo("Decide: open the fetch-refusing city sites in a browser for parking facts?", ["step-1", "decision", "data"],
    "Not read because they refuse a plain fetch: Bay St. Louis, Waveland, the county site, the Nereids krewe site, Diamondhead's 2026 parade page."),

  // Developer review
  todo("Review the six weak routes and the loop directions", ["step-1", "routes"],
    "Gemini, Diamondhead, Biloxi Children's, Nereids, North Bay, St. Paul's: traced, not signed off. Six loops need their direction. Check each in the preview page (`node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`).\n\nSource: `docs/05-questions.md` #5."),
  todo("Decide: routes with no published map (14 parades)", ["step-1", "decision", "routes"],
    "Review lines the session traces, or sketch them yourself?\n\nSource: `docs/05-questions.md` #5."),

  // Go-live
  todo("Task 9: go-live checklist", ["step-1", "go-live"],
    "Each step needs the developer's yes. Full text: `docs/plans/step-1-screens.md`, Task 9.\n\n- [ ] 1. Set `name`, `tagline`, `origin` in `data/site.json`\n- [ ] 2. `npm test`, `npm run check`, `npm run season`\n- [ ] 3. Map files present; `npm run build`\n- [ ] 4. `node scripts/check-dist.mjs <word list>` finds nothing\n- [ ] 5. Real phone pass: list, map, no-map parade, about; airplane mode; calendar, share, spot, location; iPhone home-screen hint\n- [ ] 6. Publish `dist/`; repeat airplane check on the public address\n- [ ] 7. Update path once on the public address\n- [ ] 8. Report worker (its own issue)\n- [ ] 9. Record what was checked; write the handoff"),
  todo("Deploy the report worker and turn on the form", ["step-1", "go-live"],
    "Steps in `worker/README.md`: inbox repository, fine-grained token (issues write, that repo only), key-value namespace, optional bot check, deploy. Then set `corrections` (and `turnstileSiteKey`) in `data/site.json`, rebuild, run the dist check, publish, send one test report. Recheck the free-tier limits in Task 8 first (read 11-23-26). Needs the address and inbox issues settled."),

  // Data passes
  todo("Late December: 2027 date pass", ["step-1", "data"],
    "Last season's coast-wide list was published on 12-26. Enter what two separate readings agree on. Update the counts pinned in `tests/season.test.mjs` and `tests/hardening.test.mjs` when a confirmed date is added."),
  todo("January 2027: type the season's closure, bus and tow notices", ["step-1", "data"],
    "About 13 pages (one per city, the transit authority) plus organiser pages. At most three short notices per city. Until typed, last season's keeps showing, labeled. Yearly hand work."),
  todo("Decide: parades the lists miss", ["decision", "data"],
    "Neighborhood, school, base or boat parades you know of.\n\nSource: `docs/05-questions.md` #7."),
  todo("Decide: Picayune (Krewe of the Pearl), in or out?", ["decision"],
    "Session's lean: leave it for the \"whole area\" expansion.\n\nSource: `docs/05-questions.md` #8."),

  // Outreach
  todo("Ask the transit authority for its route map file each January", ["outreach", "routes"],
    "Could save tracing 7 routes a year. Source: `docs/05-questions.md` #12."),
  todo("Ask cities whether they post first aid, lost-child, restroom or accessible-viewing locations", ["outreach"],
    "Nothing found for any Mississippi city. Shown only where an official source posts them. Source: `docs/05-questions.md` #13."),
  todo("A phone on a lead float: this season or next?", ["outreach", "decision"],
    "Idea C23, when a krewe says yes. Source: `docs/05-questions.md` #14."),

  // Step 2
  todo("Backend: one small worker with storage on the free tier", ["step-2"],
    "No accounts, no personal data, reports age out. Recheck the store's limits when built (`docs/research/build-constraints.md`). Page must work with it down."),
  todo("Sightings: \"I see the front\" and \"I see the end\", pooled", ["step-2"],
    "Ideas C11, C24. A sighting shows with its age. With none, the page shows the schedule window and says so."),
  todo("Schedule window along the route, labeled as an estimate", ["step-2"],
    "Ideas B5, C10, C17, C3. \"By the schedule, between about 6:10 and 6:50 here\"; \"clear of you\" the same way. A sighting narrows it."),
  todo("Pass a sighting on by text link", ["step-2"], "Idea C12. Works when data does not."),
  todo("Parking reports that fade", ["step-2"], "Idea P6. Same backend and pattern as sightings."),
  todo("Public lots from open map data, reviewed by the developer", ["step-2", "data"], "Idea P4. Town by town, as time allows."),

  // Step 3
  todo("Boxed-in warning: which side, which way out", ["step-3"], "Ideas C6, C7, C18."),
  todo("Day strip and double-header check for the big weekend", ["step-3"], "Ideas C1, C2."),
  todo("Where I parked, alarm for your spot, night mode, throw bingo, first-timer card", ["step-3"], "Ideas C8, C13, C16, C14, C15."),
  todo("Sun side, shortest-wait spot, sit-down spots", ["step-3"], "Ideas C5, C4, C9."),
  todo("Source watcher, before the second season", ["step-3"], "Idea A4."),
  todo("Closed streets drawn on the map", ["step-3"], "Idea P1. Ruled 11-23-26: draw them later; words only for go-live."),
  todo("Krewe cards, open-during-parade list, window sign, embeddable route card", ["step-3"], "Ideas C20, C21, C19, C22."),
  todo("Events alongside parades", ["step-3"], "Developer: parades first, then events later."),
  todo("Other regions", ["step-3"], "The data carries a region from the start, so this is adding entries, not rebuilding."),
];

for (const [name, description, color] of LABELS) {
  gh("label", "create", name, "-R", repo, "-d", description, "-c", color, "--force");
}

const statusQuery = `query($login:String!,$n:Int!){user(login:$login){projectV2(number:$n){id field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}}`;
const project = JSON.parse(gh("api", "graphql", "-f", `query=${statusQuery}`, "-f", `login=${projectOwner}`, "-F", `n=${projectNumber}`)).data.user.projectV2;
const option = (name) => project.field.options.find((o) => o.name === name).id;

// The project may auto-add new issues, so item-add can find the item already there.
const itemQuery = `query($url:URI!){resource(url:$url){... on Issue{projectItems(first:20){nodes{id project{id}}}}}}`;
const projectItemId = (url) => {
  try {
    return JSON.parse(gh("project", "item-add", projectNumber, "--owner", projectOwner, "--url", url, "--format", "json")).id;
  } catch {
    const nodes = JSON.parse(gh("api", "graphql", "-f", `query=${itemQuery}`, "-f", `url=${url}`)).data.resource.projectItems.nodes;
    return nodes.find((n) => n.project.id === project.id).id;
  }
};

// Safe to run again: an issue whose title already exists is reused, not made twice.
const existing = new Map(JSON.parse(gh("issue", "list", "-R", repo, "--state", "all", "--limit", "500", "--json", "title,url"))
  .map((i) => [i.title, i.url]));

for (const issue of ISSUES) {
  let url = existing.get(issue.title);
  if (!url) {
    url = gh("issue", "create", "-R", repo, "-t", issue.title, "-b", issue.body, ...issue.labels.flatMap((l) => ["-l", l]));
    if (issue.done) gh("issue", "close", url, "-R", repo, "-r", "completed");
  }
  const itemId = projectItemId(url);
  gh("project", "item-edit", "--id", itemId, "--project-id", project.id, "--field-id", project.field.id,
    "--single-select-option-id", option(issue.done ? "Done" : "Todo"));
  console.log(`${issue.done ? "done" : "todo"}  ${url}  ${issue.title}`);
}
