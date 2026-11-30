# Scripts

Each script says at the top what it is for and how to run it.

## Standing tools

| Script | What |
|---|---|
| `build-site.mjs` | `npm run build`: writes `dist/`. Copies the map files from the local cache when present. |
| `serve-site.mjs` | `npm run serve`: serves `dist/` on this machine. |
| `check-data.mjs` | `npm run check`: validates `data/parades.json`. |
| `season.mjs` | `npm run season`: prints a season, and lists parades with no notices for it. |
| `check-public-copy.mjs` | Copy check over changed (or all) tracked files: em dashes, broken characters, a private word list. |
| `check-dist.mjs` | Go-live check over `dist/`. |
| `check-history.mjs` | Before a repo goes public: every commit on every branch, for addresses, local paths and the word list. |
| `github/check-public-threads.mjs` | Before a repo goes public: every issue, pull request and comment, for the same. |
| `serve-fake-reports.mjs` | Runs the report worker locally with everything outside it faked. |
| `build-street-extract.mjs` | Once a year: cuts the coast's streets out of the state OpenStreetMap file. |
| `trace-routes.mjs` | Traces every route in `data/route-defs.json` into `data/routes/`. |
| `build-sit-down.mjs` | Once a year, after tracing: the named parks, squares, plazas and benches beside each route, from the state file. |
| `build-boxed-in.mjs` | After tracing: the streets each route cuts off, written into the route files. |
| `build-drive-times.mjs` | Road distance and drive time between parade towns, from the state file. |
| `find-streets.mjs` | Shows how the open data spells a street and what it meets. |
| `preview-routes.mjs`, `serve-preview.mjs` | A local page for looking at the traced lines. |
| `ci/code.mjs` | CI: tests, data check, build and both copy checks, with a results table. |
| `ci/season-report.mjs` | CI: the season dashboard (calendar, timeline, readiness, data changes against `BASE_REF`). |
| `ci/budget.mjs` | CI: what a phone saves to work offline, gzipped, against a budget (and against `BASE_DIST`). |
| `ci/phone.mjs` | CI: the built site in headless Chrome: slow 4G, four devices, then the server switched off. Screenshots in `ci-out/`. |
| `ci/record.mjs` | CI: the public record: who is on each commit, and what issues and comments hold. |
| `ci/pr-comment.mjs` | CI: gathers the reports into one pull request comment, edited in place. |
| `readme-shots.mjs` | Retakes the pictures in the root README from the built site, into `.github/readme/`. |
| `build-map-extract.mjs`, `build-map-assets.mjs` | Authoring time: cut the offline map file and prepare the map library and styles. |

## One-off scripts

Kept as a record of what was run and why, each dated, in a folder by kind:

- `data-fixes/`: changes made to the data files.
- `research/`: probes and pulls made while researching.
- `github/`: setting up and adjusting the issue board, and rewording issues when the repo went public.
- `git/`: repository housekeeping, including the rewrite that put a no-reply address on every commit.
