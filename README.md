# Mardi Gras Mambo

**Mardi Gras parades across Louisiana, on the Mississippi Gulf Coast and in Mobile, on one phone page that keeps working when the signal dies.**

Parades get moved and rained out, so every parade links its own source: check it on the day.

<!-- facts:promise -->Free, no ads, no accounts.<!-- /facts -->

[![CI](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml/badge.svg)](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-2ea44f)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)](LICENSE)

<p align="center">
  <img src=".github/readme/list.png" width="24%" alt="The top of the list: the days to the next parade, then that parade with its date, usual time, town and Expected label">
  <img src=".github/readme/map.png" width="24%" alt="A parade's route on the offline map, with start and end dots, direction arrows, boxed-in streets and walking-time rings">
  <img src=".github/readme/day.png" width="24%" alt="A day page: six parades in six towns on one timeline, spaced by the time between them">
  <img src=".github/readme/parade-dark.png" width="24%" alt="A parade page in dark mode, showing the date, the published time and its Confirmed label">
</p>

**Status: live at [mardigrasmambo.app](https://mardigrasmambo.app/) since Thu, Dec 10, 2026, ahead of the first parade of the 2027 season (expected Sat, Jan 2, 2027).** Routes and dates are still being checked on the ground; every one is labeled with its source and how sure it is.

## The problem

Parade facts are scattered: krewe pages, city notices, news lists, transit alerts. They disagree with each other. Then, on the route, the phone network sags under the crowd at the exact moment you need it.

So this is one page. It loads once. After that it needs no signal at all, the map included.

## Words in, a line on the map out

Nobody publishes parade routes as map data. They publish a picture, or a sentence. So each route here is written the way a person reads it: a start corner, then "along this street to that one". This is the Biloxi route that the map picture above shows:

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

A script finds each corner in OpenStreetMap street data and walks the street between them. No network, no hand-drawn lines. From that one line the build works out the rest:

- **Boxed-in streets.** The streets that cannot reach the rest of town without crossing the route while it runs. Labeled as an estimate.
- **Walking rings** at about 5, 10 and 15 minutes from the route, in a straight line. Also labeled as an estimate.
- **Sun at your back.** For a parade that rolls while the sun is up, which side of each street puts the sun behind you as you face the floats.
- **Places to sit.** Named parks, squares and plazas beside the route, and mapped benches, from open map data.
- **How far along.** Each stretch with its distance from the start, and a button that tells you how far along the route you are standing. No clock times: nobody publishes how fast a parade moves.

How the tracing works, and what it gets wrong: [docs/how-it-works.md](docs/how-it-works.md).

## Every date says where it came from

A date on this page is one of two things, and it always says which:

| Label | Means |
|---|---|
| **Confirmed** | Read on the organizer's, city's or transit authority's own page. |
| **Expected** | Not confirmed there yet. Either another source, such as a news list, gives the date, or it is worked out from the parade's usual slot ("the Saturday before Fat Tuesday"). |

Each date also shows its source and the day it was checked. A date worked out from the slot has no source of its own yet, so the page shows last season's date and sources instead, and says so. The data checker refuses a Confirmed date without an organizer, city or transit source, a date that does not fall on the parade's usual slot (unless a written reason says why), and any entry with no source or no checked date.

## What else it does

**Planning the day.** The season's list, filtered by town, day or night, kids, pets, walking, golf carts and jeeps, with the season as a calendar on top. A time published for the season is set in large type; a time that is not published yet is set plain, with the words that say what it is ("usual time", or "Time not published" and when it rolled before). A page for each busy day with every roll time on one scale. Today: the day's parades, the ones still to roll first. A two-parade check: both roll times, the gap, and an estimated drive between the towns (no traffic). Add to calendar. Share a parade.

**Pages, previews and the feed.** Each parade has its own address at `/p/<id>/`, and each region has one too, such as `/coast/`. Shared links can show a preview picture. Programs and other sites can read the same facts as plain files under `/feed/v1/`. [docs/feed.md](docs/feed.md) lists them.

**Getting there.** Published street closures, bus changes and tow rules, each with its season and source. Restrooms, medical help and lost-child help only where a city posts them. Nothing guessed.

**On the route.** Share your spot, so the people meeting you open the page at that point on the route. Throw bingo for the kids.

**The walk back.** Where I parked: save the spot, then get a distance, a direction and, with the compass, an arrow back. The position never leaves the phone.

**Light or dark.** The page follows the phone's setting. The switch in the header picks one instead, and the phone keeps that choice.

<details>
<summary><b>For krewes, cities and businesses</b></summary>

- **Route card.** A small picture of a parade's route, with no date on it to go stale, to put on your own site.
- **Window sign.** A printable page for a business on the route: the parade, its date and source, how far along the route the door is, and a code that opens the page at that spot. No guessed time.

</details>

<details>
<summary><b>First time at a parade?</b></summary>

A first-timer card covers what to bring and what the words mean (labeled as common sense), plus the rules each city posts for parade-goers, with the source.

</details>

## What it will not do

- Claim to be official.
- Show a parade's position unless a real position is on the screen, with its age.
- Show an estimate without the word "estimate" beside it.
- Put a first aid or lost-child station on the map that no official source posted.
- Ask for an account, show ads, or track you. There is no analytics code in it.

## Spot a mistake?

A wrong date, a moved route, a missing closure: [open an issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose) and link the page where you read the right answer. A link to the organizer's, city's or transit authority's own page is what turns Expected into Confirmed.

No GitHub account? Every parade page has a "Something wrong?" form that needs no account and asks for no name.

Want to fix it yourself? [CONTRIBUTING.md](CONTRIBUTING.md) walks through changing a date, start to finish.

## How it is built

| | |
|---|---|
| **Nothing to install** | Plain HTML, CSS and JavaScript modules. No framework, no bundler, and `package.json` lists no dependencies. Node's standard library does the rest, down to the OpenStreetMap file reader and the QR code encoder. |
| **Small** | What a phone must save to work offline is <!-- facts:core -->about 145 KB<!-- /facts --> gzipped today, against a <!-- facts:budget -->160 KB<!-- /facts --> budget that CI fails a change for breaking. The build minifies the browser code with esbuild (pinned in `tools/minify/`) and the stylesheet, and the route lines thinned to within about three feet and written as encoded polylines; the repo keeps all of it readable. A feature still behind a flag is a pack of its own, not in the core. Each route group's map is a small file of its own (parades on the same route share one), saved only when a visitor opens a parade that needs it or saves the day, so a weak signal cannot stop the core from installing. |
| **Never changes under your thumb** | A new version waits until you tap Reload. |
| **Plain data files** | Every parade, run, source and notice is a JSON file under `data/regions/`, one folder per region. [docs/data-format.md](docs/data-format.md) describes every field. |
| **Tested where it runs** | Unit tests (<!-- facts:tests -->more than 2200<!-- /facts -->). Then CI loads the built page in headless Chrome on throttled 4G, at phone and desktop sizes, switches the web server off, and walks the page again from what the phone saved. |
| **Free to run** | Static files, plus one small worker for the report form, sightings, parking reports and an hourly forecast pull from the National Weather Service, on a free tier. |

The parts and how they fit: [docs/how-it-works.md](docs/how-it-works.md).

## Run it

Needs Node 22 or later. The page installs nothing. For the minified build CI makes, run `npm ci --prefix tools/minify --ignore-scripts` once; without it the build still works, unminified.

```sh
npm test          # every test
npm run check     # validate the data
npm run season    # print the season (or: node scripts/season.mjs 2027)
npm run build     # write dist/
npm run serve     # serve dist/ at http://localhost:4174/
```

The map needs files that are not in this repo, for license reasons. Without them the build still works and each parade shows its route in words. [site/map/README.md](site/map/README.md) says how to fetch them.

To try the "Something wrong?" form on your machine with nothing sent anywhere: `node scripts/serve-fake-backend.mjs`.

## Checks

CI runs ten checks side by side on every pull request and every push to `main`. On a pull request from a branch in this repository, one comment gathers them all and is edited in place on each push. Node and Chrome come with the runner; the only installs are the pinned minifier, for the builds, and the pinned deploy tool, for the migrations check. A pull request from a branch in this repository also gets a page preview ([docs/deploy.md](docs/deploy.md#previews)).

- **Code and data**: the tests, the data check, the build, a copy check over every tracked file (no em dashes or broken characters), and a check of the built site (no email addresses, phone numbers or local paths).
- **Season dashboard**: a calendar of every parade, a timeline by county, how many dates are confirmed or expected, how much of the yearly hand work is done, how fresh the sources are, and what the change does to the data.
- **Phone budget**: what a phone saves on its first visit, gzipped, against the budget, and what the change adds or saves.
- **Real phone, then no signal**: headless Chrome loads the built site on throttled 4G with a slower CPU and times the list. On two phone sizes, dark mode and a desktop it checks that the page fits, passes basic accessibility checks (text contrast among them) and opens a parade on a tap. It taps the light and dark switch and checks the dark page, ticks a bingo line, saves a parked spot, fakes a walk away and checks the page points back. Then it switches the web server off and walks the list, a parade, a day and the About page from what the phone saved.
- **Offline drill, and the same with every flag on**: saves a parade, updates, goes offline, restarts the browser and reopens, and checks that a failed install leaves the saved copy untouched. [docs/offline-drill.md](docs/offline-drill.md) is the drill by hand on an iPhone.
- **Live features on a faked parade day**: headless Chrome opens a parade page on that parade's date, with the phone placed on its route, next to the real backend code with storage in memory. It checks the sighting and parking buttons show only on the day, that your own sighting is taken out of the crowd's count, what the page says is sent, that a parking report shows and then fades after 30 minutes, and what the page says with the backend down and with no signal. With the map in the build, it also checks the marks reach the map.
- **Every flag on**: the site built with every flag in `data/flags.json` on, through the same phone run, so unfinished work behind a flag is tested too.
- **Database migrations**: every numbered migration in `worker/migrations/`, in order, on a local database, once over tables made by hand and once on an empty one.
- **Public record**: what a public repo shows besides its files. Every commit the change adds must carry a no-reply address and no email address or local path; the whole history and every issue, pull request and comment are read the same way and reported.

Each runs on its own too: `node scripts/ci/code.mjs`, `node scripts/ci/season-report.mjs`, `node scripts/ci/budget.mjs`, `node scripts/ci/phone.mjs`, `node scripts/ci/offline-drill.mjs`, `node scripts/ci/live.mjs` (those four after `npm run build`; after `node scripts/build-site.mjs --flags=all`, the phone run is the flags check), `node scripts/deploy/migrations-check.mjs` (after `npm ci --prefix tools/deploy`, the one install, used only for deploys) and `node scripts/ci/record.mjs`.

## Use it for another region

The page code names no place. Regions, counties, towns and the tagline live in the data files. Moving to another place means new data, a different OpenStreetMap state file, two map boxes and a few file names in the scripts, and, outside US Central time, the time zone rules in two files. [docs/how-it-works.md](docs/how-it-works.md#use-it-for-another-region) lists every place to change.

## Where it stands

Everything above is built and tested. The page is live at [mardigrasmambo.app](https://mardigrasmambo.app/) (since Thu, Dec 10, 2026). [docs/deploy.md](docs/deploy.md) says how a change reaches it and whether deploys are on. How many dates are Confirmed and how many are Expected changes every week: see About on the page, or run `npm run season`.

- **Places.** <!-- facts:parades -->more than 320<!-- /facts --> parades in eight regions across three states, picked on the first screen: the Mississippi Gulf Coast; Mobile and Baldwin County; and in Louisiana, the New Orleans area, the Bayou and River Parishes, Baton Rouge and the Florida Parishes, Acadiana, Southwest Louisiana, and North and Central Louisiana. Each region's parades and map download only when it is picked.
- **Dates.** Dates are rechecked as each season's pages go up. Many stay Expected until the organizer or city publishes. New Orleans dates are as reported by the tourism lists until the City Council's motion in January.
- **New Orleans and Mobile.** Their parades come from the published schedules by script (`scripts/agree-sources.mjs --seed`), with no hand typing. New Orleans routes are written from the City Council's street-by-street text and checked by script against it (`scripts/routes-from-blocks.mjs`). Mobile's routes are read by script off the City of Mobile's route maps, placed on the street data by the maps' own street labels, and checked against each map's route line (`scripts/routes-from-maps.mjs`). Parades in the other towns carry the last published dates until their towns publish, so those dates show as Expected. Their routes are traced from the route as written, or from a published route map, where a source gives one, and stay in words otherwise. Mobile's and New Orleans' posted parking, towing, transit and conduct rules, and New Orleans' first aid stations, are on each parade's page, read from the cities' and transit authorities' own pages.
- **Routes.** <!-- facts:routes -->more than 70<!-- /facts --> route lines are drawn; the other parades show their route in words. A traced line is marked unreviewed until someone who knows the route has checked it, and until then the page says so. A route that cannot be traced stays in words.
- **Report form.** It sends to the backend's database, read on the admin screen. It shows whenever the backend is set.
- **Sightings and parking reports.** The backend for both is built and deployed at api.mardigrasmambo.app. On a parade's day the page shows what people saw of the front and the end of the parade, and parking reports from the last 30 minutes, each with its age, when the backend answers. With no answer it says so. One report shows as one report ("1 report, not confirmed"), never as a clock time. Nothing there is a live position or an arrival time. No flag is needed for them.
- **Behind flags, off on the live page.** My block, printable season sheets, the parade-time forecast, near here, what changed, the embed for other sites, and the TV display. Each is listed in `data/flags.json` and tested with every flag on.
- **Not built yet.** Estimated times shown as a window.

Open work is in the [issues](https://github.com/BirchDesignLab/mardiGrasMambo/issues).

## License

The code is under the [MIT License](LICENSE). The traced routes, boxed-in streets and places to sit in `data/routes/`, and the drive times, are worked out from OpenStreetMap data and carry its Open Database License. Parade dates and notices are facts read from the pages each entry links; check them there before relying on them.

## Credits

Map and street data: (c) OpenStreetMap contributors, Open Database License. Map styles from Protomaps basemaps (BSD-3-Clause). Map drawing by MapLibre GL JS and PMTiles (both BSD-3-Clause). Parade dates, routes and notices come from each organizer's, city's and transit authority's own pages, and from news lists where those are all there is, linked from each entry.

"Mardi Gras Mambo" (short name "Mambo", the name under the home-screen icon) is a working title.
