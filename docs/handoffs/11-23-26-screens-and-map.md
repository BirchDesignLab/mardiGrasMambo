# Handoff: screens-and-map, 11-23-26

- Working from: `docs/plans/step-1-screens.md` (read "What changed while building" first), `docs/04-recommendation.md` (Step 1). `CLAUDE.md` has the direction, the limits and how to run everything. The earlier handoff is `docs/handoffs/11-23-26-data-and-routes.md`.
- Branch and head: `main` at the commit that adds this file; the work it describes ends at `ec2c295e86c329182698853ad472f6c410cd0d00` (pushed: no; remote: none)
- Done:
  - Routes: 11 of 17 marked `developer-reviewed` (`scripts/data-fixes/2026-11-23-mark-routes-reviewed.mjs`, commit `2792939`).
  - Screens, wave 1 (Tasks 1 to 5 of the plan): the list with filters, a page per parade, calendar files, sharing, works with no signal. `lib/view-model.mjs`, `lib/links.mjs`, `lib/ics.mjs`, `lib/views.mjs`, `lib/offline.mjs`, `lib/build-site.mjs`, `site/`. `npm run build` writes `dist/`; `npm run serve` serves it.
  - The offline map (Task 6): `lib/map-data.mjs`, `site/map.mjs`, `site/map/`, `scripts/build-map-extract.mjs`, `scripts/build-map-assets.mjs` (commit `ec2c295`).
  - The review's smaller findings, all fixed, with tests in `tests/screens-hardening.test.mjs`.
  - `scripts/check-public-copy.mjs`: the em dash and word-list check as one command.
  - 189 tests pass (`npm test`); `npm run check` reports 0 problems.
- In progress: nothing is half-edited.
- Decided by the developer (all 11-23-26, all in `docs/decisions.md`):
  - Routes: "All but the weak six".
  - Name and address: "Decide later".
  - Built how: "Plain, no framework".
  - How it is run: "let's build this sdd-style if at all possible".
  - Map downloads: "Yes, download".
  - "Build the map", then "and fold in all the minor findings".
  - "let's keep the map out. can we build our own if that's necessary?"
  - "that calendar thing has popped up many times and i'm not installing it here. i don't even use anything with .ics files as far as i know."
  - "there's really nothing to say about parking. get there early and good luck."
- Session's own readings:
  - "Keep the map out" means the map library is never committed; the build copies it from the local cache. Our own map drawing code is possible and not needed now.
  - The calendar check is not to be raised with the developer again.
  - Parking shrinks to published facts. Whether it is still worth building for Step 1 is not ruled on.
  - A third date label, "Reported", sits beside Confirmed and Expected. The developer has seen it and not objected; it is not ruled on (`docs/05-questions.md`).
  - Calendar entries have a start and no end, so the page never claims when a parade finishes.
- Not verified:
  - Anything on a real phone: layout, the map's speed and touch handling, the home-screen hint, a real position reading, the Share buttons.
  - How calendar programs read the generated files.
  - One map stall seen once and not reproduced (the plan describes it).
  - The six weak routes and the six loops with no known direction, as in the earlier handoff.
  - All "expected" 2027 dates.
- Open questions (full list in `docs/05-questions.md`):
  - The name and the address. Needed before go-live, not before more building.
  - Where corrections go: a published address, or the repo's issue page. Until then the "Something wrong?" link is hidden.
  - Parking: carry the developer's one line as local advice, yes or no; build the published-facts version for Step 1, or leave it.
  - The six weak routes: check each in the preview page, or mark them.
  - Is Step 1 right, and is 01-01-27 the right go-live.
- Next step: ask the developer the parking and corrections questions above, with choices. Then the first deploy is the next real milestone: it needs the name and address, a look at the page on a real phone, and the developer's yes. Read Task 9 in the plan.

## Notes for the next session

- The map needs files that are not in the repo. If `.cache/map/` is missing, the build still works and pages show routes in words. `site/map/README.md` and the headers of the two map scripts say how to fetch everything; ask before downloading.
- To look at the page: `npm run build`, `npm run serve`, open `http://localhost:4174/`. The service worker keeps the old copy until "Reload" is pressed on the bar, so after a rebuild expect the bar.
- Shell one-liners that edit files mangle backslashes and backticks. Use the file tools for edits that contain either.
- The task workflow's reviewers cannot run a browser. Browser checks fall to the session after each wave; the first run stopped at Task 2 for exactly that reason. A constraint telling tasks to list browser checks instead of stopping kept the second run going.
- Free hosting caps one file at 25 MiB. The map file is 7.1 MB; adding routes grows it.
- No individual is named anywhere in this repo, including in copied licence text. Keep it that way.
