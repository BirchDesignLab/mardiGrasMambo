# Mardi Gras Mambo

**Every Mardi Gras parade on the Mississippi Gulf Coast, on one phone page that works with no signal.**

[![CI](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml/badge.svg)](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-2ea44f)
![Offline core: under 120 KB](https://img.shields.io/badge/offline%20core-under%20120%20KB-2ea44f)
![Cost to run: $0](https://img.shields.io/badge/cost%20to%20run-%240-2ea44f)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-2ea44f)](LICENSE)

26 parades, 14 towns, 3 counties (Hancock, Harrison and Jackson), from the first Saturday of January to the weekend after Fat Tuesday. One page tells you when each one rolls, where it goes, which streets it cuts off, and where the date came from.

**Not official.** Parades get moved and rained out. The page links each parade's own source and tells you to check it on the day. "Mardi Gras Mambo" is a working title.

<p align="center">
  <img src=".github/readme/list.png" width="24%" alt="The list of parades, each with its town, date, time and a Confirmed or Expected label">
  <img src=".github/readme/map.png" width="24%" alt="A parade's route on the offline map, with start and end dots, direction arrows, boxed-in streets and walking-time rings">
  <img src=".github/readme/day.png" width="24%" alt="A day page: six parades in six towns on one time scale">
  <img src=".github/readme/parade-dark.png" width="24%" alt="A parade page in dark mode, showing the date, its label, sources and checked date">
</p>

## Why

Parade information on the Coast is scattered across krewe pages, city notices, news lists and transit alerts, and they disagree. On the route, the phone network sags under the crowd right when you need it. So this is one page that:

- **loads once, then needs no signal.** Everything, the map included, is saved on the phone after the first visit.
- **never bluffs.** Every date is labeled Confirmed (read on the organiser's or city's page) or Expected (worked out from the parade's usual slot), with its source and the date it was checked. Every estimate says it is one, every time.
- **costs nothing.** No accounts, no ads, no tracking, no paid services. Static files and one small optional worker.

## What it does

**Planning the day**

- The season's list, filtered by city, day or night, kids, pets, walking, golf carts, jeeps.
- A page for each busy day with every roll time on one scale, and a two-parade check: both roll times, the gap, and an estimated drive between the towns (no traffic). It does not guess how long a parade lasts.
- Add to calendar. Share a parade.
- A first-timer card: what to bring, what the words mean (labeled as common sense), and the rules each city posts for parade-goers, with the source.

**Getting there**

- The route in words and on an offline map, with the way it rolls.
- Published street closures, bus changes and tow rules, each with its season and source.
- Walking rings at about 5, 10 and 15 minutes from the route.
- Boxed-in streets: the streets a route cuts off from the rest of town while it runs, labeled as an estimate. With your location, whether you look to be on one, and which side of the route you are on.

**Picking a spot**

- Sun at your back: for a daytime parade, which side of each street has the sun behind you as you face the floats.
- Places to sit: named parks, squares and plazas beside the route, and any benches, from open map data.
- How far along: each stretch with its distance from the start, and a button that says how far along the route you are standing. No clock times, because nobody publishes how fast a parade moves.
- Share your spot, so the people meeting you open the page at that point on the route.
- Where a city posts them: restrooms, medical help and lost-child help. Only what is posted; nothing guessed.

**The wait and the walk back**

- Throw bingo for kids.
- Where I parked: save the spot, then get a distance, a direction and, with the compass, an arrow back. The position stays on the phone.
- Night mode: a black screen and bigger type.

**For krewes, cities and businesses**

- A route card: a small picture of the route, with no date on it to go stale, to put on your own site.
- A window sign for a business on the route: a printable page with the parade, its date and source, how far along the route the door is, and a code that opens the page at that spot. No guessed time.

**When something is wrong**

- A "Something wrong?" form on every parade page, with a small worker behind it that asks for no name and stores nothing about the sender.

## How it is built

| | |
|---|---|
| **No framework, no bundler, no dependencies** | Plain HTML, CSS and JavaScript modules. `package.json` has no `dependencies` and nothing to install. |
| **Small** | A phone saves about 85 KB gzipped to work offline, against a budget of 120 KB that CI enforces. The map (about 8 MB, one file for the whole coast) is saved after the first visit. |
| **Offline first** | A service worker saves the page, the data and the map. A new version waits until the visitor taps Reload, so the page never changes under a thumb. |
| **Routes traced from words** | Each route is written down as a start corner and "along this street to that one", then traced over OpenStreetMap street data by a script, with no network calls. About 46 route miles so far. |
| **One data file** | `data/parades.json` holds every parade, source and notice. A checker refuses a date whose weekday is wrong or whose source or checked date is missing. |
| **Tested where it runs** | More than 400 tests, plus headless Chrome on throttled 4G, four screen sizes, and then with the web server switched off. |

## The rules it keeps

- It is not official, and it says so on every screen.
- Every date shows its source and the date it was checked.
- Anything estimated is labeled as an estimate every time it appears.
- No claim of live tracking unless a real position is on the screen, with its age.
- First aid and lost-child stations appear only where an official source posts them.
- No individual is named anywhere in this repository. Krewes, cities and stations are.

## Where it stands

Everything above is built and tested. **It is not live yet.** The target is to be live before the first parade of the 2027 season (expected Sat, Jan 2, 2027).

- Dates: most 2027 dates are still Expected, because most organisers have not published yet. They get rechecked as the season's pages go up.
- Routes: 25 of the 26 parades have a route in words or on the map. Each traced line is marked `unreviewed` until it has been checked by hand; the ones traced from earlier years' maps still are.
- The report form stays hidden until its worker has an address.
- Not built: sightings from the route, estimated times shown as a window, and parking reports.

Open work is tracked in the [issues](https://github.com/BirchDesignLab/mardiGrasMambo/issues).

## Run it

Needs Node 22 or later. There is nothing to install.

```sh
npm test          # all tests
npm run check     # validate data/parades.json
npm run season    # print a season (node scripts/season.mjs 2027)
npm run build     # write dist/
npm run serve     # serve dist/ at http://localhost:4174/
```

The map needs files that are not in this repo. Without them the build still works and each parade page shows its route in words only. [`site/map/README.md`](site/map/README.md) says what they are and how to fetch them.

To try the "Something wrong?" form on your machine with nothing sent anywhere: `node scripts/serve-fake-reports.mjs`.

## Layout

| Path | What |
|---|---|
| `data/parades.json` | The parades, one entry each, with sources, checked dates and notices. |
| `data/route-defs.json` | Each route written as a start corner and "along this street to that one". |
| `data/routes/` | The traced route lines (GeoJSON), with boxed-in streets and places to sit. |
| `data/drive-times.json` | Road distance and driving time between parade towns. |
| `data/site.json` | Name, the short name under a home-screen icon, tagline, the page's address and the report form's settings. |
| `lib/` | The code: dates and seasons, the view model, the screens as HTML text, calendar files, links, offline caching, map data, route tracing, sun, distances, the report rules, the checkers. |
| `site/` | The page shell, styles, service worker and map glue that the build copies. |
| `worker/` | The report service, its own small project. See [`worker/README.md`](worker/README.md). |
| `scripts/` | Build, check, trace and serve tools, plus dated one-off scripts. See [`scripts/README.md`](scripts/README.md). |
| `tests/` | Tests for all of the above. |

## Yearly upkeep

Routes barely change, so they are stored once with their year and carried forward. Each season needs:

1. **Dates.** Reread each organiser's or city's page and mark the date Confirmed, with the day it was checked.
2. **Notices.** Reread the closure, bus and tow pages.
3. **Streets, once.** Download the state street file (see the top of `scripts/build-street-extract.mjs`), then run that script, `node scripts/trace-routes.mjs`, `node scripts/build-boxed-in.mjs` and `node scripts/build-sit-down.mjs`.

When a route fails to trace, `node scripts/find-streets.mjs` shows how the open data spells a street and what it meets. To look at the lines: `node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`, then open `http://localhost:4173/`.

CI prints how much of this is done on every pull request.

## Checks

CI runs five checks side by side on every pull request and every push to `main`. On a pull request, one comment gathers them all and is edited in place on each push. Nothing is installed: Node and Chrome come with the runner.

- **Code and data**: the tests, the data check, the build, a copy check over every tracked file (no em dashes or broken characters), and a check of the built site (no email addresses, phone numbers or local paths, "Not official" on the page).
- **Season dashboard**: a calendar of every parade, a timeline by county, how many dates are confirmed or expected, how much of the yearly hand work is done, how fresh the sources are, and what the change does to the data.
- **Phone budget**: what a phone saves on its first visit, gzipped, against the budget, and what the change adds or saves.
- **Real phone, then no signal**: headless Chrome loads the built site on throttled 4G with a slower CPU and times the list. On two phone sizes, dark mode and a desktop it checks that the page fits, says "Not official", passes basic accessibility checks and opens a parade on a tap. It ticks a bingo line, saves a parked spot, fakes a walk away and checks the page points back. Then it switches the web server off and walks the list, a parade, a day and the About page from what the phone saved.
- **Public record**: what a public repo shows besides its files. Every commit the change adds must carry a no-reply address and no email address or local path; the whole history and every issue, pull request and comment are read the same way and reported.

Each runs on its own too: `node scripts/ci/code.mjs`, `node scripts/ci/season-report.mjs`, `node scripts/ci/budget.mjs`, `node scripts/ci/phone.mjs` (those two after `npm run build`) and `node scripts/ci/record.mjs`.

## Spot a mistake?

A wrong date, a moved route, a closure that is missing: [open an issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose) and link the page you read it on. A source is what turns Expected into Confirmed.

## Licence

The code is under the [MIT License](LICENSE). The traced routes, boxed-in streets and places to sit in `data/routes/`, and the drive times, are worked out from OpenStreetMap data and carry its Open Database License. Parade dates and notices are facts read from the pages each entry links; check them there before relying on them.

## Credits

Map and street data: (c) OpenStreetMap contributors, Open Database License. Map styles from Protomaps basemaps (BSD-3-Clause). Map drawing by MapLibre GL JS and PMTiles (both BSD-3-Clause). Parade dates, routes and notices come from each organiser's, city's and transit authority's own pages, linked from each entry.
