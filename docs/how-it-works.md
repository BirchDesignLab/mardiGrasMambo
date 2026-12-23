# How it works

The whole project in one page: what runs where, how a route goes from a sentence to a line, how the page survives with no signal, and what to change to use it somewhere else.

Five ideas carry it:

- **Work once, not on the phone.** Streets, routes, boxed-in streets and drive times are worked out on a computer and committed. The phone only reads files.
- **Packs with hashes.** What a phone keeps is split into packs, every file hash-checked, and an update lands whole or not at all ([Working with no signal](#working-with-no-signal)).
- **A route is a sentence.** "Along this street to that one", traced on open street data, never drawn by hand ([How a route gets traced](#how-a-route-gets-traced)).
- **Every fact carries its source.** One module answers "when does this parade roll", and the checker refuses a date without a source and a checked day ([The page](#the-page)).
- **Scripts do the yearly work.** Bots read the schedules and open pull requests; a person reviews ([Yearly upkeep](#yearly-upkeep)).

## Three places, three times

Some work happens once a year on a computer. Some happens at every build. Some happens on the phone. Nothing on the phone reaches out to a street database, a routing service or a model.

```mermaid
flowchart LR
  subgraph yearly["Once a year, on a computer"]
    osm[("OpenStreetMap<br/>state file")]
    defs["data/route-defs.json<br/>routes in words"]
    extract["build-street-extract"]
    trace["trace-routes"]
    extras["build-boxed-in<br/>build-sit-down<br/>build-drive-times"]
    routes["data/routes/*.geojson<br/>data/drive-times.json"]
    osm --> extract --> trace
    defs --> trace --> routes
    osm --> extras --> routes
  end

  subgraph everybuild["Every build"]
    parades["data/regions/*<br/>dates, sources, notices"]
    code["site/ and lib/"]
    runbuild["npm run build"]
    dist[("dist/<br/>static files")]
    parades --> runbuild
    code --> runbuild
    runbuild --> dist
  end

  subgraph onphone["On the phone"]
    sw["service worker<br/>saves packs"]
    page["the page<br/>works with no signal"]
    sw --> page
  end

  subgraph reports["Report path, optional"]
    form["Something wrong? form"]
    worker["backend, /v1/report"]
    inbox[("backend database")]
    form --> worker --> inbox
  end

  routes --> runbuild
  dist --> sw
  page --> form
  inbox -.->|"a person reads it on the admin screen, then fixes the data"| parades
```

| When | What | Where |
|---|---|---|
| Once a year | Cut each region's streets out of its state file, trace every route, work out boxed-in streets, parking lots, places to sit and drive times. Commit the results. | `scripts/`, writing into `data/` |
| Every build | Copy the page and the browser modules, write the data as JSON, stamp a version, fill the service worker's file lists. | `npm run build`, into `dist/` |
| On the phone | Read the saved data and draw the screens. Location, compass, parked spot, bingo card and a light or dark choice stay on the phone. | `site/`, `lib/` |
| When a report is sent | Check it, rate-limit it, store it in the backend's database for a person to read on the admin screen. | `worker/` |

## The page

There is no framework. `site/index.html` is a shell. `site/app.mjs` reads the address after `#` (`#/p/<parade id>`, `#/day/<date>`, `#/r/<state>/<region>`, `#/s/<state>`, `#/about` and a few more), asks the view model for what the screen shows, and puts the HTML in place.

The logic lives in `lib/`, split so it can be tested without a browser:

- **Occurrences** (`lib/occurrences.mjs`, with the calendars in `lib/calendars/`): the one answer to "when does this parade roll". Every date on the page, in a calendar file, on the backend and in the scripts comes from it: the runs written in the data, or the date worked out from the parade's usual slot when nothing is written. Nothing else reads a parade's seasons; a CI check enforces it.
- **View model** (`lib/view-model.mjs`, `lib/season.mjs`): data in, what the screen should say out. No HTML. This is where "Expected" and "Confirmed" are decided, and where every estimate gets its label.
- **Views** (`lib/views.mjs`): what the screen should say in, HTML text out. Text goes through one escaping function, `esc`.
- **Tools** (`lib/tools.mjs`, `lib/sun.mjs`, `lib/along.mjs`, `lib/walk-rings.mjs`, `lib/boxed-in.mjs`, `lib/qr.mjs`, `lib/ics.mjs`): pure functions for bingo, the parked spot, the sun, distances along the route, rings, how near you are to the route and to a boxed-in street, QR codes and calendar files.
- **Asking for the position** (`lib/location-help.mjs`, `site/location-help.mjs`). The first ask comes from a tap, with the reason beside the button. A phone that already said yes (the permission query says granted, or an earlier visit succeeded) is not asked to tap again. Safari on iPhone may not answer the permission query, so an iPhone that has never given a position needs one tap per visit until it has: a limit of the platform, not something the page can work around. A refusal, a phone with Location off and a timeout all show one help panel with the steps for that phone, and the page asks again when the person comes back from settings.

The build copies only the modules the browser needs, and refuses to build if one of them imports a file the browser would not get.

## Working with no signal

The first visit installs a service worker. What a phone saves is split into packs, each listed in `build.json` with every file's SHA-256 hash and size:

1. **The core**: the page, the styles, the browser modules and the fonts. Small, with a <!-- facts:budget -->160 KB<!-- /facts --> gzipped budget that CI enforces. The build minifies the browser code with esbuild (pinned in `tools/minify/`; without it a local build is unminified, and CI refuses that) and the stylesheet. Before minifying, an export of a shared module that no phone file imports loses its `export`, so esbuild's tree shaking leaves out code only the build and tests use (`lib/tree-shake.mjs`). The core's modules then go out as one file, `app.mjs` (`lib/combine-phone.mjs`): it is smaller, and a slow signal is waited on once, not once for each module. A change to the page's code sends that file again; a change to dates or routes sends only data. Route lines go out as encoded polylines, and fields that are the same for nearly every parade are left out and put back as the page loads (`lib/route-code.mjs`). The files in the repo stay readable. Always saved, so the page opens with no signal. The install icons are in no pack (they would not fit the budget): they come from the network when a phone is adding the page to its Home Screen.
2. **A region's data**: its parades, routes, drive times and notices. Saved when a visitor picks the region.
3. **One route group's map**: a small file of vector tiles cut from the region's map source by the build, fenced to that group's route box. Saved when a parade that needs it is opened, or with Save my day. Several parades on one route share one map.
4. **The map drawing code**: saved with the first map and removed with the last.
5. **Admin**: saved only on a maintainer's device.
6. **A feature's own code**: a screen behind a flag that is off in the build (my block, near here, the TV display, weather) is a pack of its own, saved only by a device that turned that flag on for itself. With the flag on in the build it is part of the core.

The <!-- facts:budget -->160 KB<!-- /facts --> core budget replaced a temporary 200 KB in December 2026.

The page caches nothing on its own. It asks the worker to save a pack, and the worker saves it, checks each file against its hash, and records it in the saved set. An update installs only when every file of the core and of every saved pack has arrived and passed its hash check; otherwise the old version keeps running and the update is tried again later. A phone keeps what it saved, and only that.

A place reached by a link, such as a friend's, saves nothing by itself and does not change the visitor's home region. The list, the parade and its route offer **Save for no signal**, with about what it costs to download. One tap saves the region's guide first (times, sources and routes), then the street map of the parade on show. Each part is called saved only when the worker says so; if the map does not arrive the guide stays, and Try again asks for the map alone.

A new version installs beside the old one and waits. The page says when a newer parade list is ready. It takes over at the next cold start of the page, or when you tap Switch now. The page never changes under your thumb.

For each parade, the day page and Today, a ready check reads the saved files and their hashes and shows one of seven states: cannot save (the browser will not keep a copy, such as an in-app browser), saving, checking (a page the worker does not yet control, such as after a hard reload, waits instead of saving), not saved, stale (a newer list exists and no complete copy of it is waiting), at risk (saved, but iPhone Safari in a tab clears saved pages after a week without a visit), or ready, with the date of the parade list. Sightings, parking reports and the report form need a signal and are never counted as ready.

Saved on this phone lists what is saved, with a Remove button for each and the storage the phone reports. The page asks the browser to keep its storage after the first save the visitor chooses, and shows the answer. After the first save it also invites adding the page to the Home Screen (the Share menu on iPhone, the install prompt or browser menu on Android). It asks at most three times, waits two weeks after a no, and never asks again once installed.

CI runs an offline drill on every change: it saves a parade, updates, goes offline, restarts the browser and reopens, and checks that a failed install leaves the saved copy untouched. [offline-drill.md](offline-drill.md) is the matching drill to run by hand on an iPhone.

If a route group has no map, the page knows (the build says so in `build.json`) and shows that route in words only. It does not ask for a map it does not have.

The two web fonts (small woff2 files in `site/fonts/`, with their licenses, cut down to the letters the page sets) are part of the core. A build without them uses system fonts.

## How a route gets traced

Organizers publish routes as a picture or a paragraph. A route here starts as words in `data/route-defs.json`:

```json
"start": { "street": "Main Street", "cross": "Esters Boulevard" },
"legs": [
  { "along": "Main Street", "to": "Beach Boulevard" },
  { "along": "Beach Boulevard", "to": "Lameuse Street" }
]
```

`scripts/trace-routes.mjs` turns that into a line, using only the local street extract:

1. **Find the corner.** In OpenStreetMap a street is a chain of points, and two streets meet where they share a point. The start is the point that Main Street and Esters Boulevard share.
2. **Walk the street.** For each leg, find where the street meets the next one, then take the shortest path from here to there using only pieces named for that street (Dijkstra's shortest path over that street's points).
3. **Choose between crossings.** A divided road meets a cross street twice, once per side, and a loop can meet the same street twice. The tracer takes the crossing with the shortest walk along the street, which keeps the line on one side of the road.
4. **Write the line**, with each leg's length, into `data/routes/<group>.geojson`. The file carries a hash of its definition, so `npm run check` can tell when a definition changed and the line was not traced again.

Open data does not always match how people name streets. A definition has three ways to cope, and its `note` should say which it used:

- `aliases`: "Howard Avenue" may be "West Howard Avenue" for part of its length.
- `point`: where a route starts or a leg ends somewhere other than a corner (a marina, a parking lot), give a position and the tracer uses the street's nearest point to it.
- `bridgeGapsMetres`: where one street is two pieces that nearly touch but share no point, join ends closer than this.
- `joinCornersMetres`: where two streets meet only through a piece the data leaves unnamed (a roundabout), join an end of one to the other when closer than this.

**What it can get wrong.** The tracer does not read one-way rules. It trusts the street names in the open data. It cannot know a route changed this year. That is why every traced line starts as `unreviewed`, and the page says "Not yet checked by someone who knows the route" until a person has compared it with the route's sources.

When a route fails to trace, `node scripts/find-streets.mjs "Howard"` shows how the open data spells a street, and `node scripts/find-streets.mjs --near <lon>,<lat>` shows what is close to a point. `node scripts/preview-routes.mjs`, then `node scripts/serve-preview.mjs`, draws every traced line on a local page at `http://localhost:4173/` (the preview loads its map library and tiles from the network).

## What the build works out from a line

All of these are estimates and the page labels them that way.

- **Boxed-in streets** (`lib/boxed-in-build.mjs`). Take every road within about 1.2 miles of the route. Remove the points the route runs over. Group what is left into connected pieces. A piece that touches the route, cannot reach the edge of that area, and adds up to at least about 200 feet of street is boxed in while the parade runs.
- **Walking rings** (`lib/walk-rings.mjs`). The lines 5, 10 and 15 minutes from the route at about 260 feet a minute (3 miles an hour), in a straight line, not along streets.
- **Sun at your back** (`lib/sun.mjs`). The sun's position for the parade's date, time and place from a short almanac formula, then, for each stretch, which side of the street has it behind you. It ignores clouds, buildings and trees, and says nothing when the sun is low or down.
- **Places to sit** (`lib/sit-down.mjs`). Named parks, squares and plazas within about 300 feet of the route, and benches mapped beside it, from the open data. Nobody checks these by hand, and the page says they come from open map data.
- **Drive times** (`lib/drive-graph.mjs`). The quickest road route between two parade towns, each road driven at a typical speed for its kind (or its posted speed, where the open data has one), with no traffic.

## The report path

The "Something wrong?" form and the backend both read the `report` call in `lib/wire.mjs` and the rules in `lib/report.mjs`, so what the form sends and what the backend accepts cannot drift apart. The form shows whenever a backend is set. A report that cannot be sent (no signal, or the service is busy) waits on the phone, up to five, and the page offers to send them later.

The backend (`POST /v1/report`) refuses other origins and oversized bodies, drops reports that filled a hidden trap field, limits each sender to 3 reports a minute, caps the day's total at 50, and stores each report in its database. A person reads them on the admin screen's Reports section, newest first, and presses Done once a report is handled, which deletes it; one never read is deleted after 90 days. Real reports go into the data by pull request. Details: [worker/README.md](../worker/README.md).

## The forecast

Behind the `weather` flag. Every hour the backend reads the National Weather Service forecast at the start corner of each parade rolling in the next seven days (at most three forecast areas a run), keeps one line per parade in its database, and hands it out with the day's statuses (`GET /v1/status`). The page shows it with its source, the time it was read and its age once older than three hours. A forecast that names a storm, watch, warning or advisory loses its words and keeps only the numbers. Nothing about a visitor goes to the weather service.

## The admin screen

`#/admin` is for the maintainers: never linked from the page, its code public, opened only by a device key. Each device has its own key; the worker keeps only the key's hash, a device name, a label, its capabilities (`lib/admin.mjs`), an optional scope and an expiry date, so a later admin job is a new capability and a new section, not a new sign-in. Its first job is QA on the ground: notes of what is really there (route right or wrong here, closures, signs, lots, boxed-in streets, timing, restrooms and first aid, anything else), each kind defined once in `lib/admin-notes.mjs` and checked by both the screen and the worker. A note carries the spot and time only when saved, may carry a photo redrawn on the phone so the file holds no location or camera data, and waits on the phone until there is signal. Notes stay in the worker's database as inputs; `scripts/admin/pull-notes.mjs` turns them into a report and the edits it can make, and the data in git stays the source of truth. Nothing about the public is collected.

## The checks

`npm run check` validates the edition, every region's files, the ledgers and the layout of each data file against the route definitions, the traced files and the drive times. [data-format.md](data-format.md) lists what it refuses.

CI runs ten checks side by side on every pull request: code and data, the season dashboard, the phone budget, a real-phone run with the server switched off and the same with every flag on, the offline drill with flags off and on, the live features on a faked parade day, the database migrations, and the public record. The root [README](../README.md#checks) says what each does and how to run it locally.

## Yearly upkeep

Routes barely change, so they are stored once with their year and carried forward. Each season needs:

1. **Dates.** Reread each organizer's or city's page. Add the season's run, mark its evidence `confirmed` when it was read there, and record the day it was checked. A parade that moved, was postponed or was canceled gets a `state` on its run (see [data-format.md](data-format.md#runs)). The weekly source watcher (`scripts/watch-sources.mjs`, run by the Source watch workflow) keeps one issue saying which source pages changed, which dates and times on them differ from the data, and which pages it could not read; start from that issue, and open by hand only the pages it flags or could not read.

   The Season data workflow (`scripts/season-data-pr.mjs`, every Monday, Wednesday and Friday) goes one step further: it reads the published schedules, applies the agreement rules (`lib/agree.mjs`) to the season under way, rechecks any date no schedule covers against the page it cites (only the checked date moves, and only when the page still names the same day), and when the data would change, or in season when only checked dates moved, opens one pull request from the branch `bot/season-data` (or updates the one already open) with the edits. Each change names its source, the body says how many of the season's parades are still not confirmed and lists the dates it could not recheck, and possible new parades are listed for a yes or no, never added. A maintainer reviews and merges; nobody types dates. Future seasons stay Expected, worked out from each parade's usual slot, until a source publishes them. Two notes: a pull request opened with the workflow's built-in token does not start CI, so close and reopen it to run the checks; and the repository setting "Allow GitHub Actions to create and approve pull requests" must be on.
2. **Notices.** Reread the closure, bus and tow pages. `npm run season` lists the parades with no closure, bus or tow notice for the season.
3. **Streets, once.** Download the state street file (the top of `scripts/build-street-extract.mjs` says where from), then run `node scripts/build-street-extract.mjs`, `node scripts/trace-routes.mjs`, `node scripts/build-boxed-in.mjs` and `node scripts/build-sit-down.mjs`, in that order. Run `node scripts/build-drive-times.mjs` too when a parade moves to a new town.
4. **Review.** Look at every changed line in the preview before marking it reviewed.

The season dashboard on every pull request shows how much of this is done. [season-checklist.md](season-checklist.md) is the yearly pass step by step, by month.

## Use it for another region

The page code names no place. To run it for another carnival region:

| Change | Where |
|---|---|
| The region, its state, counties, towns, address (`slug`), box and state file | `data/regions/<region>/region.json`, and the region's id under its state in `states` in `data/edition.json`; a new state is a new entry there (see [data-format.md](data-format.md)) |
| Its parades, notices and sources | `events.json`, `notices.json` and `sources.json` in the same folder |
| The routes in words | `data/route-defs.json` |
| The name, short name, tagline and time zone | `data/edition.json` |
| The state street file's download address | The top of `scripts/build-street-extract.mjs`; the file name is the region's `osm` |
| The area to cut streets from, as `[south, west, north, east]` | The region's `bbox`. Scripts give a route the region of the parade that uses it, and fall back to the box that holds it only for a route no parade uses (`lib/region-files.mjs`). The picker's Suggest my place uses the box until the region has a drawn route |
| The street extract, one per region (`.cache/osm/streets-<region>.json`) | `scripts/build-street-extract.mjs` writes it; tracing and `find-streets --region` read it |
| Calendar time zone rules, if not US Central | `ZONES` in `lib/ics.mjs` (the build fails with a clear message if the zone is missing) |
| Sun position time zone, if not US Central | `centralMoment` in `lib/sun.mjs`, which assumes US Central time today |
| The offline map | Nothing, unless a traced route leaves the region's map source: the build says so, and `scripts/build-map-extract.mjs <build> --region <id>` recuts that source (`.cache/map/band/region-<id>-z15.pmtiles`). The build cuts each route group's map from it |

Boxed-in streets and places to sit need no change: they read the area around the traced routes themselves.

## Where things are

| Path | What |
|---|---|
| `data/regions/<region>/` | One folder per region: the region, its parades with their runs, its notices and its sources. |
| `data/edition.json` | Name, short name, tagline, time zone, the page's address, the report form's settings, the calendars and kinds it knows, and its states with the order of the regions in each. |
| `data/publishers.json`, `data/organisers.json`, `data/ids.json` | Who publishes the sources, who runs the parades, and the ledger of ids that never change. |
| `data/route-defs.json` | Each route written as a start corner and "along this street to that one". |
| `data/routes/` | The traced lines, with boxed-in streets and places to sit. Generated; do not edit by hand. |
| `data/drive-times.json` | Road distance and driving time between parade towns. Generated. |
| `lib/` | The logic, as pure modules: dates, the view model, the screens as HTML text, offline helpers, map data, tracing, sun, distances, the report rules, the checkers. |
| `site/` | The page shell, styles, service worker, the offline code and map glue. |
| `worker/` | The report service, its own small project. |
| `scripts/` | Build, check, trace and serve tools, plus dated one-off scripts kept as a record. See [scripts/README.md](../scripts/README.md). |
| `tests/` | Tests for all of the above, run with `npm test`. |

## Tools that live outside this repository

These are kept elsewhere because they need software the build and CI do not run. Nothing here depends on them, and CI does not check them.

- **QGIS tools** in a fork: a QGIS project of the regions, traced routes and parades for checking routes by eye, a plugin that compares a GPS track with a route, and an offline QField project for a phone. Start at [docs/qgis.md](https://github.com/wbp318/mardiGrasMambo/blob/main/docs/qgis.md) in that fork.

They read the same files under `data/` as the rest of the project. A route is still a sentence in `data/route-defs.json`; a line drawn in QGIS or on a phone is a note for a person to read against the sources, not a change to the data. The map places in that fork come from OpenStreetMap and are leads, not cited sources, so they are not used by this page.
