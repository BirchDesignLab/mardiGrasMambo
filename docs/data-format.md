# Data format

Every fact the page shows lives in three hand-edited JSON files in `data/`. Two more are generated. `npm run check` validates the parades against the route definitions, the traced lines and the drive times; it ends with `0 problems` when they agree, and lists every problem otherwise, with where it is. `data/site.json` is not part of that check.

| File | Edited by | Holds |
|---|---|---|
| `data/parades.json` | Hand | Regions, sources, parades, their dates, and published notices. |
| `data/route-defs.json` | Hand | Each route in words. |
| `data/site.json` | Hand | The page's name, tagline, time zone and service addresses. |
| `data/routes/*.geojson` | `scripts/trace-routes.mjs`, `build-boxed-in.mjs`, `build-sit-down.mjs` | The traced lines. Do not edit by hand. |
| `data/drive-times.json` | `scripts/build-drive-times.mjs` | Drive times between towns. Do not edit by hand. |

Dates are ISO (`2027-02-09`). Times are 24-hour local time (`13:00`), or `null` when not known. Coordinates are `[longitude, latitude]`, except a `bbox`, which is `[south, west, north, east]`.

Anywhere in `data/parades.json`, the checker refuses an em dash, an `@` sign and a run of ten or more digits. That keeps email addresses and phone numbers out by accident.

## Quick recipes

**A date got confirmed.** Find the parade by its `id`. Add or edit its entry under `years`:

```json
"2027": {
  "date": "2027-02-09",
  "time": "13:00",
  "status": "confirmed",
  "sources": ["msgcca"],
  "checked": "2027-01-05"
}
```

`checked` is the day you read the page. If the page you read is not yet in `sources`, add it there first (see [Sources](#sources)). Run `npm run check`.

**A schedule was posted.** `node scripts/agree-sources.mjs` reads the schedule sources and prints what the [agreement rules](#agreement-rules) would change; `--write` makes those changes. Read what it held for a person.

**The date breaks the usual pattern.** The checker refuses a date that does not fall on the parade's `slot`. If the organiser really moved it, add a written reason to that year's entry, such as `"slotException": "Moved a week earlier, per the organiser's page."`.

**A closure or tow rule was posted.** Add an entry to `notices` (see [Notices](#notices)). `npm run season` lists the parades still without a closure, bus or tow notice for the season.

**A new parade.** Add an entry to `parades` with every field below. Give it a slot even if this year's date is known, so next year's Expected date can be worked out.

## `data/parades.json`

```json
{
  "version": 1,
  "regions": { ... },
  "sources": { ... },
  "parades": [ ... ],
  "notices": [ ... ],
  "kreweCards": [ ... ],
  "places": [ ... ]
}
```

`version` must be `1`.

### Regions

```json
"ms-coast": {
  "name": "Mississippi Gulf Coast", "shortName": "the Coast", "title": "Every parade on the Coast", "slug": "coast",
  "counties": ["Hancock", "Harrison", "Jackson"],
  "bbox": [30.1, -89.75, 30.75, -88.35], "osm": "mississippi-latest.osm.pbf"
}
```

| Field | Rule |
|---|---|
| key | The region id that parades point to. |
| `name` | Required. Shown in the region picker. |
| `counties` | A non-empty list of names (parishes in Louisiana). A parade's counties must all be in its region's list. |
| `slug` | Optional. The region's short address: `/<slug>` and `#/r/<slug>`. Lowercase letters, digits and dashes; unique. |
| `shortName`, `title` | Optional. The name in sentences, and the heading of the region's list. |
| `bbox` | Optional. `[south, west, north, east]`: the box street data is cut from, and how scripts tell which region a route is in. |
| `osm` | Optional. The Geofabrik state file that holds the region, saved under `.cache/osm/` (see `scripts/build-street-extract.mjs`). |

A region with no parades is not listed on the page. The build writes each listed region's data on its own (`data/r/<region>/`), so a phone saves only the region it picks.

### Sources

```json
"msgcca": { "name": "Gulf Coast Carnival Association", "kind": "organiser", "url": "https://www.msgcca.org/" }
```

| Field | Rule |
|---|---|
| key | The source id that dates, notices and routes point to. Convention: who it is, plus the season when the page is season-specific (`biloxi-2026`). |
| `name` | Required. Shown as the link text. |
| `kind` | One of `organiser`, `city`, `transit`, `tourism`, `news`, `krewe`, `business`. Only the first three can make a date Confirmed. `krewe` and `business` are for what a krewe or a business sent in. |
| `url` | Must start with `https://`. |

### Parades

```json
{
  "id": "gcca",
  "name": "Gulf Coast Carnival Association parade",
  "region": "ms-coast",
  "city": "Biloxi",
  "counties": ["Harrison"],
  "organiser": "Gulf Coast Carnival Association",
  "tags": ["day"],
  "slot": { "type": "offset", "days": 0 },
  "usualTime": "13:00",
  "follows": null,
  "route": { "status": "map-seen", "group": "biloxi-main", "note": "" },
  "years": { "2027": { ... } }
}
```

| Field | Rule |
|---|---|
| `id` | Lowercase letters, digits and hyphens. Unique. It appears in the page address (`#/p/gcca`), so do not change it once live. |
| `name` | Shown as the parade's title. |
| `region` | A key of `regions`. |
| `city` | The town, as shown. Also the town used for drive times. |
| `counties` | A non-empty list, each in the region's counties. |
| `organiser` | A name, or `null` when not known. |
| `tags` | Exactly one of `day` or `night`, plus any of `kids`, `pets`, `walking`, `golf-carts`, `jeeps`. They drive the list's filters. |
| `slot` | When it usually rolls. See below. |
| `usualTime` | `HH:MM` or `null`. Shown, labeled as the usual time, for a date worked out from the slot and for a Confirmed date whose source gives no time. |
| `follows` | The `id` of the parade this one rolls right behind on the same day, or `null`. Both pages then say so. |
| `route.status` | `map-seen`: a published route map was seen. `text`: the route is known from written descriptions only. `none`: no route known. `image-reported` is also allowed; no parade uses it today. |
| `route.group` | The route group in `data/route-defs.json`, shared when parades share a route. `null` exactly when the status is `none`. A `map-seen` group must have a definition there (or be listed under `pending`). |
| `route.note` | Shown on the parade page when it has no traced line. Empty string when there is nothing to say. |
| `years` | One entry per season, keyed by the four-digit year. See below. |

#### Slots

A slot says when a parade usually rolls, so a season with no published date still gets an Expected one.

| Type | Fields | Example |
|---|---|---|
| `nth-weekday` | `month` 1 to 12, `n` 1 to 5, `weekday` (`sun`, `mon`, `tue`, `wed`, `thu`, `fri`, `sat`) | `{ "type": "nth-weekday", "month": 1, "n": 1, "weekday": "sat" }`: the first Saturday of January. |
| `date` | `month` 1 to 12, `day`. A fixed day; December belongs to the season after it | `{ "type": "date", "month": 1, "day": 6 }`: Twelfth Night, whatever the weekday. |
| `offset` | `days`, a whole number counted from Fat Tuesday | `{ "type": "offset", "days": 0 }` is Fat Tuesday. `-3` is the Saturday before. `5` is the Sunday after. |

Fat Tuesday is worked out from Easter, so offsets follow the carnival calendar every year without edits.

#### Years

| Field | Rule |
|---|---|
| `date` | A real ISO date that matches the slot, unless `slotException` gives a reason. |
| `time` | `HH:MM` or `null`. A Confirmed date with no time shows the usual time and says it is the usual one. |
| `status` | `confirmed`: read on an organiser, city or transit page, and at least one of `sources` must be of those kinds. `reported`: another source, such as news or tourism, gives it. The page shows `reported` as Expected and says a news or tourism source gives the date. |
| `sources` | At least one source id. |
| `checked` | The ISO date the sources were last read. |
| `note` | Optional. Shown with that season's date. |
| `slotException` | Optional. A written reason the date does not match the slot. Must not be empty. |

A season with no entry is shown as Expected, worked out from the slot. The parade page then shows last season's date and sources.

### Notices

Published closures, bus changes, tow rules, posted rules for parade-goers, and help points.

```json
{
  "id": "biloxi-closure-second-liners-2026",
  "kind": "closure",
  "year": 2026,
  "parades": ["second-liners"],
  "time": "11:30",
  "text": "Howard Ave at Bellman St closes earlier, at 9:00 am, for staging. The route stays closed until the parade ends.",
  "sources": ["biloxi-2026"],
  "checked": "2026-11-23"
}
```

| Field | Rule |
|---|---|
| `id` | Lowercase letters, digits and hyphens. Unique. |
| `kind` | `closure`, `bus`, `tow`, `rule` or `help`. |
| `year` | The season it was published for, four digits. A notice from an earlier season is shown with its year, as not yet published for this one. |
| `parades` | A non-empty list of parade ids, no repeats. May be left out when `cities` is given. |
| `cities` | Optional. A non-empty list of city names, each one some parade's `city`. The notice covers every parade in those cities, including ones added later, so a rule a city posts for its whole season needs no edit when a parade is added. The build writes it out as the plain list of parade ids. |
| `time` | Closures only, and optional. When the streets close, `HH:MM` or `null`. Must not be later than the parade's start. |
| `text` | At most 240 characters. Summarise in your own words; do not paste the city's text. |
| `sources` | At least one source id. |
| `checked` | The ISO date the source was last read. |

`npm run season` counts only `closure`, `bus` and `tow` when it lists the parades without a notice.

### Krewe cards and places open during the parade

Both come in through the page's forms ("Is this your krewe? Send its card", "Open on the route? Add your business"). They arrive in the reports inbox labeled `submission`. Nothing shows until someone checks the link and copies the entry in by hand. Give each its own source of kind `krewe` or `business`, pointing at the link that was checked. Both lists are optional.

```json
"kreweCards": [
  { "parade": "gcca", "year": 2027, "theme": "Under the sea", "signatureThrow": "Light-up beads", "floats": 24, "join": "Ask at the den in March.", "sources": ["gcca-card-2027"], "checked": "2026-12-01" }
],
"places": [
  { "id": "corner-cafe-2027", "name": "Corner Cafe", "year": 2027, "parades": ["gcca"], "where": "Howard Avenue at Lameuse Street", "offers": ["open", "restroom"], "hours": "10 am to 6 pm", "sources": ["corner-cafe"], "checked": "2026-12-01" }
]
```

| Field | Rule |
|---|---|
| card `parade` | A parade id. One card per parade and season. |
| card `theme`, `signatureThrow`, `join` | Optional, at most 80, 80 and 200 characters. At least one of these or `floats`. |
| card `floats` | Optional whole number, 1 to 999. |
| place `id` | Lowercase letters, digits and hyphens. Unique. Convention: the name plus the season. |
| place `name`, `where` | Required, at most 80 and 120 characters. |
| place `parades` | A non-empty list of parade ids. |
| place `offers` | Any of `open`, `restroom`, `food`, `drinks`, `king-cake`. |
| place `hours` | Optional, at most 80 characters. |
| `year`, `sources`, `checked` | As for notices. |

A card shows on the parade page from its season on, marked with its season once it is older. A place shows only in its own season, because it goes stale. Hand work: about five minutes per entry, and places are sent again each season.

## `data/route-defs.json`

```json
{
  "version": 1,
  "routes": { "biloxi-main": { ... } },
  "pending": {}
}
```

`routes` holds one definition per route group. `pending` holds groups known to need a definition that is not written yet.

```json
"biloxi-main": {
  "town": "Biloxi",
  "bbox": [30.38, -88.93, 30.42, -88.86],
  "year": 2026,
  "review": "developer-reviewed",
  "directionKnown": true,
  "aliases": { "Howard Avenue": ["West Howard Avenue", "East Howard Avenue"] },
  "start": { "street": "Main Street", "cross": "Esters Boulevard" },
  "legs": [
    { "along": "Main Street", "to": "Beach Boulevard" },
    { "along": "Beach Boulevard", "to": "Lameuse Street" }
  ],
  "read from": ["wlox-2026", "biloxi-2026", "cta-maps-2026"],
  "note": "Shared by two parades; the city map says they follow the same route."
}
```

| Field | Rule |
|---|---|
| key | The group id parades point to. Every group must be used by at least one parade. |
| `town` | The route's town, shown in the route preview and the season dashboard. |
| `bbox` | Required. `[south, west, north, east]`, south below north and west below east. Every traced point must fall inside. |
| `year` | The season of the map or text it was read from. The page says "Not yet confirmed" for a later season. |
| `review` | `unreviewed` or `developer-reviewed`. Only a person who has checked the traced line against the route's sources sets the second. |
| `directionKnown` | `false` when the sources show a loop but not which way round it runs. The page then draws no arrows and says so. |
| `aliases` | Optional. Other names the open data uses for a street on the route. |
| `start` | Required. `street` plus `cross` (the corner), or `street` plus `point` `[lon, lat]` (the street's nearest point to it). |
| `legs` | At least one. Each is `along` plus `to` (walk this street to where it meets that one), or `along` plus `point`. |
| `bridgeGapsMetres` | Optional, a number. Joins pieces of one street whose ends are closer than this but share no point. Say so in `note`. |
| `joinCornersMetres` | Optional, a number. Where two streets share no point (they meet through an unnamed roundabout, say), joins an end of one to the nearest point of the other when closer than this. Say so in `note`. |
| `read from` | Required. A list of the source ids the route was read from. |
| `note` | For whoever edits the route; not shown on the page. Explain any alias, point or bridged gap. |
| `checked by script` | Optional: `{ "read", "detail" }`, plus `"against": "map"` when the check was against a published map. Written by `scripts/routes-from-blocks.mjs` or `scripts/routes-from-maps.mjs` when the traced line passed the automated checks (below). The page then adds that a script checked the line against the blocks the source names, or against the published map. |

**Routes written from block ranges.** The New Orleans City Council writes each route as streets and house-number blocks ("900 block through 1500 block of Napoleon Avenue"). `node scripts/routes-from-blocks.mjs --write` turns those into definitions with no one reading a map (`lib/route-from-blocks.mjs`): street names matched to the open data's spelling, a turn where each street meets the next, and the two ends placed from OpenStreetMap address points where the house numbers enter the first block or leave the last. It traces each one and keeps only those that pass `lib/route-checks.mjs`: one connected line; at least 85% of the addresses in each named block range (leaving out the first and last blocks, where it turns) lie along it; no longer than one and a half times what the named blocks span. A route that fails stays as words. The parades the source puts on a kept route get `route.status` `text` and its group.

**Routes read off a published map.** The City of Mobile publishes each route (A to I) only as a map, a vector PDF with the season's parades printed above it. `node scripts/routes-from-maps.mjs --write` reads them with no one placing a map by hand (`lib/route-from-map.mjs`, with the line reading in `lib/pdf-text.mjs`). It puts the map on the ground from its own street labels: where the lines through two labels cross on the page is matched to where those streets meet in the open data, and the best fit of scale, turn and shift over all such pairs places every point. It then reads, along the map's route line, which street each stretch runs beside, puts the start and finish at the corners nearest the map's START and FINISH marks (a loop drawn once, whose line stops where its first block turned, finishes back at its start), traces the result, and keeps it only when at least 90% of the map's street labels land on their street and the traced line and the map's line stay within 60 m of each other. The parades printed on a kept map get `route.status` `map-seen` and its group; their names are matched like any source's (`data/aliases.json`).

After changing a definition, run `node scripts/trace-routes.mjs`, then `node scripts/build-boxed-in.mjs` and `node scripts/build-sit-down.mjs` (those two need the state street file). `npm run check` reports a traced file as stale when its definition changed and it was not traced again. A traced line must be between 0.1 and 10 miles long.

## `data/site.json`

| Field | Rule |
|---|---|
| `name` | The page's name. |
| `shortName` | The name under the home screen icon. |
| `tagline` | One line, shown on the page and in its description. |
| `origin` | The page's public address, `https://` with no path. Share links, calendar files, the window sign's code and route cards use it. The go-live check (`scripts/check-dist.mjs`) fails while it is `null`. |
| `live` | The backend's address (sightings and parking reports), `https://` with no path. `null` hides the send buttons and sends and fetches nothing; your own sightings and text links still work. |
| `corrections` | The report worker's address. `null` hides the "Something wrong?" form. |
| `turnstileSiteKey` | The bot check's site key, or `null` for no bot check. |
| `timeZone` | An IANA zone name. Calendar files need its rules in `lib/ics.mjs`; the sun side assumes US Central time (see [how-it-works.md](how-it-works.md#use-it-for-another-region)). |

## `data/aliases.json`

Other names the schedule sources use for a parade, for `scripts/parse-sources.mjs`. Hand-edited.

```json
{
  "version": 1,
  "aliases": { "pine-island": ["MKOPI"] }
}
```

| Field | Rule |
|---|---|
| key | A parade `id`. |
| value | A non-empty list of names as a source writes them. |

Most names need no alias: before comparing, the parser takes out case, accents, apostrophes, numbers and filler words ("Krewe of", "Mardi Gras", "Parade"), and a name matches when all its words are in a parade's name, or the other way round, within the same region. Add an alias only when the report lists a known parade as a possible new one. A name that matches nothing is reported, never added.

## Agreement rules

`scripts/agree-sources.mjs` turns the parsed schedules into `years` entries by rule (`lib/agree.mjs`), so a posted schedule needs no hand copying:

- An organiser, city or transit source makes a date Confirmed; tourism or news makes it Reported. A list that lays dates out from each parade's usual day (marked `projected` in `lib/parsers/index.mjs`) never writes a date.
- Sources that disagree: the stronger one is kept and the other goes in the season's `note` ("A news list gives Saturday, February 6, 2027."). Two sources of the same weight that disagree are held for a person; the data is left as it is.
- A source the season already cites, read again with a new date or time, means the parade moved: the new reading replaces the old one.
- A time is taken only from a source that gave the date, at the date's weight, and never when it was written without am or pm. Different times from sources of the same weight leave the time out, and the note says so.
- A date off the parade's slot is written only from a Confirmed source or when two sources give it, with a `slotException` saying which. Otherwise it is held.
- Nothing is removed. A parade a list leaves out is reported; a name that matches no parade is reported as a possible new parade.
- `checked` moves to the day of the reading when a source the season already cites still gives the same date. A new page gets its own entry in `sources`, named after the source and the season.

### Seeding new parades

`node scripts/agree-sources.mjs --seed` first adds the parades a schedule lists and the data lacks (`lib/seed.mjs`), then applies the rules above, which write their seasons. Only sources marked `seed` in `lib/parsers/index.mjs` seed, lowest number first, so the list with the cleanest names and places sets each entry. A new parade gets:

- an `id` and title from the name ("Order of Inca parade"), with the region's slug added when the id is taken;
- its town and county from `data/seed.json`;
- a slot from the date (January 6 keeps its day; everything else counts from Fat Tuesday), so later seasons are Expected without edits;
- its usual time, route name and the parade it follows, each from the strongest source that gives one;
- `night` when it starts at 4 pm or later, or when the parade it follows does; else `day`;
- `organiser: null` and a route of `none` with the route's name in the note, until a route is traced.

## `data/seed.json`

The hand-kept part of seeding.

| Field | Rule |
|---|---|
| `towns` | Per region, each place as a source writes it, with the `city` shown and the `county` it is in. A place not listed is held for a person, never guessed. |
| `skip` | Names a schedule lists that are not parades. |
| `names` | Spellings to fix before matching ("Joe CainSociety" from a PDF's spacing). |

## Generated files

**`data/routes/<group>.geojson`.** One GeoJSON line per route group. Its properties carry the group, town, year, review state, direction, each leg with its length, the total length, a hash of the definition it came from, and the OpenStreetMap attribution. `scripts/build-boxed-in.mjs` adds `boxedIn` (the boxed-in streets, their total length and their own review state). `scripts/build-sit-down.mjs` adds `sitDown` (benches and named places). Rerun the scripts instead of editing.

**`data/drive-times.json`.** Road miles and minutes for every pair of parade towns in the same region, under `pairs`, keyed `"Town A|Town B"` in alphabetical order. The checker requires a pair for every two towns of a region, so adding a parade in a new town means running `scripts/build-drive-times.mjs` again; each region is read from its own state file.
