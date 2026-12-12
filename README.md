# Mardi Gras Mambo

**Mardi Gras parades in New Orleans, on the Mississippi Gulf Coast and in Mobile, on one phone page that keeps working when the signal dies.**

Parades get moved and rained out, so every parade links its own source: check it on the day.

[![CI](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml/badge.svg)](https://github.com/BirchDesignLab/mardiGrasMambo/actions/workflows/ci.yml)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-2ea44f)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-2ea44f)](LICENSE)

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
| **Confirmed** | Read on the organiser's, city's or transit authority's own page. |
| **Expected** | Not confirmed there yet. Either another source, such as a news list, gives the date, or it is worked out from the parade's usual slot ("the Saturday before Fat Tuesday"). |

Each date also shows its source and the day it was checked. A date worked out from the slot has no source of its own yet, so the page shows last season's date and sources instead, and says so. The data checker refuses a Confirmed date without an organiser, city or transit source, a date that does not fall on the parade's usual slot (unless a written reason says why), and any entry with no source or no checked date.

## What else it does

**Planning the day.** The season's list, filtered by town, day or night, kids, pets, walking, golf carts and jeeps, with the season as a calendar on top. A time published for the season is set in large type; a time that is not published yet is set plain, with the words that say what it is ("usual time", or "Time not published" and when it rolled before). A page for each busy day with every roll time on one scale. Today: the day's parades, the ones still to roll first. A two-parade check: both roll times, the gap, and an estimated drive between the towns (no traffic). Add to calendar. Share a parade.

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
- Show a parade's position unless a real position is on the screen, with its age. There is none today.
- Show an estimate without the word "estimate" beside it.
- Put a first aid or lost-child station on the map that no official source posted.
- Ask for an account, show ads, or track you. There is no analytics code in it.

## Spot a mistake?

A wrong date, a moved route, a missing closure: [open an issue](https://github.com/BirchDesignLab/mardiGrasMambo/issues/new/choose) and link the page where you read the right answer. A link to the organiser's, city's or transit authority's own page is what turns Expected into Confirmed.

No GitHub account? Once the page and its report service are live, every parade page has a "Something wrong?" form that needs no account and asks for no name. Until then, an issue here is the only way in.

Want to fix it yourself? [CONTRIBUTING.md](CONTRIBUTING.md) walks through changing a date, start to finish.

## How it is built

| | |
|---|---|
| **Nothing to install** | Plain HTML, CSS and JavaScript modules. No framework, no bundler, and `package.json` lists no dependencies. Node's standard library does the rest, down to the OpenStreetMap file reader and the QR code encoder. |
| **Small** | What a phone must save to work offline is about 149 KB gzipped today, against a 200 KB budget that CI fails a change for breaking (raised from 150 KB for now; it comes back down before the site goes public). The build sends the browser code without its comment lines and the route lines thinned to within a metre; the repo keeps both in full. Each parade's map is a small file of its own, saved only when a visitor opens that parade or saves the day, so a weak signal cannot stop the core from installing. |
| **Never changes under your thumb** | A new version waits until you tap Reload. |
| **Plain data files** | Every parade, run, source and notice is a JSON file under `data/regions/`, one folder per region. [docs/data-format.md](docs/data-format.md) describes every field. |
| **Tested where it runs** | More than 400 unit tests. Then CI loads the built page in headless Chrome on throttled 4G, at phone and desktop sizes, switches the web server off, and walks the page again from what the phone saved. |
| **Free to run** | Static files, plus one optional small worker for the report form, on a free tier. |

The parts and how they fit: [docs/how-it-works.md](docs/how-it-works.md).

## Run it

Needs Node 22 or later. There is nothing to install.

```sh
npm test          # every test
npm run check     # validate the data
npm run season    # print the season (or: node scripts/season.mjs 2027)
npm run build     # write dist/
npm run serve     # serve dist/ at http://localhost:4174/
```

The map needs files that are not in this repo, for licence reasons. Without them the build still works and each parade shows its route in words. [site/map/README.md](site/map/README.md) says how to fetch them.

To try the "Something wrong?" form on your machine with nothing sent anywhere: `node scripts/serve-fake-backend.mjs`.

## Checks

CI runs eight checks side by side on every pull request and every push to `main`. On a pull request from a branch in this repository, one comment gathers them all and is edited in place on each push. Node and Chrome come with the runner; the only install is the pinned deploy tool, for the migrations check. A pull request from a branch in this repository also gets a page preview ([docs/deploy.md](docs/deploy.md#previews)).

- **Code and data**: the tests, the data check, the build, a copy check over every tracked file (no em dashes or broken characters), and a check of the built site (no email addresses, phone numbers or local paths).
- **Season dashboard**: a calendar of every parade, a timeline by county, how many dates are confirmed or expected, how much of the yearly hand work is done, how fresh the sources are, and what the change does to the data.
- **Phone budget**: what a phone saves on its first visit, gzipped, against the budget, and what the change adds or saves.
- **Real phone, then no signal**: headless Chrome loads the built site on throttled 4G with a slower CPU and times the list. On two phone sizes, dark mode and a desktop it checks that the page fits, passes basic accessibility checks (text contrast among them) and opens a parade on a tap. It taps the light and dark switch and checks the dark page, ticks a bingo line, saves a parked spot, fakes a walk away and checks the page points back. Then it switches the web server off and walks the list, a parade, a day and the About page from what the phone saved.
- **Live features on a faked parade day**: headless Chrome opens a parade page on that parade's date, with the phone placed on its route, next to the real backend code with storage in memory. It checks the sighting and parking buttons show only on the day, that your own sighting is taken out of the crowd's count, what the page says is sent, that a parking report shows and then fades after 30 minutes, and what the page says with the backend down and with no signal. With the map in the build, it also checks the marks reach the map.
- **Every flag on**: the site built with every flag in `data/flags.json` on, through the same phone run, so unfinished work behind a flag is tested too.
- **Database migrations**: every numbered migration in `worker/migrations/`, in order, on a local database, once over tables made by hand and once on an empty one.
- **Public record**: what a public repo shows besides its files. Every commit the change adds must carry a no-reply address and no email address or local path; the whole history and every issue, pull request and comment are read the same way and reported.

Each runs on its own too: `node scripts/ci/code.mjs`, `node scripts/ci/season-report.mjs`, `node scripts/ci/budget.mjs`, `node scripts/ci/phone.mjs`, `node scripts/ci/live.mjs` (those three after `npm run build`; after `node scripts/build-site.mjs --flags=all`, the phone run is the flags check), `node scripts/deploy/migrations-check.mjs` (after `npm ci --prefix tools/deploy`, the one install, used only for deploys) and `node scripts/ci/record.mjs`.

## Use it for another region

The page code names no place. Regions, counties, towns and the tagline live in the data files. Moving to another place means new data, a different OpenStreetMap state file, two map boxes and a few file names in the scripts, and, outside US Central time, the time zone rules in two files. [docs/how-it-works.md](docs/how-it-works.md#use-it-for-another-region) lists every place to change.

## Where it stands

Everything above is built and tested. The page is live at mardigrasmambo.app. It was deployed by hand before the deploy pipeline existed; from now on a merge to `main` is the only way a change reaches it, once deploys are turned on. They stay off until a scripted rehearsal on scratch names has passed and the map files are published. [docs/deploy.md](docs/deploy.md) says how it works.

- **Places.** Three regions, picked on the first screen: the Mississippi Gulf Coast, the New Orleans area, and Mobile and Baldwin County. Each region's parades and map download only when it is picked.
- **Dates.** Most 2027 dates on the Coast are still Expected, because most organisers have not published yet. `npm run season` shows the count today. They get rechecked as the season's pages go up. Mobile's are Confirmed from the City of Mobile's schedule; New Orleans dates are as reported by the tourism lists until the City Council's motion in January.
- **New Orleans and Mobile.** Their parades come from the published schedules by script (`scripts/agree-sources.mjs --seed`), with no hand typing: 76 in the New Orleans area and 45 in Mobile. Nine New Orleans routes (Uptown A to G, Mid-City, Central City, 32 parades) are written from the City Council's street-by-street text and checked by script against it (`scripts/routes-from-blocks.mjs`). Mobile's nine routes (A to I, 45 parades) are read by script off the City of Mobile's 2027 route maps, placed on the street data by the maps' own street labels, and checked against each map's route line (`scripts/routes-from-maps.mjs`). 21 more parades in Baldwin County and Mobile County's other towns (Dauphin Island, Saraland, Prichard) carry 2026's dates from Mobile County's and the City of Gulf Shores' pages and a news list, so their 2027 dates show as Expected until the towns publish; their routes are in words where a source gives one. St. Tammany's 24 parades and Chalmette's Nemesis carry 2026's dates the same way, from the parish tourism board's schedule and the St. Bernard Sheriff's Office. Jefferson Parish's Metairie and Kenner routes are traced from the parish's 2025 route maps; its Marrero route and New Orleans' Algiers route are in words. Nine town routes (14 parades) are traced from the route as written: Slidell's three, Covington's two (checked against the Covington Police's 2025 route maps), Abita Springs, Chalmette, Daphne and Gulf Shores. Towns whose route text names no end, or whose streets the open data leaves unnamed, stay in words. Mobile's and New Orleans' posted parking, towing, transit and conduct rules, and New Orleans' first aid stations, are on each parade's page, read from the cities' and transit authorities' own pages.
- **Routes.** Every Coast parade but one has a traced route. A traced line is marked unreviewed until someone who knows the route has checked it, and until then the page says so.
- **Report form.** Built and tested; it sends to the backend's database, read on the admin screen. Off behind the `reports` flag until a key exists to read the reports.
- **Sightings and parking reports.** The backend for both is built and deployed at api.mardigrasmambo.app. On a parade's day the page shows what people saw of the front and the end of the parade, and parking reports from the last 30 minutes, each with its age, when the backend answers. With no answer it says so. Nothing there is a live position or an arrival time. No flag is on for them: the one flag in `data/flags.json` only adds a preview note.
- **Not built yet.** Estimated times shown as a window.

Open work is in the [issues](https://github.com/BirchDesignLab/mardiGrasMambo/issues).

## Licence

The code is under the [MIT License](LICENSE). The traced routes, boxed-in streets and places to sit in `data/routes/`, and the drive times, are worked out from OpenStreetMap data and carry its Open Database License. Parade dates and notices are facts read from the pages each entry links; check them there before relying on them.

## Credits

Map and street data: (c) OpenStreetMap contributors, Open Database License. Map styles from Protomaps basemaps (BSD-3-Clause). Map drawing by MapLibre GL JS and PMTiles (both BSD-3-Clause). Parade dates, routes and notices come from each organiser's, city's and transit authority's own pages, and from news lists where those are all there is, linked from each entry.

"Mardi Gras Mambo" (short name "Mambo", the name under the home-screen icon) is a working title.
