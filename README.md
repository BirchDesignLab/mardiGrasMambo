# Mardi Gras Mambo

**Every Mardi Gras parade from Shreveport to Grand Isle and from Lake Charles to Gulf Shores, on one phone page that keeps working when the signal dies.**

Live at **[mardigrasmambo.app](https://mardigrasmambo.app/)**. <!-- facts:promise -->Free, no ads, no accounts.<!-- /facts -->

[![CI](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml/badge.svg)](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-2ea44f)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)](LICENSE)

<p align="center">
  <img src=".github/readme/list.png" width="24%" alt="The top of the list: the days to the next parade, then that parade with its date, usual time, town and Expected label">
  <img src=".github/readme/map.png" width="24%" alt="A parade's route on the offline map, with start and end dots, direction arrows, boxed-in streets and walking-time rings">
  <img src=".github/readme/day.png" width="24%" alt="A day page: six parades in six towns on one timeline, spaced by the time between them">
  <img src=".github/readme/parade-dark.png" width="24%" alt="A parade page in dark mode, showing the date, the published time and its Confirmed label">
</p>

| <!-- facts:parades -->more than 350<!-- /facts --> | <!-- facts:places -->more than 130<!-- /facts --> | <!-- facts:regions -->13 regions<!-- /facts --> | <!-- facts:routes -->more than 110<!-- /facts --> | <!-- facts:core -->about 160 KB<!-- /facts --> | 0 |
|:---:|:---:|:---:|:---:|:---:|:---:|
| parades | towns | <!-- facts:states -->in 3 states<!-- /facts --> | routes drawn from words | to work with no signal | runtime dependencies |

**Try it in a minute.** Open the page, pick a region, open a parade. Now turn on Airplane Mode and close the browser. Open it again: the list, the parade, its day and its map are all still there.

## The problem

A parade route is where a phone is least useful. The crowd packs the same few blocks, the network sags, and the one fact you need (did it move? which street? how do I get back to the car?) is on a krewe page, a city notice, a news list or a transit alert that will not load. Those sources often disagree with each other anyway.

So this is one page. It loads once. After that it needs no signal at all.

Four problems stood in the way.

## 1. The signal dies exactly when you need it

The first visit installs a service worker, and what a phone keeps is split into packs, each file listed with its SHA-256 hash and size:

- **The core**: the page, styles, code and fonts, <!-- facts:core -->about 160 KB<!-- /facts --> gzipped against a <!-- facts:budget -->160 KB<!-- /facts --> budget. CI fails any change that breaks it.
- **A region**: its parades, routes and notices, saved when you pick it.
- **One route's map**: a small vector tile file cut for that route alone, saved when you open a parade on it.

The page saves nothing on its own: it asks the worker for a pack, and the worker checks every file against its hash before it counts as saved. An update installs only when every file of every saved pack has arrived and passed; otherwise the old version keeps running. A new version never replaces the page under your thumb.

CI proves it on every change: headless Chrome on throttled 4G with a slowed CPU, then the web server switched off, then a browser restart, then the page walked again from what it saved.

## 2. Nobody publishes a route as map data

They publish a picture, or a sentence. So each route here is written the way a person reads it: a start corner, then "along this street to that one". This is the Biloxi route the map picture above shows:

```json
"start": { "street": "Main Street", "cross": "Esters Boulevard" },
"legs": [
  { "along": "Main Street",     "to": "Beach Boulevard" },
  { "along": "Beach Boulevard", "to": "Lameuse Street" },
  { "along": "Lameuse Street",  "to": "Washington Loop" },
  { "along": "Washington Loop", "to": "Reynoir Street" },
  { "along": "Reynoir Street",  "to": "Howard Avenue" },
  { "along": "Howard Avenue",   "to": "Porter Avenue" },
  { "along": "Porter Avenue",   "to": "Beach Boulevard" }
]
```

A tracer finds each corner in OpenStreetMap street data and walks the street between them. No network, no hand-drawn lines. New Orleans routes are written from the City Council's street-by-street text and checked against it by script; Mobile's are read off the City's own route maps by their street labels. From each line the build works out the rest:

- **Boxed-in streets**: the streets that cannot reach the rest of town without crossing the route while it runs. Labeled as an estimate.
- **Walking rings** at about 5, 10 and 15 minutes from the route. Also an estimate.
- **Sun at your back**: for a parade that rolls in daylight, which side of each street puts the sun behind you.
- **Places to sit**: named parks, squares, plazas and benches beside the route, from open map data.
- **How far along**: each stretch's distance from the start, and a button that says how far along the route you are standing. No clock times: nobody publishes how fast a parade moves.

Every traced line says "Not yet checked by someone who knows the route" until a person has compared it with its sources. How the tracer works and what it gets wrong: [docs/how-it-works.md](docs/how-it-works.md#how-a-route-gets-traced).

## 3. The sources disagree

So no date on this page pretends. Each one is labeled, and shows its source and the day it was checked:

| Label | Means |
|---|---|
| **Confirmed** | Read on the organizer's, city's or transit authority's own page. |
| **Expected** | Not confirmed there yet: another source, such as a news list, gives it, or it is worked out from the parade's usual slot ("the Saturday before Fat Tuesday"). |

When sources contradict, the disagreement is recorded, never settled silently. The data checker refuses a Confirmed date without an organizer, city or transit source, a date off the parade's usual slot with no written reason, and any entry with no source or no checked date.

## 4. A season of facts, kept with almost no hand work

More than three hundred parades would mean a person retyping schedules every winter. Instead:

- **The Season data bot** reads the published schedules, applies written agreement rules, and opens one pull request with every change and its source. Possible new parades are listed for a yes or no, never added. Twice a week in season.
- **The source watcher** rereads every source page weekly and keeps one issue saying which changed, which dates on them differ from the data, and which it could not read.
- **The season dashboard** on every pull request shows a calendar of every parade, how many dates are confirmed, and how fresh each source is.

What is left by hand is about 20 hours a season, month by month in [docs/season-checklist.md](docs/season-checklist.md).

```mermaid
flowchart LR
  pages["Organizer, city and<br/>transit pages"] --> bot["Season data bot<br/>and source watcher"]
  bot --> pr["A pull request,<br/>every change sourced"]
  words["Routes in words"] --> tracer["Tracer, on<br/>OpenStreetMap streets"]
  pr --> build["Build: checked data,<br/>packs, hashes"]
  tracer --> build
  build --> phone["The phone,<br/>no signal needed"]
```

## What else it does

**Planning the day.** The season's list, filtered by town, day or night, kids, pets, walking, golf carts and jeeps, with the season as a calendar on top. A page for each busy day with every roll time on one scale. Today: the parades still to roll, first. A two-parade check: both roll times, the gap, and an estimated drive between the towns. Add to calendar. Share a parade.

**Getting there.** Published street closures, bus changes and tow rules, each with its season and source. Restrooms, medical help and lost-child help only where a city posts them.

**On the route.** On a parade's day, what other people saw of the front and the end of the parade and parking reports from the last 30 minutes, each with its age, never as an arrival time. Share your spot, so friends open the page at your point on the route. Throw bingo for the kids.

**The walk back.** Save where you parked, then get a distance, a direction and, with the compass, an arrow back. The position never leaves the phone.

**For everyone else.** Each parade has its own address (`/p/<id>/`) with a preview picture for shared links. Programs can read the same facts as plain files under `/feed/v1/` ([docs/feed.md](docs/feed.md)). A krewe or city can put a route card on its own site; a business on the route can print a window sign with a code that opens the page at its door.

**Light or dark**, following the phone, with a switch to pick one.

**Next, built and tested behind flags** (off on the live page until each is ready): my block, printable season sheets for each town, the forecast at the start of each parade from the National Weather Service, near here, what changed, an embed for other sites, and a TV display of the day's parades.

## What it will not do

- Claim to be official.
- Show a parade's position unless a real position is on the screen, with its age.
- Show an estimate without the word "estimate" beside it.
- Put a first aid or lost-child station on the map that no official source posted.
- Ask for an account, show ads, or track you. There is no analytics code in it.

## How it is built

| | |
|---|---|
| **Nothing to install** | Plain HTML, CSS and JavaScript modules. The default build serves the modules separately. When any feature with its own modules is on, the pinned esbuild tool combines the phone modules so they fit offline. The app needs no framework or runtime dependencies. Node's standard library does the rest, down to the OpenStreetMap file reader and the QR code encoder. |
| **Small** | The build minifies the code with esbuild (pinned in `tools/minify/`) and the stylesheet, and thins each route line to within about three feet as an encoded polyline; the repo keeps all of it readable. A feature that is switched off is a pack of its own, outside the core; a feature that is on is part of the core. |
| **Plain data** | Every parade, run, source and notice is a JSON file under `data/regions/`, one folder per region. [docs/data-format.md](docs/data-format.md) describes every field. Regions are data, never code. |
| **Tested where it runs** | Unit tests (<!-- facts:tests -->more than 2300<!-- /facts -->), then ten checks on every pull request, below. |
| **Free to run** | Static files, plus one small worker on a free tier for the report form, sightings, parking reports and an hourly forecast pull. The page works with that backend down. |

The parts and how they fit: [docs/how-it-works.md](docs/how-it-works.md).

## Checks

CI runs ten checks side by side on every pull request and every push to `main`, gathered into one comment edited in place on each push. A pull request from a branch here also gets its own preview of the page ([docs/deploy.md](docs/deploy.md#previews)).

| Check | What it proves |
|---|---|
| **Code and data** | The tests, the data check, the build, and copy checks over every tracked file and the built site (no em dashes, broken characters, email addresses, phone numbers or local paths). |
| **Season dashboard** | A calendar of every parade, a timeline by county, confirmed against expected, the yearly hand work done, how fresh the sources are, and what the change does to the data. |
| **Phone budget** | What a phone saves on its first visit, gzipped, against the budget, and what the change adds. |
| **Real phone, then no signal** | Throttled 4G and a slower CPU, two phone sizes, dark mode and a desktop: the page fits, passes basic accessibility checks and opens a parade on a tap. Then the server goes off and the page is walked from what it saved. |
| **Every flag on** | The same run on a build with every flag on, so unfinished work is tested too. |
| **Offline drill, flags off and on** | Save a parade, update, go offline, restart the browser, reopen, and check that a failed install leaves the saved copy untouched. [docs/offline-drill.md](docs/offline-drill.md) is the same drill by hand on an iPhone. |
| **Live features on a faked parade day** | The real backend code with storage in memory: the buttons show only on the day, your own sighting is kept out of the crowd's count, a parking report fades after 30 minutes, and the page says what it should with the backend down and with no signal. |
| **Database migrations** | Every migration in `worker/migrations/`, in order, over tables made by hand and on an empty database. |
| **Public record** | Every new commit carries a no-reply address; the whole history and every issue and comment are read for addresses and local paths. |

Each runs on its own too: `node scripts/ci/code.mjs`, `node scripts/ci/season-report.mjs`, `node scripts/ci/budget.mjs`, `node scripts/ci/phone.mjs`, `node scripts/ci/offline-drill.mjs`, `node scripts/ci/live.mjs` (those four after `npm run build`; after `node scripts/build-site.mjs --flags=all`, the phone run is the flags check), `node scripts/deploy/migrations-check.mjs` (after `npm ci --prefix tools/deploy`) and `node scripts/ci/record.mjs`.

## Run it

Needs Node 22 or later. The page installs nothing.

```sh
npm test          # every test
npm run check     # validate the data
npm run season    # print the season (or: node scripts/season.mjs 2027)
npm run build     # write dist/
npm run serve     # serve dist/ at http://localhost:4174/
```

For the minified build CI makes, run `npm ci --prefix tools/minify --ignore-scripts` once; without it the build still works, unminified. The map needs files that are not in this repo, for license reasons: without them each parade shows its route in words, and [site/map/README.md](site/map/README.md) says how to fetch them. To try the "Something wrong?" form with nothing sent anywhere: `node scripts/serve-fake-backend.mjs`.

## Spot a mistake?

A wrong date, a moved route, a missing closure: [open an issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose) and link the page where you read the right answer. A link to the organizer's, city's or transit authority's own page is what turns Expected into Confirmed. No GitHub account? Every parade page has a "Something wrong?" form that asks for no name.

Want to fix it yourself? [CONTRIBUTING.md](CONTRIBUTING.md) walks through changing a date, start to finish, in the browser.

## Where it stands

Live since Thu, Dec 10, 2026, ahead of the first parade of the 2027 season (expected Sat, Jan 2, 2027). How many dates are Confirmed changes every week: see About on the page, or run `npm run season`.

- **Places.** Regions grouped by state on the first screen, each with its own address (`/mississippi/coast/`) and each state with a page of its own (`/louisiana/`). Louisiana: the New Orleans area, the Bayou and River Parishes, Baton Rouge and the Florida Parishes, Acadiana, Southwest Louisiana, and North and Central Louisiana. Mississippi: the Gulf Coast, the Pine Belt and Meridian, and North Mississippi. Alabama: Mobile and Baldwin County, North Alabama, Central Alabama and the Wiregrass. Each region downloads only when it is picked.
- **Dates.** Rechecked as each season's pages go up. Many stay Expected until the organizer or city publishes. New Orleans dates are as reported by the tourism lists until the City Council's motion in January.
- **Routes.** <!-- facts:routes -->more than 110<!-- /facts --> are drawn; the rest show their route in words where a source gives one. A drawn route stays marked unreviewed until someone who knows it has checked it.
- **Live reports.** Sightings and parking reports run at api.mardigrasmambo.app. With no answer the page says so; one report shows as one report, never as a clock time.
- **Not built yet.** Estimated times, shown as a window.

How a change reaches the live page: [docs/deploy.md](docs/deploy.md). Open work: the [issues](https://github.com/BirchDesignLab/mardiGrasMambo/issues).

## Use it for another region

The page code names no place. Regions, counties, towns and the tagline live in the data files; another carnival region needs new data, its state's street file and a map cut, and outside US Central time, the time zone rules in two files. [docs/how-it-works.md](docs/how-it-works.md#use-it-for-another-region) lists every place to change.

## License

The code is under the [MIT License](LICENSE). The traced routes, boxed-in streets and places to sit in `data/routes/`, and the drive times, are worked out from OpenStreetMap data and carry its Open Database License. Parade dates and notices are facts read from the pages each entry links; check them there before relying on them.

## Credits

Map and street data: (c) OpenStreetMap contributors, Open Database License. Map styles from Protomaps basemaps (BSD-3-Clause). Map drawing by MapLibre GL JS and PMTiles (both BSD-3-Clause). Forecasts from the National Weather Service. Parade dates, routes and notices come from each organizer's, city's and transit authority's own pages, and from news lists where those are all there is, linked from each entry.

"Mardi Gras Mambo" (short name "Mambo", the name under the home-screen icon) is a working title.
