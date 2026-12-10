# Scripts

Each script says at the top what it is for and how to run it. They need only Node 22, except where the top says otherwise: the map cutter needs the go-pmtiles tool, and the browser checks use the Chrome already on the machine.

## Every change

| Script | What |
|---|---|
| `build-site.mjs` | `npm run build`: writes `dist/`. Copies the map files and the fonts from the local cache when present. |
| `serve-site.mjs` | `npm run serve`: serves `dist/` on this machine only. |
| `check-data.mjs` | `npm run check`: validates `data/parades.json` against the route definitions, traced lines and drive times. See `docs/data-format.md`. |
| `season.mjs` | `npm run season`: prints a season, and lists parades with no closure, bus or tow notice for it. |
| `check-public-copy.mjs` | Checks the files changed since a commit, new files, and `dist/` for em dashes, broken characters and, given the maintainers' private word list, words that must not appear in public. |
| `serve-fake-backend.mjs` | Runs the real backend worker (reports, sightings, parking, admin) on this machine with everything outside it faked. Prints an admin key for that run. |
| `admin/new-key.mjs` | Makes the first admin device key: prints the key once and the one database command that stores its hash. Later keys are made on the admin screen. |
| `admin/pull-notes.mjs` | Pulls the open notes from the ground into a report with photos; `--apply` marks routes reviewed where a note says the line matches, `--mark-used` marks the notes used. |

## Once a year, for routes

Run in this order after downloading the state street file (the top of `build-street-extract.mjs` says where from). `docs/how-it-works.md` explains the tracing.

| Script | What |
|---|---|
| `build-street-extract.mjs` | Cuts the coast's named streets out of the state OpenStreetMap file. |
| `trace-routes.mjs` | Traces every route in `data/route-defs.json` into `data/routes/`. `--online` asks the public street-data service instead of the local extract. |
| `build-boxed-in.mjs` | The streets each route cuts off, written into the route files. Rerun after tracing. |
| `build-sit-down.mjs` | Named parks, squares, plazas and benches beside each route, from the state file. `--word-list <file>` leaves out a place whose name the copy check would refuse. |
| `build-drive-times.mjs` | Road distance and drive time between parade towns, from the state file. Rerun when a parade moves to a new town. |
| `routes-from-maps.mjs` | Writes route definitions from a city's published route maps (vector PDFs; the City of Mobile's routes A to I): places each map on the street data by its own street labels, reads the streets its route line runs along, puts the start and finish at the corners nearest its START and FINISH marks, traces and checks the line against the map's, and with `--write` keeps those that pass and points the parades each map lists at them. `--cached` reuses the copies saved in `.cache/maps/`. |
| `research/2026-12-10-mobile-routes-vs-museum.mjs` | Compares the Mobile routes read from the City's maps with the routes as the Mobile Carnival Museum writes them (A to F, no year). Prints where they differ. |
| `research/2026-12-10-town-route-notes.mjs` | Lists every New Orleans or Mobile area parade whose route is in words only, by town, with its route note. |
| `research/2026-12-10-street-gap.mjs` | How close two named streets come in a region's extract, and what lies around that spot. For routes that fail with "never meet". |
| `routes-from-blocks.mjs` | Writes route definitions from a source's block ranges (the New Orleans City Council), traces and checks each one against the named blocks, and with `--write` keeps those that pass and points their parades at them. Cuts address points from the state file once. |
| `find-streets.mjs` | When a route fails: how the open data spells a street, and what is near a point. |
| `preview-routes.mjs`, `serve-preview.mjs` | A local page with every traced line, for review. The preview loads its map library and tiles from the network. |

## Once a week, for dates

| Script | What |
|---|---|
| `watch-sources.mjs` | Reads every source page in `data/parades.json`, one at a time, and reports which changed since the last run, which dates and times near a parade's name differ from the data for the coming season, and which could not be read (some city sites refuse scripts; those stay manual). Facts only: it never copies a page's text. Locally it prints Markdown and keeps its last reading in `.cache/source-watch/` (`--no-save` to leave it, `--year` for another season). The Source watch workflow runs it weekly with `--github`, which keeps one issue (label `source-watch`) up to date, with the last reading in a hidden comment in its body. It changes no data. |
| `parse-sources.mjs` | Reads the published schedules (`lib/parsers/`), turns each into candidate entries and matches them to parades. Report only; `--json` saves the reading. |
| `agree-sources.mjs` | The agreement rules (`lib/agree.mjs`) over the same reading: prints which dates would be added, confirmed or moved, which times and notes change, and what is held for a person. `--write` makes the changes after the data checker passes on the result. `--seed` first adds the parades a schedule lists that the data lacks (`data/seed.json` maps places to towns). Never removes anything. |
| `season-data-pr.mjs` | What the Season data workflow runs every Thursday: reads the schedules, applies the agreement rules to the season under way and later ones, writes `data/parades.json`, rebuilds `worker/src/parades.json`, runs the data checker, and writes a pull request body listing every change with its source, what is held for a person, and possible new parades for a yes or no (never added). The workflow pushes only the branch `bot/season-data` and opens or updates one pull request. `--dry-run` prints the body and leaves every file as it was. |

## The offline map

| Script | What |
|---|---|
| `build-map-assets.mjs` | Prepares the map library, tile reader, font and styles. See `site/map/README.md`. |
| `build-map-extract.mjs` | Cuts the offline map file for a band around every route. Uses the network. |
| `fetch-fonts.mjs` | Refreshes the two web fonts and their licence texts in `site/fonts/` (committed). Uses the network. See `site/fonts/README.md`. |
| `readme-shots.mjs` | Retakes the pictures in the root README from the built site, in headless Chrome, into `.github/readme/`. |
| `build-social-preview.mjs` | Draws the repository's social preview into `.github/readme/social-preview.png` (and `.svg`). Upload the PNG by hand: Settings, General, Social preview. |

## CI

Each runs locally too. The root `README.md` says what each check covers.

| Script | What |
|---|---|
| `ci/code.mjs` | Tests, data check, build and both copy checks, with a results table. |
| `ci/season-report.mjs` | The season dashboard: calendar, timeline, readiness, and data changes against `BASE_REF`. |
| `ci/budget.mjs` | What a phone saves to work offline, gzipped, against the budget (and against `BASE_DIST`). Build first. |
| `ci/phone.mjs` | The built site in headless Chrome: slow 4G, four devices, then the server switched off. Build first. Screenshots in `ci-out/`. |
| `ci/live.mjs` | Sightings and parking on a parade page in headless Chrome, on a faked parade day against the fake backend: backend down, no signal, fading, and the map when the build has it. Build first. |
| `ci/record.mjs` | The public record: the address on each commit, and what issues and comments hold. |
| `ci/pr-comment.mjs` | Gathers every report into one pull request comment, edited in place. |
| `ci/chrome.mjs`, `ci/publish.mjs`, `ci/season-lib.mjs` | Helpers the checks share. |
| `check-dist.mjs` | The go-live check over `dist/`. |
| `check-history.mjs`, `github/check-public-threads.mjs` | Every commit on every branch, and every issue, pull request and comment, read for addresses, local paths and the word list. |

## One-off scripts

Kept as a record of what was run and why, in a folder by kind, most of them dated. They are not meant to be run again as they are.

- `data-fixes/`: changes made to the data files.
- `research/`: probes and pulls made while researching.
- `github/`: setting up and adjusting the issue board, and rewording issues when the repository went public.
- `git/`: repository housekeeping, including the rewrite that put a no-reply address on every commit.
