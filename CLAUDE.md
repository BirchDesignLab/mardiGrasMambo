# Parade Day (working name)

Every Mardi Gras parade on the Mississippi Gulf Coast on one phone page. Works with no signal. Not official.

**This repo is public-facing from its first commit.** Read "Public repo rules" before writing anything.

## Where things stand

Research is done. The data layer, route tracing and the Step 1 screens are built: the list, a page per parade with its route in words and on an offline map, published closures, bus changes and tow rules with walk rings, calendar files, sharing, a "Something wrong?" form with its report worker, and it works with no signal. Not built: the rest of the backend (sightings, parking reports). Nothing is deployed, and the form stays hidden until the report worker has an address.

- `data/parades.json`: the 26 parades. `npm run check` validates it; `npm run season` prints a season.
- `data/route-defs.json`: each route written as a start corner and "along this street to that one". `data/routes/*.geojson`: the traced lines. Every route is `unreviewed` until the developer has checked it.
- Tracing uses no network. Once a year: download the state street file (see the top of `scripts/build-street-extract.mjs`), run that script, then `node scripts/trace-routes.mjs`. When a route fails, `node scripts/find-streets.mjs` shows how the open data spells a street and what it meets.
- To look at the lines: `node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`, then open `http://localhost:4173/`.
- The screens are built plain: no framework, no bundler. `docs/plans/step-1-screens.md` is the plan; `npm run build` writes `dist/`, `npm run serve` serves it on this machine.
- The map needs files that are not in the repo (the map file, and the map library, whose licence text names individuals). `site/map/README.md` says how to fetch them; without them the build still works and shows routes in words only.
- `data/parades.json` also holds `notices`: published closures, bus changes and tow rules, each with its season, source and checked date. `npm run season` lists the parades with none for a season. What was read and what was not found: `docs/research/parking-facts.md`.
- The report worker is its own small project in `worker/` (`worker/README.md` has the go-live steps). To try the form on this machine: `node scripts/serve-fake-reports.mjs`.
- Before a commit: `node scripts/check-public-copy.mjs <word list file>`.
- Before publishing: `npm run build`, then `node scripts/check-dist.mjs <word list file>`. The go-live steps are Task 9 in `docs/plans/step-1-screens.md`.
- `docs/plans/`: the plans the build has followed so far.
- Remote (11-24-26): `BirchDesignLab/mardiGrasMambo` on GitHub, private. Open work and open questions are issues on its project board (`scripts/github/seed-issues.mjs` made them). Close an issue when its work lands.

Start from:

- `docs/decisions.md`: the developer's rulings, in their words. These win over everything else.
- `docs/04-recommendation.md`: build order (Step 1 smallest useful version, Step 2 backend and sightings, Step 3 onward).
- `docs/05-questions.md`: what is still open. Do not assume an answer to an open question; ask.
- `docs/02-parade-inventory.md`: the 26 parades, with sources.
- `docs/03-ideas.md`: the full idea list with what each costs to build and to feed.
- `docs/01-existing-apps.md`: what other apps do and what their users complain about.
- `docs/research/`: the raw findings behind those.

## Settled direction

- Scope: Hancock, Harrison and Jackson counties. Parades first, events later, other regions later. Every parade carries its region; never hard-code the three counties.
- Position and pace cannot be counted on. The page must be fully useful with no estimate showing. Estimated times are a second layer, shown as a window. Sightings from users are a bonus.
- Parking is a headline problem.
- First aid and lost-child stations: only where an official source posts them. Never guessed.
- Routes barely change. Store once with the year, carry forward, the developer reviews.
- A lightweight backend is in scope, on a free tier. The page must work offline and with the backend down.
- Its own repo. Hosted on the account the Lab's site already uses, built so it can move.
- Smallest useful version first, then keep enhancing.

## Hard limits

- Free to run: no purchases, no paid services, no paid model calls.
- No remote, no push, nothing made public without the developer's yes.
- Mardi Gras is Tue 02-09-27. Step 1 must be live before the first parade (expected Sat 01-02-27).

## Honesty rules for anything a user sees

- It is not official. Say so.
- Every date shows its source and the date it was checked.
- A date is one of: confirmed (read on the organiser's or city's page), expected (computed from the parade's usual slot), or last year's. Always labeled.
- Anything estimated is labeled as an estimate every time it appears.
- No claim of live tracking unless a real position is on the screen, with its age.
- Parking notes from local knowledge are labeled as local advice.
- Parades get moved and rained out: tell people to check the source on the day, and link it.

## Public repo rules

- No individual named, anywhere: not in data, docs, comments or commit messages. Name the krewe, city or station instead.
- No email addresses, phone numbers, local file paths, or notes about the developer's other work.
- No em dashes in public copy.
- Do not commit other people's text in bulk (reviews, articles). Summarise and link.
- Private material goes in `private/` (gitignored). Machine-specific notes go in `CLAUDE.local.md` (gitignored); read it if it exists.
- Before a commit, check public copy against the word list named in `CLAUDE.local.md`.

## Data rules

- Verify before writing a claim down. Open the page; do not trust a search summary. Mark what could not be verified.
- Sources contradict each other and themselves. Record the disagreement; do not pick silently.
- For every feature, count the hand work it adds each year and say so. Look for ways to cut it.
- One entry per parade in one data file. A script checks it (weekday matches date, source present, checked date present).

## Working here

- Record the developer's decisions in `docs/decisions.md` in their own words; mark the session's readings as the session's.
- Ask early, with choices, when the answer is the developer's to give.
- One-off scripts go in `scripts/`, committed.
- Handoffs follow `docs/handoffs/README.md`.
- When research is fanned out to agents, give each a model and use the cheap tiers for lookups.
- Be concise.
