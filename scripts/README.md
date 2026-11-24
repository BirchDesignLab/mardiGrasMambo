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
| `serve-fake-reports.mjs` | Runs the report worker locally with everything outside it faked. |
| `build-street-extract.mjs` | Once a year: cuts the coast's streets out of the state OpenStreetMap file. |
| `trace-routes.mjs` | Traces every route in `data/route-defs.json` into `data/routes/`. |
| `find-streets.mjs` | Shows how the open data spells a street and what it meets. |
| `preview-routes.mjs`, `serve-preview.mjs` | A local page for looking at the traced lines. |
| `build-map-extract.mjs`, `build-map-assets.mjs` | Authoring time: cut the offline map file and prepare the map library and styles. |

## One-off scripts

Kept as a record of what was run and why, each dated, in a folder by kind:

- `data-fixes/`: changes made to the data files.
- `research/`: probes and pulls made while researching.
- `github/`: setting up and adjusting the issue board.
- `git/`: repository housekeeping.
