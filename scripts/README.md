# Scripts

Each script says at the top what it is for and how to run it. They need only Node 22, except where the top says otherwise: the map cutter needs the go-pmtiles tool, the browser checks use the Chrome already on the machine, and the scripts in `deploy/` that call Wrangler need it installed once with `npm ci --prefix tools/deploy`.

## Every change

| Script | What |
|---|---|
| `build-site.mjs` | `npm run build`: writes `dist/`. Cuts each route group's map from the local map sources, and copies the fonts, when present. |
| `serve-site.mjs` | `npm run serve`: serves `dist/` on this machine only. |
| `check-data.mjs` | `npm run check`: validates the edition, every region's files, the ids and season ledgers, the layout of each data file, the route definitions, traced lines, drive times and the backend's slim rules. See `docs/data-format.md`. |
| `format-data.mjs` | Rewrites the data files in their one layout (`lib/format-data.mjs`); `--check` only lists the files that are off. Scripts that write data use the same formatter. |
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
| `qgis.mjs`, `qgis-export.mjs` | Authoring time only, with the QGIS you already have: `qgis.mjs export` writes the regions, traced routes and parades as GeoJSON layers under `qgis/layers/`; `project` builds a QGIS project; `check` checks the layers with QGIS's geometry engine; `render <box> <png>` draws a box over the street map; `package` writes a GeoPackage, GPX and KML for a phone; `qfield` builds an offline QField project; `qfield-check` checks it reads only from its own file and names nobody; `plugin-test` runs the plugin's algorithms inside QGIS. Nothing here is needed by the page or CI. See `docs/qgis.md`. |
| `nearby-places.mjs`, `statewide-places.mjs`, `places-by-hand.mjs`, `offline-basemap.mjs`, `walking-links.mjs` | Authoring time only: places near every traced route, bars, clubs, video poker, smoke shops and dispensaries across the state, a short list of places added by hand (`places/by-hand.json`, local and gitignored; `places/by-hand.example.json` shows the format), the streets, parks and water around the routes, and walking paths from parking, stops and restrooms to each route. Each asks the public OpenStreetMap map services (shared, so slowly) and reuses saved answers under `qgis/layers/`. Every place is a lead, not a fact. See `docs/qgis.md`. |
| `build-plugin.mjs` | Authoring time only: writes the QGIS plugin zip, or runs its Python tests with `test`. See `docs/qgis-plugin.md`. |
| `preview-routes.mjs`, `serve-preview.mjs` | A local page with every traced line, for review. The preview loads its map library and tiles from the network. |

## Once a week, for dates

| Script | What |
|---|---|
| `watch-sources.mjs` | Reads every source page in the regions' `sources.json` files, one at a time, and reports which changed since the last run, which dates and times near a parade's name differ from the data for the coming season, and which could not be read (some city sites refuse scripts; those stay manual). Facts only: it never copies a page's text. Locally it prints Markdown and keeps its last reading in `.cache/source-watch/` (`--no-save` to leave it, `--year` for another season). The Source watch workflow runs it weekly with `--github`, which keeps one issue (label `source-watch`) up to date, with the last reading in a hidden comment in its body. It changes no data. |
| `parse-sources.mjs` | Reads the published schedules (`lib/parsers/`), turns each into candidate entries and matches them to parades. Report only; `--json` saves the reading. |
| `agree-sources.mjs` | The agreement rules (`lib/agree.mjs`) over the same reading: prints which dates would be added, confirmed or moved, which times and notes change, and what is held for a person. `--write` makes the changes after the data checker passes on the result. `--seed` first adds the parades a schedule lists that the data lacks (`data/seed.json` maps places to towns). Never removes anything. |
| `season-data-pr.mjs` | What the Season data workflow runs on its schedule (`.github/workflows/season-data.yml`: Mondays and Thursdays in season, Thursdays after Fat Tuesday): reads the schedules, applies the agreement rules to the season under way and later ones, writes the region files, rebuilds `worker/src/rules.json`, runs the data checker, and writes a pull request body listing every change with its source, what is held for a person, and possible new parades for a yes or no (never added). The workflow pushes only the branch `bot/season-data` and opens or updates one pull request. `--dry-run` prints the body and leaves every file as it was. |

## Each season, by hand

The December date pass and the January notices. `docs/season-checklist.md` gives the order.

| Script | What |
|---|---|
| `add-run.mjs` | The date pass by hand. `--todo <region>` lists each parade with no Confirmed date for the coming season, by date, with the organizer or city pages it cited last season. Otherwise adds one run read from a page (`--series`, `--date`, `--source` or `--new-source`); the source's kind sets Confirmed or Reported. Writes only when the data checker finds nothing new; `--dry-run` prints the change and writes nothing. |
| `add-notice.mjs` | Adds one closure, bus, tow, rule or help notice to a region (`--region`, `--kind`, `--text`, `--season`, `--source`), with the same check and `--dry-run`. |

## The offline map

| Script | What |
|---|---|
| `fetch-map.mjs` | Fetches each region's map source and the glyphs from the release named in `data/map-files.json`, and the map library from npm, each checked by hash, into `.cache/map/`. `--optional` turns a failed download into a notice. |
| `maps/release-maps.mjs` | After cutting a map: writes `data/map-files.json` and the release notes, and prints (or with `--upload` runs) the command that publishes the release. |
| `build-map-assets.mjs` | Prepares the map library, tile reader, font and styles. See `site/map/README.md`. |
| `build-map-extract.mjs` | Cuts a region's map source: a band around every route. The build cuts each route group's small map from it. Uses the network. |
| `build-icons.mjs` | Renders `site/icon.svg` into the PNG icons in `site/icons/` (Android install, iPhone Home Screen). Rerun when the icon art changes. |
| `cache-manifest.mjs` | Lists `.cache/` (path, bytes, SHA-256, where each file came from) as JSON; `--out <file>` writes it, `--dir` names another cache. Keep it with the backup of the files only this machine holds. |
| `fetch-fonts.mjs` | Refreshes the two web fonts and their licence texts in `site/fonts/` (committed). Uses the network. See `site/fonts/README.md`. |
| `readme-shots.mjs` | Retakes the pictures in the root README from the built site, in headless Chrome, into `.github/readme/`. |
| `build-social-preview.mjs` | Draws the repository's social preview into `.github/readme/social-preview.png`. Upload the PNG by hand: Settings, General, Social preview. |

## CI

Each runs locally too. The root `README.md` says what each check covers.

| Script | What |
|---|---|
| `ci/code.mjs` | Tests, data check, build and both copy checks, with a results table. |
| `ci/season-report.mjs` | The season dashboard: calendar, timeline, readiness, and data changes against `BASE_REF`. |
| `ci/model-rules.mjs` | The model's rules: nothing outside `lib/occurrences.mjs` reads a parade's seasons, no route history file that is on `main` goes missing, and no code names the old single-file data. |
| `ci/equivalence.mjs` | The before-and-after comparison: snapshots every computed date, label, screen, calendar file and backend answer of a tree, and compares two snapshots. `check-fixtures` runs it on a small model in `tests/fixtures/equivalence/` in the code check. |
| `ci/budget.mjs` | What a phone saves to work offline, gzipped, against the budget (and against `BASE_DIST`). Build first. |
| `ci/phone.mjs` | The built site in headless Chrome: slow 4G, four devices, then the server switched off. Build first. Screenshots in `ci-out/`. |
| `ci/live.mjs` | Sightings and parking on a parade page in headless Chrome, on a faked parade day against the fake backend: backend down, no signal, fading, and the map when the build has it. Build first. |
| `ci/record.mjs` | The public record: the address on each commit, and what issues and comments hold. |
| `ci/pr-comment.mjs` | Gathers every report into one pull request comment, edited in place. |
| `ci/workflows.mjs` | The workflow guard: every action pinned to a commit, permissions set, no secret for a fork's pull request, no bare account-id-shaped string; also checks `.github/dependabot.yml`. |
| `ci/offline-drill.mjs` | The offline drill over the built site: save, update, offline, restart, reopen, and a failed install. Also run in CI on every change. See `docs/offline-drill.md` for the drill by hand on an iPhone. |
| `ci/preview-comment.mjs` | Puts the pull request's preview address in one comment, edited on each push. |
| `ci/report-name.mjs` | The name a check files its report under, so the phone check and the every-flag-on run do not overwrite each other. |
| `ci/data-change-check.mjs` | Changes a copy of the data the way the weekly bot does, then runs the data check and every test on it: the tests must not pin live counts. |
| `ci/chrome.mjs`, `ci/publish.mjs`, `ci/season-lib.mjs` | Helpers the checks share. |
| `check-dist.mjs` | The go-live check over `dist/`. |
| `check-history.mjs`, `github/check-public-threads.mjs` | Every commit on every branch, and every issue, pull request and comment, read for addresses, local paths and the word list. |

## Deploy

Run by the workflows; [docs/deploy.md](../docs/deploy.md) explains the pipeline and [docs/runbook.md](../docs/runbook.md) the few by hand.

| Script | What |
|---|---|
| `deploy/wrangler.mjs` | Runs the Wrangler pinned in `tools/deploy/`, with the given arguments. |
| `deploy/preflight.mjs` | Before a deploy: `dist/` is a production build of this commit, every flag off, no preview, each map source matching its hash, and every map pack present (only a notice with `--maps optional`). |
| `deploy/worker-config.mjs` | Writes the backend's deploy config, `worker/wrangler.local.jsonc`, with the ids from secrets; `--rehearsal` writes the scratch one. Never prints an id. |
| `deploy/versions.mjs` | A Worker's current and previous version, and a rollback that never waits for a prompt. |
| `deploy/smoke.mjs` | After a deploy or a rollback: the live commit, the security headers, the backend's health and one read. |
| `deploy/schema-diff.mjs` | Compares the live database's tables, columns and indexes with what the migrations create. |
| `deploy/migrations-check.mjs` | Applies every migration on a local database, over tables made by hand and on an empty one. Needs no account. |
| `deploy/rehearse.mjs` | The rehearsal: migrations, rollback, a preview alias with its headers and a restore, on scratch names, cleaned up after. `--cleanup-only` deletes the scratch names. |
| `ops/watch-live.mjs` | The scheduled checks: `uptime` (the page, `/build.json` and `/health` answer) and `drift` (live runs the head of `main`). |
| `ops/keep-issue.mjs` | Keeps one open issue per label: open or refresh it, comment on it, or close it. |

## One-off scripts

Kept as a record of what was run and why, in a folder by kind, most of them dated. They are not meant to be run again as they are.

- `data-fixes/`: changes made to the data files. They ran against the old single parade file and no longer run: the files they edit are gone.
- `migrations/`: the one-time conversion of that old file to the files described in `docs/data-format.md`. `node scripts/migrations/2026-12-events-with-runs.mjs --from-ref <ref>` still converts any ref that holds the old files (it reads the ref, never the working copy).
- `research/`: probes and pulls made while researching.
- `github/`: setting up and adjusting the issue board, and rewording issues when the repository went public.
- `git/`: repository housekeeping, including the rewrite that put a no-reply address on every commit.
