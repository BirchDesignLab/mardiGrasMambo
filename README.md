# Parade Day (working name)

[![CI](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml/badge.svg)](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml)

Every Mardi Gras parade on the Mississippi Gulf Coast (Hancock, Harrison and Jackson counties) on one phone page. It works with no signal. **Not official**: parades get moved and rained out, so check each parade's own source on the day.

## Where it stands

Step 1, the smallest useful version, is built and **not yet live**. The target is to be live before the first parade of the 2027 season.

- A list of the season's 26 parades, and a page for each one: date and start time with its source and the date it was checked, the route in words, and the route on an offline map.
- Every date is labeled: confirmed (read on the organiser's or city's page), expected (worked out from the parade's usual slot), or last year's.
- Published street closures, bus changes and tow rules, each with its season and source, plus walking-distance rings around the route.
- A page for each busy day: every parade's roll time on one scale, and a two-parade check that shows both roll times, the gap and an estimated drive time between the towns (no traffic). It does not guess how long a parade lasts.
- Boxed-in streets: the streets a route cuts off from the rest of town, marked on the map and labeled as an estimate. With your location, whether you look to be on one, or which side of the route you are on.
- Sun at your back: for a daytime parade, which side of each street on the route has the sun behind you as you face the floats, worked out from the street's direction and the sun's position and labeled as an estimate.
- How far along: each stretch of the route with its distance from the start, and a button that says how far along the route you are. No clock times: nobody publishes how fast a parade moves.
- A window sign for a business on the route: a printable page with the parade, its date and source, how far along the route the door is, and a code that opens the page at that spot (once the page has its address). No guessed time.
- Places to sit nearby: named parks, squares and plazas beside each route, and any benches, from open map data, labeled so and shown on the map.
- Add to calendar, share a parade, share your spot.
- A route card for each traced parade: a small picture of the route, with no date on it, that a krewe, city or business can put on its own site, linking back. The code to copy appears once the page has its public address.
- A first-timer card: what to bring and what the words mean (labeled as common sense), and the rules each city posts for parade-goers with its source. Parade pages show their city's posted rules and where it says restrooms, medical help and lost-child help are. Only what a city posts; nothing guessed.
- For the wait and the walk back: throw bingo for kids, "Where I parked" (save your spot, then a distance, a direction and, with the compass, an arrow back; your position stays on the phone), and a night mode with a black screen and bigger type.
- After the first visit it works with no signal. A new version waits until the visitor taps Reload.
- A "Something wrong?" form and the small worker behind it. Built, not deployed; the form stays hidden until the worker has an address.

Not built yet: sightings, estimated times, parking reports, and the rest of the backend (Step 2). Open work is tracked as issues on the project board.

## Run it

Needs Node 22 or later. There are no dependencies to install.

```sh
npm test          # all tests
npm run check     # validate data/parades.json
npm run season    # print a season (node scripts/season.mjs 2027)
npm run build     # write dist/
npm run serve     # serve dist/ on this machine, http://localhost:4174/
```

The map needs files that are not in this repo. Without them the build still works and each parade page shows its route in words only. `site/map/README.md` says what they are and how to fetch them.

To try the "Something wrong?" form on this machine with nothing sent anywhere: `node scripts/serve-fake-reports.mjs`.

## Layout

| Path | What |
|---|---|
| `data/parades.json` | The parades, one entry each, with sources, checked dates and notices. |
| `data/route-defs.json` | Each route written as a start corner and "along this street to that one". |
| `data/routes/` | The traced route lines (GeoJSON). Each is `unreviewed` until checked by hand. |
| `data/site.json` | Name, tagline, the page's address and the report form's settings. |
| `data/drive-times.json` | Road distance and driving time between parade towns, worked out by `scripts/build-drive-times.mjs`. |
| `lib/` | The code: dates and seasons, the view model, the screens as HTML text, calendar files, links, offline caching, map data, route tracing, the report rules, the checkers. |
| `site/` | The page shell, styles, service worker and map glue that the build copies. |
| `worker/` | The report service, its own small project. `worker/README.md` has its go-live steps. |
| `scripts/` | Build, check, trace and serve tools, plus dated one-off scripts. See `scripts/README.md`. |
| `tests/` | Tests for all of the above, run with `npm test`. |

## Routes

Routes are traced from OpenStreetMap street data with no network calls. Once a year: download the state street file (see the top of `scripts/build-street-extract.mjs`), run that script, then `node scripts/trace-routes.mjs` and `node scripts/build-sit-down.mjs`. When a route fails, `node scripts/find-streets.mjs` shows how the open data spells a street and what it meets. To look at the lines: `node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`, then open `http://localhost:4173/`.

## Checks

CI runs four checks side by side on every pull request and every push to `main`, each with its own section on the run's summary page. On a pull request one comment gathers them all and is edited in place on each push. Nothing is installed: Node and Chrome come with the runner.

- **Code and data**: the tests, the data check, the build, a copy check over every tracked file (no em dashes or broken characters), and a check of the built site (no email addresses, phone numbers or local paths, "Not official" on the page).
- **Season dashboard**: a calendar of every parade, a timeline by county, how many dates are confirmed, reported or expected, how much of the yearly hand work is done (dates, route reviews, notices), how fresh the sources are, and what the change does to the data.
- **Phone budget**: what a phone saves on its first visit to work with no signal, gzipped, against a budget, and what the change adds or saves.
- **Real phone, then no signal**: headless Chrome loads the built site on throttled 4G with a slower CPU and times the list; then on two phone sizes, dark mode and a desktop it checks the page fits, says "Not official", passes basic accessibility checks and opens a parade on a tap. It ticks a bingo line, saves a parked spot and fakes a walk away to check the page points back, and turns night mode on and off. Then it switches the web server off and walks the list, a parade, a day and the About page from what the phone saved. Screenshots are kept with the run.

Each runs on its own too: `node scripts/ci/code.mjs`, `node scripts/ci/season-report.mjs`, `node scripts/ci/budget.mjs` and `node scripts/ci/phone.mjs` (the last two after `npm run build`).

Before publishing, by hand: `npm run build`, then `node scripts/check-dist.mjs <word list file>`.

## Rules for anything a visitor sees

- It is not official, and it says so.
- Every date shows its source and the date it was checked.
- Anything estimated is labeled as an estimate every time it appears.
- No claim of live tracking unless a real position is on the screen, with its age.
- First aid and lost-child stations appear only where an official source posts them.

## Free to run

No paid services. The page is static files; the report worker fits a free tier.

## Data credits

Map and street data: (c) OpenStreetMap contributors, Open Database License. Map styles from Protomaps basemaps (BSD-3-Clause). Parade dates, routes and notices come from each organiser's, city's and transit authority's own pages, linked from each entry.
