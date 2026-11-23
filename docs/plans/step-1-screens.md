# Plan: Step 1 screens

The page people open: every parade, next one first, each date labeled, the route in words, add to calendar, share, and all of it working with no signal. Then the offline map and first-cut parking.

Background: `docs/04-recommendation.md` (Step 1), `docs/decisions.md` ("Plain, no framework"; name and address "Decide later"), `docs/research/build-constraints.md` (offline facts, map licences).

## The approach

- **Plain.** Hand-written HTML, CSS and JavaScript modules. No framework, no bundler, no install step. The map library (wave 2) is the only outside code, copied into the repo at a fixed version.
- **One page, addresses in the hash.** `#/` is the list, `#/p/<id>` is one parade, `#/about` is the about page. Nothing personal is ever in the query string.
- **Logic in `lib/`, tested in Node. The browser file is thin glue.** Screens are functions that return HTML text, so `node --test` can check every label without a browser.
- **The same modules run in Node and in the browser.** The build copies them; it does not transform them.
- **Name and address are placeholders** in `data/site.json`. Nothing else may spell the name or an address.
- **Two waves.** Wave 1 (Tasks 1 to 5) needs nothing from the developer and no network. Wave 2 (Tasks 6 to 9) waits on answers listed at the end.

## What changed while building (11-23-26)

- Task 2: a calendar file with a timed event now carries a `VTIMEZONE` block for `config.timeZone` (the standard asks for one per `TZID`; some calendar programs misread the start time without it). A zone not in the table in `lib/ics.mjs` throws. Octets are counted with `TextEncoder`, because `lib/ics.mjs` runs in the browser. A corrections address that already has a query gets `&parade=`.
- Task 6 is no longer waiting: the developer said yes to the downloads, and the map measured 6.1 MB (`scripts/build-map-extract.mjs`).
- Wave 1 is built (Tasks 1 to 5). Checked in a desktop browser at phone width on 11-23-26: the list, a confirmed, a reported and an expected parade, the about page, an unknown parade, the city and tag filters, the calendar download (a file is made and the address does not change), the update bar after a rebuild, and a reload with the server stopped (the page and a parade load from the saved copy).
- Changed after that check: the tag filters sit in a wrapping row so the list is on the first screen; a missing time is no longer called "(usual time)"; an expected parade's note is not shown beside the same words; last season's sources are named as such; the about page shows the build date as a date; "Reported" now reads "A source gives this date, but it is not yet confirmed on the organiser's or the city's page." (one reported date comes from a krewe's own site, so "news or tourism source" was wrong).
- Task 6, the map, is built by hand (11-23-26). What differs from the outline at the end of this plan:
  - The map library is **not** copied into the repo: its licence text names individuals. `scripts/build-map-assets.mjs` copies it into the local cache and the build copies it from there into `dist/vendor/`, licence text included. The style layers and the map code are in the repo (`site/map/`, `site/map.mjs`, `lib/map-data.mjs`).
  - The map file is cut to one box per route, grown so the whole route can be seen on an upright phone and on a wide screen (`routeBox`). With tight boxes a long east-west route could not be zoomed out far enough. 7.1 MB at street zoom, 9.3 MB for the whole built site.
  - The page reads the whole map file into memory once, so no part is asked for twice and it behaves the same with no signal.
  - The service worker saves the core files first, then the map files one by one; a map file that fails is saved the first time the map is opened.
  - Your position is asked for only on a tap, shown with the phone's own accuracy figure, and not shown if it is outside the map.
  - Checked in a desktop browser at phone width: a route with arrows, two loops without, light and dark, a shared spot, the refusal message from the position button, a load with the server stopped, and the sentence shown when the map cannot load. Seen once and not reproduced: a map made while scrolled out of view stayed on "Loading the map." until the window changed size; the map now redraws when it scrolls into view.
- The review's smaller findings are folded in, with tests in `tests/screens-hardening.test.mjs`: one shared day-difference function; a confirmed date with no published time shows the usual time and says so; the calendar control is a button; a bad shared spot is ignored; the import guard catches backtick imports and names a missing file; the site config's name wins over the manifest base file; the home-screen hint shows only in Safari and on recent iPads; the worker fills a new version from the network, not from an older kept copy; Reload waits for the new copy; a failure while drawing the first screen shows the load message; filter focus no longer depends on the browser focusing a checkbox; a bad port number is refused.
- Not checked: a real phone (the map above all: speed, memory, touch); the share and share-my-spot buttons; the home-screen hint on an iPhone; a generated calendar file imported into the common calendar programs (the developer).

## Shared rules for every task

- Plain JavaScript ES modules (`.mjs`), Node 22+, **no dependencies**. Tests use `node:test` and `node:assert/strict`, live in `tests/*.test.mjs`, run with `npm test`. TDD: the failing test first.
- Modules in `lib/` that the browser loads (`carnival`, `season`, `view-model`, `links`, `ics`, `views`) must not import `node:` anything and must not touch `window`, `document` or `navigator` at load time.
- All date maths in UTC on ISO strings (`YYYY-MM-DD`). "Today" is always passed in as a parameter; no function in `lib/` reads the clock.
- Every value that reaches HTML goes through one `esc()` function. Tests include a value containing `<` and `"`.
- Honesty rules, checked by tests wherever they apply:
  - The page says it is not official.
  - Every date shows its label (Confirmed, Reported, Expected), its sources as links, and the date it was checked.
  - Nothing claims live tracking. Wave 1 shows no estimate of any kind.
  - Every parade tells people to check the source on the day.
- Public repo: no individual named, no email, phone or local path, **no em dashes** in any file or any generated output. Tests assert generated text holds no em dash (build the character with `String.fromCharCode(0x2014)`; never type it).
- Do not edit `package.json`, `.gitignore`, `CLAUDE.md` or `docs/`. The `build` and `serve` scripts are already in `package.json`.
- Do not change the shape of `data/parades.json` or `data/routes/*.geojson` in wave 1.

## Data the screens read

- `data/parades.json`: `{ version, regions, sources, parades }`. A parade has `id`, `name`, `region`, `city`, `counties`, `organiser`, `tags`, `slot`, `usualTime`, `follows`, `route: { status, group, note }`, `years: { "<year>": { date, time, status, sources, checked, note? } }`. A year entry's status is `confirmed` or `reported`; a year with no entry is computed.
- `lib/season.mjs`: `season(data, year)` returns rows `{ id, name, city, date, time, status, sources, checked, note, fatTuesdayOffset }` sorted by date then time; `status` is `confirmed`, `reported` or `expected`. `summary(rows)`.
- `lib/carnival.mjs`: `fatTuesday(year)`, `addDays`, `weekdayOf`, `resolveSlot`.
- `data/routes/<group>.geojson`: one Feature, a LineString, with properties `group`, `town`, `year`, `review` (`unreviewed` or `developer-reviewed`), `directionKnown`, `lengthMiles`, `legs: [{ along, to, lengthMiles }]`, `attribution`.
- `data/site.json` (created in Task 1):

```json
{
  "name": "Parade Day",
  "tagline": "Every Mardi Gras parade on the Mississippi Gulf Coast. Not official.",
  "origin": null,
  "corrections": null,
  "timeZone": "America/Chicago"
}
```

`origin` is the address the page is served from, or `null` until it is chosen. `corrections` is where "Something wrong?" points, or `null` until it is chosen.

## Task 1: The view model

Create `data/site.json` (exactly as above), `lib/view-model.mjs`, `tests/view-model.test.mjs`. Pure functions over the data; no HTML.

Exports:

- `currentSeasonYear(data, todayIso)`: the first year, starting from today's year, whose season has a parade on or after today (`season(data, y)`, last date `>= todayIso`). On `2026-11-23` this is 2027; on `2027-02-14` it is 2027; on `2027-02-15` it is 2028.
- `formatDate(iso)`: `"Sat, Feb 6, 2027"`. `formatTime("17:30")`: `"5:30 pm"`; `"12:00"`: `"12:00 pm"`; `"00:15"`: `"12:15 am"`; `null`: `"Time not published"`.
- `STATUS`: for each of `confirmed`, `reported`, `expected`, a `{ label, meaning }` pair:
  - confirmed: `Confirmed`, "Read on the organiser's or the city's page."
  - reported: `Reported`, "A source gives this date, but it is not yet confirmed on the organiser's or the city's page."
  - expected: `Expected`, "Worked out from this parade's usual slot. Not yet published."
- `paradeRows(data, year, todayIso)`: the `season` rows, each extended with:
  - `dateText`, `timeText`, `statusLabel`, `statusMeaning`
  - `timeIsUsual`: true when the status is `expected` (the time shown is the usual time, not a published one)
  - `daysAway`: whole days from today to the date (negative when past); `whenText`: `"Today"`, `"Tomorrow"`, `"In 12 days"`, or `"Past"`
  - `sourceLinks`: `[{ name, url }]` resolved from `data.sources`, in the entry's order; `checkedText`: `formatDate(checked)` or `null`
  - `tags`, `counties`, `organiser`, `region` from the parade
  - `rollsBehind`: `{ id, name }` of the parade named in `follows`, or `null`; `followedBy`: the list of `{ id, name }` whose `follows` is this parade
  - `lastSeason`: for an `expected` row, the most recent earlier year entry as `{ year, dateText, timeText, statusLabel, sourceLinks, checkedText }`, or `null`. This is the "last year's" date the honesty rules ask for.
  - `routeGroup`, `routeStatus`, `routeNote`
- `filterRows(rows, { city, tags, showPast })`: `city` is a string or `null`; `tags` is a list and a row must carry every one; past rows are dropped unless `showPast` is true. Order is kept.
- `cityList(rows)`: distinct cities, A to Z. `tagList(rows)`: distinct tags in this fixed order: `day, night, kids, pets, walking, golf-carts, jeeps`.
- `TAG_LABELS`: `day` "Day", `night` "Night", `kids` "Kids", `pets` "Pets", `walking` "Walking", `golf-carts` "Golf carts", `jeeps` "Jeeps".
- `routeInfo(row, routeFeature, year)`: what the page may say about the route. `routeFeature` is the parsed GeoJSON for the row's group, or `undefined`. Returns `{ kind, heading, lines: [text...], legs: [{ text }], lengthText }`:
  - no feature: `kind: "none"`, lines `["No route line yet. This parade shows as schedule only."]`, plus the parade's `routeNote` when it has one.
  - a feature: `kind: "line"`; legs as `"Along <along> to <to>"`; `lengthText` `"2.05 miles"`; lines, in order:
    - always: `"Traced from the <feature year> published map."`; and when the feature year is earlier than `year`: `"Not yet confirmed for <year>."`
    - `review` `unreviewed`: `"Not yet checked by someone who knows the route."`
    - `directionKnown` false: `"The published map shows a loop but not which way round it runs."`

Tests use the real `data/parades.json` for the three `currentSeasonYear` dates above and for one confirmed, one reported and one expected 2027 row; everything else uses small synthetic data. Cover every bullet, including a `follows` pair, a parade with no earlier year entry, a `null` time, and each `routeInfo` branch.

## Task 2: Links, calendar files

Create `lib/links.mjs`, `lib/ics.mjs`, `tests/links.test.mjs`, `tests/ics.test.mjs`. Pure; no HTML.

`lib/links.mjs`:

- `parseHash(hash)`: `""`, `"#"`, `"#/"` give `{ view: "list" }`; `"#/p/os-night"` gives `{ view: "parade", id: "os-night" }`; `"#/p/os-night/at/30.4112,-88.8278"` adds `spot: { lat, lon }`; `"#/about"` gives `{ view: "about" }`; anything else gives `{ view: "list" }`. An id is `[a-z0-9-]+`. A spot outside latitude -90 to 90 or longitude -180 to 180, or not numeric, is dropped (the parade still opens).
- `paradeHash(id)`: `"#/p/<id>"`. `spotHash(id, lat, lon)`: coordinates rounded to 4 decimals.
- `absolute(config, hash)`: `config.origin` plus `/` plus the hash when `origin` is set (no doubled slash); otherwise just the hash.
- `correctionsLink(config, row)`: `null` when `config.corrections` is `null`. When it is an `https://` address, that address with `?parade=<id>` appended (the id only; never a name, a position or anything typed by the user). Any other value: `null`.

`lib/ics.mjs`:

- `paradeIcs(row, config, { stamp })` and `seasonIcs(rows, config, { stamp })` return iCalendar text (`\r\n` line ends, lines folded at 75 octets, text escaped per RFC 5545: backslash, comma, semicolon, newline). `stamp` is an ISO instant passed in; nothing reads the clock.
- One `VEVENT` per row: `UID` `<id>-<year>@parade-day` ; `DTSTAMP` from `stamp`; with a time, `DTSTART;TZID=<config.timeZone>:YYYYMMDDTHHMM00` and no `DTEND` (the page never claims when a parade ends); with no time, an all-day `DTSTART;VALUE=DATE:YYYYMMDD`.
- `SUMMARY`: the parade name, prefixed `"Expected: "` or `"Reported: "` when the status is not confirmed.
- `DESCRIPTION`: the city; the status label and meaning; `"Not official. Parades get moved and rained out: check the source on the day."`; each source as `name: url`; the checked date when there is one; the page's address for the parade when `config.origin` is set.
- `LOCATION`: the city alone. No state is appended (the region is not hard-coded).
- `seasonIcs` skips nothing and keeps row order. Both carry `PRODID:-//parade-day//EN`, `VERSION:2.0`, `CALSCALE:GREGORIAN`.
- `icsFileName(row)`: `"<id>-<year>.ics"`.

Rows are the Task 1 `paradeRows` shape; tests build small rows by hand and do not import Task 1. Cover: each `parseHash` case, rounding, both `absolute` cases, each `correctionsLink` case, a timed and an all-day event, the three summary prefixes, folding of a long line, escaping of a comma and a newline, and no em dash in the output.

## Task 3: The screens as HTML text

Create `lib/views.mjs`, `tests/views.test.mjs`. Uses the row shape from Task 1 and the functions of Task 2. Each export returns an HTML fragment as text. Export `esc` too.

- `listView({ rows, cities, tags, filters, year, config })`:
  - a filter form: a city `<select name="city">` ("All cities" first), one checkbox per tag (`name="tag"`, label from `TAG_LABELS`), a "Show past parades" checkbox (`name="past"`); current `filters` are reflected as `selected` and `checked`.
  - one `<li>` per row inside `<ol class="parades">`, each a link to `paradeHash(id)` holding: name, city, `dateText`, `timeText` (followed by "(usual time)" when `timeIsUsual`), `whenText`, the status label in `<span class="status status-<status>">`, and "Rolls behind <name>" when `rollsBehind` is set.
  - when no row survives the filters: "No parades match these filters."
  - a line above the list: "<year> season. Dates marked Expected are worked out from each parade's usual slot and are not yet published."
- `paradeView({ row, routeInfo, config, spot })`:
  - name, city, organiser when set, tags as labels.
  - the date block: `dateText`, `timeText` (with "(usual time)" when `timeIsUsual`), the status label and its meaning, the entry's note when set.
  - sources: "Sources:" and each as a link (`rel="noopener"`), then "Checked <checkedText>." For an expected row with no sources: "No source has published this date yet." and, when `lastSeason` is set, "Last season (<year>): <dateText>, <timeText>, <statusLabel>." with that entry's source links and checked date.
  - always: "Parades get moved and rained out. Check the source on the day."
  - "Rolls behind <link>" and "Followed by <links>" when set.
  - the route block from `routeInfo`: heading "Route", each of its `lines` as a paragraph, the legs as an ordered list, the length, and, for `kind: "line"`, "Map data: (c) OpenStreetMap contributors" written with the `&copy;` entity and a link to `https://www.openstreetmap.org/copyright`.
  - when `spot` is set: "Someone shared a spot with you: <lat>, <lon>." (4 decimals). No map yet.
  - actions: `<a data-action="calendar">Add to calendar</a>`, `<button data-action="share">Share this parade</button>`, `<button data-action="share-spot">Share my spot</button>`, and a "Something wrong?" link only when `correctionsLink` returns one.
  - a "Back to all parades" link to `#/`.
- `aboutView({ config, build, counts })`: the name and tagline; "This page is not official. It is not run by any krewe, city or carnival association."; what each of the three status labels means (text from `STATUS`); "Your position never leaves your phone."; the data stamp "Data built <build.built>" ; counts as "<total> parades: <confirmed> confirmed, <reported> reported, <expected> expected"; the OpenStreetMap credit; "Works with no signal once it has loaded once."
- `notFoundView()`: "That parade is not on the list." and a link to `#/`.
- `pageTitle(route, row, config)`: `"<parade name> | <config.name>"` for a parade, otherwise `config.name`.

Tests: every bullet's text is present for a fitting row; the three status classes; a row with `<` and `"` in its name and in a source name comes out escaped; no output contains an em dash; no output contains the word "live"; `paradeView` for an expected row shows the last-season line; the corrections link is absent when `config.corrections` is `null`.

## Task 4: The page shell and the build

Create `site/index.html`, `site/app.css`, `site/app.mjs`, `lib/build-site.mjs`, `scripts/build-site.mjs`, `scripts/serve-site.mjs`, `tests/build-site.test.mjs`.

- `site/index.html`: `lang="en"`, viewport meta, `<title>` (the build fills in `config.name`), a header with the name and "Not official" beside it, `<main id="app">`, a footer with links to `#/` and `#/about`, a `<noscript>` line, `<link rel="stylesheet" href="app.css">`, `<script type="module" src="app.mjs">`. The header, footer and "Not official" are in the HTML itself, not drawn by script. Placeholders `{{name}}` and `{{tagline}}` are replaced at build time (escaped).
- `site/app.css`: phone first; system font stack; type no smaller than 16px; tap targets at least 44px tall; light and dark through `prefers-color-scheme`; the three status classes told apart by text and border, not by colour alone; visible focus outlines. No web fonts, no images, nothing loaded from another address.
- `site/app.mjs`: thin glue, no logic of its own that could live in `lib/`. On load: fetch `data/parades.json`, `data/routes.json`, `data/site.json`, `build.json` (relative addresses); work out today's date in `config.timeZone` with `Intl.DateTimeFormat`; `currentSeasonYear`; `paradeRows`. On load and on `hashchange`: `parseHash`, render the fitting view into `#app`, set `document.title`, move focus to the view's first heading. Filters are kept in memory and re-render the list on `change`. `data-action` handlers: `calendar` builds the file with `paradeIcs` and a `Blob` and downloads it under `icsFileName`; `share` uses `navigator.share` when present, otherwise copies the link and says "Link copied"; `share-spot` asks `navigator.geolocation` once, on that tap only, then shares `spotHash`; a refusal shows "Your phone did not give a position." If the data cannot be fetched: "Could not load the parade list. Check your connection and reload."
- `lib/build-site.mjs` (Node side, may use `node:` modules):
  - `BROWSER_LIBS`: `["carnival.mjs", "season.mjs", "view-model.mjs", "links.mjs", "ics.mjs", "views.mjs"]`.
  - `planBuild({ siteFiles, libFiles, parades, routeFeatures, siteConfig, builtIso })`: takes file contents in (a map of name to text), returns `{ files: Map<path, text>, version }`. Output paths: `index.html` (placeholders filled), `app.css`, `app.mjs`, `lib/<name>` for each of `BROWSER_LIBS`, `data/parades.json`, `data/routes.json` (an object of group to Feature), `data/site.json`, `build.json` (`{ version, built }`). `version` is the first 12 hex characters of a SHA-256 over every other output path and its content, in path order; `built` is `builtIso`. It throws when a browser lib imports from `node:` or from a file not in `BROWSER_LIBS`, or when `index.html` still holds a `{{` placeholder.
  - `writeBuild(plan, outDir)`: empties `outDir` and writes the files.
- `scripts/build-site.mjs`: reads the real files, calls both, writes `dist/` (already gitignored), prints the file count, total bytes and version.
- `scripts/serve-site.mjs`: serves `dist/` on `127.0.0.1` only, port 4174 or the first argument, with correct content types for `.html .css .mjs .js .json .webmanifest .svg .ics`, and no path that climbs out of `dist/`. Header comment says how to run it.

Tests (`planBuild` only; nothing writes outside a temp folder): the output paths; placeholders filled and escaped; the same input gives the same version and a one-byte change gives another; a lib importing `node:fs` throws; a leftover placeholder throws; `data/routes.json` is keyed by group; no output text holds an em dash; every `href` and `src` in `index.html` that is relative names a file in the plan; a build from the real repo files succeeds.

## Task 5: Works with no signal

Create `site/sw.js`, `site/manifest.webmanifest`, `site/icon.svg`, `lib/offline.mjs`, `tests/offline.test.mjs`; extend `lib/build-site.mjs`, `site/app.mjs`, `lib/views.mjs` and their tests.

- `site/sw.js`: a template holding `/*PRECACHE*/` and `/*VERSION*/` markers. On `install`: open the cache `parade-day-<version>`, add every precache path, `skipWaiting`. On `activate`: delete every other `parade-day-` cache, `clients.claim`. On `fetch`, for same-origin GET only: answer from the cache; on a miss go to the network; a navigation request that misses gets the cached `index.html`. Requests to other origins are not touched.
- `planBuild` adds `sw.js` (markers filled: the precache list is every output path except `sw.js` itself, plus `./`), `manifest.webmanifest` (name and short name from `siteConfig.name`, `start_url` `"./"`, `display` `"standalone"`, the icon) and `icon.svg`. `index.html` links the manifest and carries `theme-color`. The version must change when `sw.js` content changes. A test checks every precache path is an output path.
- `site/icon.svg`: a simple original mark (three beads on a strand in purple, green and gold on a plain ground). No text, no likeness of any organisation's emblem.
- `lib/offline.mjs` (browser-safe, pure): `installHint({ userAgent, standalone })` returns `"ios"` for iPhone or iPad Safari not running from the home screen, otherwise `null`; `needsReload({ currentVersion, fetchedVersion })` is true when both are set and differ.
- `lib/views.mjs` adds `installHintView(kind)`: for `"ios"`, "On an iPhone, add this page to your Home Screen (Share, then Add to Home Screen). Otherwise the phone may clear the saved copy after a week without use." with a "Dismiss" button (`data-action="dismiss-hint"`); `updateBarView()`: "A newer parade list is ready." with a "Reload" button (`data-action="reload"`).
- `site/app.mjs`: register `sw.js` when `serviceWorker` exists (a failure is ignored; the page still works online); call `navigator.storage.persist()` when present, ignoring the answer; show the install hint once (remembered in `localStorage`, read and written inside try/catch); after rendering, fetch `build.json` with `cache: "no-store"` and, when `needsReload` says so, show the update bar. With no signal that fetch fails quietly.
- Add `"offline.mjs"` to `BROWSER_LIBS`.

Tests: `installHint` for an iPhone Safari string, an iPhone standalone, an Android Chrome string and a desktop string; `needsReload` cases; both views' text; the filled `sw.js` holds the version and every precache path and no leftover marker; the manifest parses as JSON and names the icon; no em dash anywhere.

## Wave 2: waits on the developer

Not to be started until the matching answer is in `docs/decisions.md`.

- **Task 6: Offline map.** Unblocked 11-23-26. Route line, start and end marks, direction arrows only where the direction is known, your dot (never leaves the phone), the shared spot. A small vector map file cut to a band around the routes (`scripts/build-map-extract.mjs`, 6.1 MB at zoom 15), drawn by the map library copied into `site/vendor/` at a fixed version with its licence file (maplibre-gl 6.19.0 and pmtiles 4.5.0 are in the cache), one font, and a style file made once at authoring time. The map file itself is not committed; the build copies it from the cache and fails with a clear message when it is missing. The service worker saves the map file too. The parade page must stay complete with the map missing or broken: the route in words stays. Built by hand with a browser check, not as a reviewed task: the reviewers cannot run a browser, and the library's current version must be read from its own files, not from memory.
- **Task 7: Parking, first cut.** Ruled 11-23-26: published facts only. Written in full below ("Task 7: Parking, first cut"). **Needs** the closure, bus and tow facts read from each city's and the transit authority's page, both now done for the first pass (see the end of that section).
- **Task 8: "Something wrong?"** Ruled 11-23-26: a simple form on the page, for the general public, whose reports land on the repo's issue page; the small backend piece that passes them on is brought forward into Step 1. To be written in full before building: the form (which parade, what is wrong, an optional source link; no name, no contact details asked for), a small worker on the free tier that files the issue, a guard against junk, what the page says when there is no signal or the worker is down (the report is kept on the phone and offered again, or a plain message), and tests with the worker's network calls faked. **Needs** the repo's public home and the page's address, and the developer's yes before anything is deployed or any access key is made. Recheck the free tier's limits when it is built.
- **Task 9: Go-live.** Set `name` and `origin`. Test on a real phone in airplane mode. Word-list and em-dash check on `dist/`. Deploy only with the developer's yes.

## Task 7: Parking, first cut

Closure times, bus changes and tow rules, each exactly as a city, the transit authority or an organiser publishes it, with its source and the date it was checked. Walk rings on the map, labeled as an estimate. No local notes, no list of places to park, nothing guessed. A parade with no published facts says so.

Two parts. Part A is code and needs no network. Part B is reading pages and typing what they say.

### The data

A new optional top-level list in `data/parades.json`, `notices`. One notice is one published fact, written once and pointed at every parade it covers (a city's tow rule is typed once, not once per parade).

```json
{
  "id": "biloxi-closure-neptune-2026",
  "kind": "closure",
  "year": 2026,
  "parades": ["neptune"],
  "time": "15:00",
  "text": "The route closes to traffic.",
  "sources": ["blx-maps-2026"],
  "checked": "2026-11-23"
}
```

(The example shows the shape only. Its time and words are not a reading of any page.)

- `kind`: `closure` (streets shut), `bus` (a transit detour, a moved stop, a shuttle), `tow` (no-parking and tow rules).
- `year`: the season the source speaks for.
- `parades`: the ids it covers, listed out. Never worked out from the city name.
- `time`: `closure` only, `HH:MM`, the hour the source gives for the streets shutting; `null` or absent when the source gives none. Reopening times, street names and anything else go in `text`.
- `text`: one or two plain sentences in the session's own words, 240 characters at most. A summary, never the source's paragraph copied.
- `sources`: ids from `data.sources`, at least one. `checked`: the date the page was opened and read.
- `version` stays 1: the list is optional and nothing that reads the file today looks at it.

### Checker rules (`lib/check-data.mjs`, tests in `tests/check-data.test.mjs`)

- 18: `notices`, when present, is a list of objects; each `id` is lowercase letters, digits and hyphens, and unique.
- 19: `kind` is one of the three; `year` is a whole number of four digits; `parades` is a non-empty list of known parade ids with no repeats.
- 20: `text` is a non-empty string of at most 240 characters. (The stray-text rule already covers em dashes, @ signs and long digit runs.)
- 21: `sources` is a non-empty list of known source ids; `checked` is a valid ISO date.
- 22: `time` is allowed only on a `closure` (a `bus` or `tow` notice has no `time` key at all) and is `HH:MM` or `null`. A closure time later than the parade's start that year (the year entry's time, else `usualTime`) is reported: it is almost surely a typing slip.

### The view model (`lib/view-model.mjs`, tests in `tests/parking.test.mjs`)

`parkingInfo(data, row, year)` returns `{ groups, empty }`. Pure; no HTML.

- `groups`: one per kind that has anything to show, in the order closure, bus, tow, each `{ kind, heading, items }`. Headings: "Street closures", "Bus", "No parking and towing".
- For each kind: the notices of the newest season up to `year`. When none of those has a city, transit or organiser source, the notices that do from the newest older season follow them (ruled 11-23-26: "Show both, labeled"). A notice for a later season is never shown.
- An item: `{ text, timeText, lastSeasonYear, reported, sourceLinks, checkedText }`.
  - `timeText`: `formatTime(time)` when a time is set, else `null`.
  - `lastSeasonYear`: the notice's year when it is earlier than `year`, else `null`.
  - `reported`: true when none of its sources is of kind `city`, `transit` or `organiser`.
  - `sourceLinks`, `checkedText`: as on a parade row.
- `empty`: true when there is no group. `year`: the season asked for, so the page can say which season is not yet published.

### The parade page (`lib/views.mjs`, tests in `tests/views.test.mjs`)

`paradeView` takes `parking` (the `parkingInfo` result) and `hasRings`, and puts a section after the route block:

- Heading "Parking and getting there".
- First line, always: "Only what a city, the transit authority or an organiser has published. This page does not know where there are free spaces."
- Per group, its heading, then per item:
  - a closure with a time: "Streets close at <timeText>." then the text; without a time, the text alone.
  - `lastSeasonYear` set: the item starts "From the <year> season:" and ends "Not yet published for <season year>." (Not "last season": a notice can be older than that.)
  - `reported` true: the item starts "Reported:".
  - "Sources:" with links, and "Checked <checkedText>.", through the same `sourcesBlock` the date uses.
- `empty`: "No city, transit or organiser page has published closure, bus or towing details for this parade yet."
- When `hasRings`: "The rings on the map are an estimate: about 5, 10 and 15 minutes on foot from the route, measured in a straight line. Real streets take longer."
- Last line, always: "Closures and rules change. Check the source on the day."
- No "be parked by" line: the margin would be this page's own number, not a published one (ruled 11-23-26: "Leave it out").

Tests: each line above for a fitting input; a closure with and without a time; a last-season item; a reported item; the empty case; the rings line only with `hasRings`; a value with `<` and `"` comes out escaped; no em dash; the word "live" appears nowhere.

### Walk rings (`lib/walk-rings.mjs`, `lib/map-data.mjs`, `site/map.mjs`, tests in `tests/walk-rings.test.mjs`)

- `WALK_METRES_PER_MINUTE = 80` (about 3 miles an hour). `RING_MINUTES = [5, 10, 15]`, so rings at 400, 800 and 1200 metres. The map already reaches 1.5 km past every route (`MAP_PAD_KM`), so the map file is not re-cut.
- `walkRings(coords, { minutes, cellMetres = 30 })`: pure, browser-safe, no dependencies. Projects the route onto a flat grid about its centre, takes each grid corner's distance to the nearest part of the line, and walks the grid (marching squares) to draw the line where that distance equals each ring's. Returns one GeoJSON Feature per ring, a MultiLineString of closed loops, with properties `{ minutes, metres, label }`; `label` is `"5 min walk (estimate)"`.
- Worked out in the browser when a map opens, not at build time: it adds nothing to the download and nothing to the saved copy.
- `ringLayers({ source, font, dark })` in `lib/map-data.mjs`: a thin dashed line per ring, drawn under the route line, and the label repeated along it, so the word "estimate" is on the map itself. Under the map's legend the page adds its own paragraph: "Dashed rings: about 5, 10 and 15 minutes on foot from the route, in a straight line. An estimate." It and the parking section's rings sentence are taken away if the rings cannot be drawn.
- A parade with no route line has no map and so no rings; its parking section still shows.
- Tests: for a straight line, every point of a ring lies within one cell of its distance from the line, and the 400 metre ring's length is close to twice the line's length plus a circle's; a loop route gives an outer loop (and an inner one only when the loop is wide enough); rings never cross each other; a two-point route works; the label carries "estimate".
- Browser check, by hand as for Task 6: the rings sit where the map's own scale says they should, in light and dark, on a straight route and a loop, and the map stays quick on a phone.

### The rest of the wiring

- `site/app.mjs`: passes `parkingInfo(...)` and `hasRings` to `paradeView`. `site/map.mjs`: adds the ring source and layers. `lib/build-site.mjs`: `walk-rings.mjs` joins `BROWSER_LIBS`. The notices ride inside `data/parades.json`, so the build and the saved copy need no other change.
- `scripts/season.mjs` prints, under the season, the parades with no notice for that year, so the January recheck has a list to work from.
- The calendar file is not changed.

### Part B: the facts

Enter only what is read on the page itself, opened by the session. A search listing is not a reading.

- Pages to open: each city with a parade (Biloxi, Gulfport, Ocean Springs, Pascagoula, Bay St. Louis, Waveland, Pass Christian, Long Beach, D'Iberville, Gautier, Moss Point, Diamondhead), the county for the parades outside a city (Lizana, Vancleave, St. Martin), the transit authority, and each organiser's own page where it has one.
- Known so far: Biloxi published route maps with closure times and rules for 2026, and a guide to the parades and traffic (`docs/research/build-constraints.md`, section 3; the map file was read for routes, the guide was not opened). News stations carried Pass Christian's closures.
- Nothing is expected for 2027 before January. What is read now goes in as 2026 and shows as last season's.
- A news page that repeats a city's closure list may be entered when the city's own page cannot be found; it shows as "Reported:".
- Where sources disagree, enter one notice per source and say so in each text. Do not pick.
- What could not be found is written down in `docs/research/` with the pages tried, so next year's pass starts from it.

### Answered by the developer (11-23-26)

1. "Be parked by": left out.
2. Closed streets drawn on the map (idea P1): later. Words only for go-live.

### Where it stands (11-23-26)

- Part A is built (wave w3) and Part B's first pass is entered: 22 notices from 8 source pages, for 12 of the 26 parades, all from the 2026 or 2024 season (`scripts/data-fixes/2026-11-23-parking-notices.mjs`, `docs/research/parking-facts.md`). Nothing for 2027 is published yet.
- Checked in a desktop browser at phone width: a parade with a city closure time, one with a news report beside an older city notice, one with nothing published, rings in light and dark on two routes, no console errors. Not checked: a real phone.
- Each January: `npm run season` lists the parades with no notice for the new season.

## Hand work this adds each year

- Wave 1: none. Dates, labels and the season roll over from the data file and the slot rules.
- Task 6: re-cut the map only if a route moves outside the band.
- Task 7: each January, open about 13 pages (one per city, the transit authority) plus any organiser page, and type the closure, bus and tow notices for the new year: at most three short notices per city, each covering all of that city's parades it applies to. Until a new year's notice is typed, last season's keeps showing, labeled. Walk rings: none.

## Not in this plan

Estimates of any kind (when it reaches you, clear of you), sightings, the backend, favorites, night mode. Those are Step 2 and Step 3 in `docs/04-recommendation.md`.
