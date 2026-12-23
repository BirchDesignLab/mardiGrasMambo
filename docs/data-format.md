# Data format

Every fact the page shows lives in JSON files in `data/`. People edit most of them by hand, through a pull request; scripts write the rest. `npm run check` validates all of it together and ends with `0 problems` when the files agree. Otherwise it lists every problem, with where it is.

| File | Edited by | Holds |
|---|---|---|
| `data/edition.json` | Hand | The page's name, tagline, time zone, service addresses, the calendars and kinds it knows, and its states with the order of the regions in each. |
| `data/regions/<region>/region.json` | Hand | One region: its name, address, counties, map box and towns. |
| `data/regions/<region>/events.json` | Hand, or the schedule scripts | The region's parades (series), each with its usual slot and, per season, its runs. |
| `data/regions/<region>/notices.json` | Hand | Published closures, bus changes, tow rules, posted rules and help points. |
| `data/regions/<region>/sources.json` | Hand, or scripts | The pages the facts were read from, each naming its publisher. |
| `data/regions/<region>/submitted.json` | Hand | Optional. Krewe cards and places open during the parade, once checked. |
| `data/publishers.json` | Hand | Who publishes the sources: a name and a home page. |
| `data/organisers.json` | Hand | Who runs the parades: a name for each organizer id. |
| `data/ids.json` | Hand, or scripts | The ledger of ids: every id ever used, with the day it first appeared. |
| `data/ledger/<season>.jsonl` | Scripts | The season ledger: one line for each change a script made. |
| `data/route-defs.json` | Hand | Each route in words. |
| `data/routes/*.geojson` | `scripts/trace-routes.mjs`, `build-boxed-in.mjs`, `build-sit-down.mjs` | The traced lines. Do not edit by hand. |
| `data/routes/history/*.geojson` | Route scripts | A traced line a later season replaced. Never deleted. |
| `data/closures.json` | `scripts/trace-closures.mjs` | The lines drawn for closures. Do not edit by hand. |
| `data/drive-times.json` | `scripts/build-drive-times.mjs` | Drive times between towns. Do not edit by hand. |
| `data/flags.json` | Hand | The switches a feature hides behind until it ships. |
| `data/aliases.json`, `data/seed.json` | Hand | What the schedule scripts need to match names and place new parades. |

How the files point at each other:

```mermaid
flowchart LR
  edition["edition.json<br/>region order"] --> region["region.json"]
  region --> events["events.json<br/>series"]
  events --> runs["seasons and runs"]
  runs --> sources["sources.json"]
  sources --> publishers["publishers.json"]
  events --> organisers["organisers.json"]
  events --> defs["route-defs.json<br/>route group"]
  defs --> lines["routes/*.geojson"]
  region --> notices["notices.json"]
  notices --> sources
```

Dates are ISO (`2027-02-09`). Times are 24-hour local time (`13:00`), or `null` when not known. Coordinates are `[longitude, latitude]`, except a `bbox`, which is `[south, west, north, east]`.

In the edition, region, event, notice, source and publisher files, the checker refuses an em dash, an `@` sign and a run of ten or more digits. That keeps email addresses and phone numbers out by accident.

`/data/r/*` on the built site is the phone's internal data: the build cuts each region's files down to what that region's page needs. It is not a published format. Nothing outside the page should read it, and its shape can change with any release. The files described here are the format.

## Quick recipes

**A date got posted.** (The examples use a parade whose slot is the Saturday before Fat Tuesday, which is February 6 in 2027.) Open the region's `events.json`, find the parade by its `id`, and add a run under the season in `seasons` (see [Runs](#runs)). If the page you read is not yet in the region's `sources.json`, add it first (see below). Run `npm run check`.

```json
"2027": {
  "runs": [
    {
      "date": "2027-02-06",
      "time": "13:00",
      "evidence": "reported",
      "sources": ["wlox-2027"],
      "checked": "2026-12-20"
    }
  ]
}
```

**A date got confirmed.** In that run, change `evidence` to `confirmed`, add the organizer's, city's or transit page to `sources`, and set `checked` to the day you read it. The checker refuses `confirmed` without one of those three kinds of source. If the page gives no time, leave `time` as `null`; the page then shows the usual time and says so.

**A parade moved, was postponed or was canceled.** Edit the run, not the slot. Set `state` and give your source:

- Moved: `"state": "moved"`, `date` the new day, `movedFrom` the old one.
- Postponed with no new date: `"state": "postponed"`, `date` and `time` both `null`, `movedFrom` the day it was set for.
- Canceled: `"state": "cancelled"`, `date` the day it would have rolled.
- Not held this season at all: `"state": "not-held"`, `date` and `time` both `null`, and it is the season's only run.

Set `evidence` and `sources` to what the announcement was read from, and `checked` to the day you read it. A new date that breaks the slot needs `slotException` with a written reason; see [Runs](#runs). To bring a parade back to normal, remove `state` and `movedFrom` and put the day right.

**A schedule was posted.** `node scripts/agree-sources.mjs` reads the schedule sources and prints what the [agreement rules](#agreement-rules) would change; `--write` makes those changes. Read what it held for a person. It never writes a state: a cancellation, a move or a postponement is always a person's edit.

**A closure or tow rule was posted.** Add a notice to the region's `notices.json` (see [Notices](#notices)). `npm run season` lists the parades still without a closure, bus or tow notice for the season.

**A new parade.** Add a series to the region's `events.json` with every field in [Series](#series), and give it a `slot` even if this year's date is known, so next year's Expected date can be worked out. Add its town to the region's `places` if it is new. Add an entry for the series (and its route group, if new) to `data/ids.json` with today's date as `appeared`; the checker names any id that has no entry. Run `node scripts/format-data.mjs` and `npm run check`.

**A new source and its publisher.** Add the page to the region's `sources.json`:

```json
"city-of-biloxi-2027": {
  "name": "City of Biloxi 2027 parade page",
  "kind": "city",
  "url": "https://www.biloxi.ms.us/mardi-gras/",
  "publisher": "city-of-biloxi"
}
```

Then check that `publisher` is in `data/publishers.json`. A publisher is the site, not the page: add `{ "name": "City of Biloxi", "url": "https://www.biloxi.ms.us" }` when no page of that site is there yet. Give each new source and publisher an entry in `data/ids.json`, kinds `source` and `publisher`. A source belongs to one region; a page two regions cite is listed once in each, under two ids.

## The layout, and the formatter

Every file the table marks as hand-edited or script-written, from `data/edition.json` to `data/ids.json`, is kept in one layout so a change in git is only the change: keys in the order the shapes below give, two-space indent, one trailing newline, and a list of short strings, numbers, booleans or nulls on one line when that line, indent included, is at most 100 characters.

`node scripts/format-data.mjs` rewrites each file in that layout, and `node scripts/format-data.mjs --check` only lists the files that are off. `npm run check` reports such a file too: `not in the canonical layout; run node scripts/format-data.mjs`. Scripts that write data go through the same formatter, so the layout holds without anyone thinking about it.

## `data/edition.json`

```json
{
  "name": "Mardi Gras Mambo",
  "shortName": "Mambo",
  "tagline": "Mardi Gras parades in Louisiana, Mississippi and Alabama, on one phone page. Works with no signal.",
  "origin": "https://mardigrasmambo.app",
  "live": "https://api.mardigrasmambo.app",
  "corrections": null,
  "turnstileSiteKey": null,
  "timeZone": "America/Chicago",
  "storagePrefix": "mambo-",
  "calendars": ["carnival", "civil"],
  "kinds": ["parade"],
  "states": [
    { "id": "la", "slug": "louisiana", "name": "Louisiana", "regions": ["la-nola", "la-bayou", "la-capital", "la-acadiana", "la-southwest", "la-north"] },
    { "id": "ms", "slug": "mississippi", "name": "Mississippi", "regions": ["ms-coast"] },
    { "id": "al", "slug": "alabama", "name": "Alabama", "regions": ["al-mobile"] }
  ],
  "oldPaths": { "coast": "ms-coast", "nola": "la-nola", "mobile": "al-mobile" }
}
```

| Field | Rule |
|---|---|
| `name` | The page's name. |
| `shortName` | The name under the home screen icon. |
| `tagline` | One line, shown on the page and in its description. |
| `origin` | The page's public address, `https://` with no path. Share links, calendar files, the window sign's code and route cards use it. The go-live check (`scripts/check-dist.mjs`) fails while it is `null`. |
| `live` | The backend's address (sightings and parking reports), `https://` with no path. `null` hides the send buttons and sends and fetches nothing; your own sightings and text links still work. |
| `corrections` | Kept as `null`; nothing reads it. Corrections go to the backend at `live` (`POST /v1/report`), and the "Something wrong?" form shows whenever `live` is set. |
| `turnstileSiteKey` | The bot check's site key, or `null` for no bot check. |
| `timeZone` | An IANA zone name. Calendar files need its rules in `lib/ics.mjs`; the sun side assumes US Central time (see [how-it-works.md](how-it-works.md#use-it-for-another-region)). |
| `storagePrefix` | What the page's saved settings are named after: lowercase letters, digits and dashes, ending in a dash. |
| `calendars`, `kinds` | The calendars (`carnival`, `civil`) and the kinds of event this edition knows. A series whose `calendar` or `kind` is not listed is refused. Only `parade` is built so far. |
| `states` | The states, in the order the page lists them. Each is `{ id, slug, name, regions }`: `id` two lowercase letters (`ms`), `slug` its address (`/mississippi/`, `#/s/mississippi`), `regions` its region folders in page order. Every region folder is in exactly one state. Slugs are unique, never a path the site uses for itself (`p`, `near`, `print`, `changes`, `embed`, `card`, `feed`, `map`, `data`, `admin`, `og`, `lib`, `vendor`, `fonts`, `icons`) and never also a region slug. A new state is a new entry here plus its folders; no code changes. |
| `oldPaths` | Optional. A region's old one-segment address (`coast`) and the region it now points to. The build writes one redirect each (`/coast/` to `/mississippi/coast/`). |

Flags are not here: `data/flags.json` holds each switch with one sentence on what it does. A flag is off on the live page and on in previews; a feature ships by deleting its flag.

## Regions

`data/regions/<region>/region.json`. The folder name is the region's id.

```json
{
  "id": "ms-coast",
  "slug": "coast",
  "state": "MS",
  "name": "Mississippi Gulf Coast",
  "shortName": "the Coast",
  "title": "Every parade on the Coast",
  "counties": ["Hancock", "Harrison", "Jackson"],
  "bbox": [30.1, -89.75, 30.75, -88.35],
  "osm": "mississippi-latest.osm.pbf",
  "places": ["Bay St. Louis", "Biloxi", "Gulfport"],
  "steward": null
}
```

| Field | Rule |
|---|---|
| `id` | Required. Equals the folder name. Parades and notices point to it through the folder they sit in. |
| `name` | Required. Shown in the region picker. |
| `counties` | A non-empty list of names (parishes in Louisiana). A parade's counties must all be in its region's list. |
| `slug` | Optional. The region's part of its address, under its state's slug: `/mississippi/coast/` and `#/r/mississippi/coast`. Lowercase letters, digits and dashes; unique within its state; never a path the site uses for itself. |
| `state` | The postal code of the state that lists the region in `data/edition.json` (`MS`). An id with a state prefix (`ms-`) must match it. Event data on parade pages names it as the address region. |
| `shortName`, `title` | Optional. The name in sentences, and the heading of the region's list. |
| `bbox` | Optional. `[south, west, north, east]`: the box street data is cut from, and how scripts tell which region a route is in. |
| `osm` | Optional. The Geofabrik state file that holds the region, saved under `.cache/osm/` (see `scripts/build-street-extract.mjs`). |
| `places` | The towns the region's parades and notices use, sorted, each once. A series' `place` and every town a notice names must be listed. |
| `steward` | `null`, or the organization that looks after the region (a krewe, club or city office, never a person). |

A region with no parades is not listed on the page. The build writes each listed region's data on its own, so a phone saves only the region it picks.

## Series

`data/regions/<region>/events.json` is `{ "version": 1, "events": [ ... ] }`. Each entry is one series: a parade that rolls every season.

```json
{
  "id": "gcca",
  "was": [],
  "kind": "parade",
  "shape": "route",
  "calendar": "carnival",
  "name": "Gulf Coast Carnival Association parade",
  "region": "ms-coast",
  "place": "Biloxi",
  "counties": ["Harrison"],
  "organiser": "gulf-coast-carnival-association",
  "tags": ["day"],
  "slot": { "type": "offset", "days": -3 },
  "usualTime": "13:00",
  "route": { "status": "map-seen", "group": "biloxi-main", "note": "" },
  "follows": null,
  "retired": null,
  "seasons": { "2027": { "runs": [ ... ] } }
}
```

| Field | Rule |
|---|---|
| `id` | Lowercase letters, digits and hyphens. Unique. It appears in the page address (`#/p/gcca`), so do not change it once live. |
| `was` | Earlier ids this series answered to, so an old address still finds it. A present series' id is never listed here. |
| `kind` | One of the edition's `kinds`. |
| `shape` | `route`. (`area` and `venues` are reserved and refused until built.) |
| `calendar` | One of the edition's `calendars`: how the slot and the season are counted. |
| `name` | Shown as the parade's title. |
| `region` | Equals the folder it is in. |
| `place` | The town, as shown. Must be in the region's `places`. Also the town used for drive times. |
| `counties` | A non-empty list, each in the region's counties. |
| `organiser` | An id in `data/organisers.json`, or `null` when not known. |
| `tags` | Exactly one of `day` or `night`, plus any of `kids`, `pets`, `walking`, `golf-carts`, `jeeps`. They drive the list's filters. |
| `slot` | When it usually rolls. See [Slots and calendars](#slots-and-calendars). |
| `usualTime` | `HH:MM` or `null`. Shown, labeled as the usual time, for a date worked out from the slot and for a Confirmed date whose source gives no time. |
| `route.status` | `map-seen`: a published route map was seen. `text`: the route is known from written descriptions only. `none`: no route known. `image-reported` is also allowed; no parade uses it today. |
| `route.group` | The route group in `data/route-defs.json`, shared when parades share a route. `null` exactly when the status is `none`. A `map-seen` group must have a definition there (or be listed under `pending`). |
| `route.note` | Shown on the parade page when it has no traced line. Empty string when there is nothing to say. |
| `follows` | The `id` of the parade this one rolls right behind on the same day, or `null`. Both pages then say so. |
| `retired` | `null`, or `{ "since": "2028", "note": "...", "sources": [...], "checked": "..." }` for a parade that no longer rolls: no runs may be written from that season on, and no expected date is worked out. The page says when it last rolled, with the note and source. |
| `seasons` | One entry per season that has anything written, keyed by the four-digit season. See [Runs](#runs). |

A season with no entry still has a date: the page works one out from the slot and labels it Expected. The parade page then shows last season's date and sources.

A season may also hold its own `route` or `follows`, in the same shape as the series', for a season whose route or running order changed. A season with only those and no `runs` is allowed.

### Slots and calendars

A slot says when a parade usually rolls, so a season with no published date still gets an Expected one. The series' `calendar` says how seasons are counted:

- `carnival`: a season ends on Fat Tuesday, so the 2027 season is the one that ends on Tuesday, February 9, 2027, and December belongs to the next season's year. Fat Tuesday is worked out from Easter, so offsets follow the calendar every year with no edits.
- `civil`: a season is a calendar year.

| Type | Fields | Example |
|---|---|---|
| `offset` | `days`, a whole number; optional `from`: `fat-tuesday` (the default), `easter`, or a fixed day as `MM-DD` | `{ "type": "offset", "days": -3 }` is the Saturday before Fat Tuesday. `5` is the Sunday after. |
| `date` | `month` 1 to 12, `day`. A fixed day; on the carnival calendar a December day falls in the season after it | `{ "type": "date", "month": 1, "day": 6 }`: Twelfth Night, whatever the weekday. |
| `nth-weekday` | `month`, `n` 1 to 5, `weekday` (`sun`, `mon`, `tue`, `wed`, `thu`, `fri`, `sat`) | `{ "type": "nth-weekday", "month": 1, "n": 1, "weekday": "sat" }`: the first Saturday of January. |
| `nearest-weekday` | `month`, `day`, `weekday` | The given weekday closest to that day, up to three days either side. |
| `weekday-on-or-after` | `month`, `day`, `weekday` | The first such weekday on or after that day. |

### Runs

A run is one time a parade rolls (or was to roll) in a season. `seasons.<season>.runs` is a list, usually of one. Each run carries two separate facts, and the page never mixes them up:

1. **How sure the date is: `evidence`.** `confirmed` means it was read on an organizer's, city's or transit page, and at least one of the run's `sources` is of one of those kinds. `reported` means another source, such as news or tourism, gives it; the page shows it as Expected and says who reports it. A season with no run at all is Expected too, worked out from the slot.
2. **What is happening: `state`.** Absent means the parade is scheduled for that date. Otherwise `moved`, `postponed`, `cancelled` or `not-held`. A state says what is happening, and `evidence` still says how sure the source is of it.

```json
{ "date": "2027-02-06", "time": "13:00", "evidence": "confirmed", "sources": ["gcca-2027"], "checked": "2027-01-05" }
```

A scheduled run: confirmed, no state.

```json
{ "date": "2027-02-07", "time": "13:00", "evidence": "confirmed", "state": "moved", "movedFrom": "2027-02-06",
  "sources": ["gcca-2027"], "checked": "2027-02-03", "note": "Moved a day for the weather forecast." }
```

Moved: `date` is the new day and `movedFrom` the old one, which is the day the slot gives. The page reads "Moved from Sat, Feb 6" under the name.

```json
{ "date": null, "time": null, "evidence": "confirmed", "state": "postponed", "movedFrom": "2027-02-06",
  "sources": ["gcca-2027"], "checked": "2027-02-05" }
```

Postponed: no new day yet, so `date` and `time` are `null` and `movedFrom` is the day it was set for. When a new day is announced, it becomes a moved run.

```json
{ "date": "2027-02-06", "time": "13:00", "evidence": "confirmed", "state": "cancelled", "sources": ["gcca-2027"], "checked": "2027-02-05" }
```

Canceled: `date` is the day it would have rolled. The page reads "Canceled" where the time goes.

```json
{ "date": null, "time": null, "evidence": "confirmed", "state": "not-held", "sources": ["gcca-2028"], "checked": "2027-12-02",
  "note": "The krewe is not rolling this season." }
```

Not held: the whole season is off. It must be the season's only run, and the parade is listed at the foot of the list as not rolling.

| Field | Rule |
|---|---|
| `date` | A real ISO date, or `null` on a postponed or not-held run. |
| `time` | `HH:MM` or `null`. A Confirmed date with no time shows the usual time and says it is the usual one. |
| `evidence` | `confirmed` or `reported`, as above. |
| `state` | Optional: `moved`, `postponed`, `cancelled` or `not-held`. |
| `movedFrom` | The old date, and only on a moved or postponed run. Different from `date`. |
| `sources` | At least one source id from the region's `sources.json`. |
| `checked` | The ISO date the sources were last read. |
| `note` | Optional. Shown with that season's date. |
| `slotException` | A written reason, never empty. The checker refuses a scheduled or canceled run whose `date`, or a moved or postponed run whose `movedFrom`, is not the day the slot gives, unless this explains it. A second run in one season always needs one. |

The page never shows an estimate it cannot back: a state is shown only because a source said it. On the day, the status line from the backend (see [how-it-works.md](how-it-works.md)) sits beside the written record and never changes it.

## Notices

`data/regions/<region>/notices.json` is `{ "version": 1, "notices": [ ... ] }`: published closures, bus changes, tow rules, posted rules for parade-goers, and help points.

```json
{
  "id": "biloxi-closure-second-liners-2026",
  "kind": "closure",
  "region": "ms-coast",
  "season": "2026",
  "events": ["second-liners"],
  "time": "11:30",
  "draw": [{ "on": "Howard Avenue", "at": "Bellman Street" }],
  "text": "Howard Ave at Bellman St closes earlier, at 9:00 am, for staging. The route stays closed until the parade ends.",
  "sources": ["biloxi-2026"],
  "checked": "2026-11-23"
}
```

| Field | Rule |
|---|---|
| `id` | Lowercase letters, digits and hyphens. Unique. |
| `kind` | `closure`, `bus`, `tow`, `rule` or `help`. |
| `region` | Equals the folder it is in. |
| `season` | The season it was published for, four digits, as text. A notice from an earlier season is shown with its season, as not yet published for this one. |
| `events` | A non-empty list of series ids, no repeats. May be left out when `places` is given. |
| `places` | Optional. A non-empty list of towns from the region's `places`. The notice covers every parade in those towns, including ones added later, so a rule a city posts for its whole season needs no edit when a parade is added. |
| `time` | Closures only, and optional. When the streets close, `HH:MM` or `null`. Must not be later than the parade's start. |
| `draw` | Closures only, and optional. Where to draw the closure on the map: stretches `{ "along", "from", "to" }` or corners `{ "on", "at" }`. Run `node scripts/trace-closures.mjs` after changing it; `npm run check` reports a drawing that is not up to date. |
| `text` | At most 240 characters. Summarize in your own words; do not paste the city's text. |
| `sources` | At least one source id. |
| `checked` | The ISO date the source was last read. |

`npm run season` counts only `closure`, `bus` and `tow` when it lists the parades without a notice.

## Sources, publishers and organizers

`data/regions/<region>/sources.json` is `{ "version": 1, "sources": { "<id>": { ... } } }`.

```json
"msgcca": { "name": "Gulf Coast Carnival Association", "kind": "organiser", "url": "https://www.msgcca.org/", "publisher": "msgcca" }
```

| Field | Rule |
|---|---|
| key | The source id that runs, notices and routes point to. Convention: who it is, plus the season when the page is season-specific (`biloxi-2026`). A source belongs to one region. |
| `name` | Required. Shown as the link text. |
| `kind` | One of `organiser`, `city`, `transit`, `tourism`, `news`, `krewe`, `business`. Only the first three can make a date Confirmed. `krewe` and `business` are for what a krewe or a business sent in. |
| `url` | Must start with `https://`. |
| `publisher` | An id in `data/publishers.json`: the site this page is on. |

`data/publishers.json` is `{ "version": 1, "publishers": { "<id>": { "name", "url", "projected"? } } }`, the `url` being the site's home page. `data/organisers.json` is `{ "version": 1, "organisers": { "<id>": { "name" } } }`. Several sources can share a publisher, and several parades an organizer; naming them once keeps a rename to one edit.

A publisher marked `"projected": true` lays dates out from usual days: its pages may be cited for route words (a route definition's `read from`), never for a date or a notice. The checker fails a run or a notice that cites one of its sources, and a source on its site that names another publisher.

## Krewe cards and places open during the parade

Both come in through the page's forms ("Is this your krewe? Send its card", "Open on the route? Add your business"). They arrive with the corrections, in the admin screen's Reports section, under their own kind. Nothing shows until someone checks the link and copies the entry in by hand, into the region's `submitted.json`. Give each its own source of kind `krewe` or `business`, pointing at the link that was checked. The file and both lists are optional.

```json
{
  "version": 1,
  "kreweCards": [
    { "event": "gcca", "season": "2027", "theme": "Under the sea", "signatureThrow": "Light-up beads", "floats": 24, "join": "Ask at the den in March.", "sources": ["gcca-card-2027"], "checked": "2026-12-01" }
  ],
  "openDuring": [
    { "id": "corner-cafe-2027", "name": "Corner Cafe", "season": "2027", "events": ["gcca"], "where": "Howard Avenue at Lameuse Street", "offers": ["open", "restroom"], "hours": "10 am to 6 pm", "sources": ["corner-cafe"], "checked": "2026-12-01" }
  ]
}
```

| Field | Rule |
|---|---|
| card `event` | A series id. One card per series and season. |
| card `theme`, `signatureThrow`, `join` | Optional, at most 80, 80 and 200 characters. At least one of these or `floats`. |
| card `floats` | Optional whole number, 1 to 999. |
| place `id` | Lowercase letters, digits and hyphens. Unique. Convention: the name plus the season. |
| place `name`, `where` | Required, at most 80 and 120 characters. |
| place `events` | A non-empty list of series ids. |
| place `offers` | Any of `open`, `restroom`, `food`, `drinks`, `king-cake`. |
| place `hours` | Optional, at most 80 characters. |
| `season`, `sources`, `checked` | As for notices. |

A card shows on the parade page from its season on, marked with its season once it is older. A place shows only in its own season, because it goes stale. Hand work: about five minutes per entry, and places are sent again each season.

## Ids that never change

`data/ids.json` is `{ "version": 1, "ids": [ ... ] }`, sorted by kind, then id. Each entry is `{ "kind", "id", "appeared" }`, with `appeared` the day the id first existed (an ISO date). The kinds are `region`, `series`, `group` (a route group), `notice`, `source`, `publisher` and `organiser`. An id is unique within its kind across all regions.

The page's addresses are built from these ids, so an id is never reused for something else. `npm run check` holds three rules:

- Every id the data uses has an entry of its kind.
- Every entry still resolves: the id is present, or (for a series) some series lists it in `was`, or the entry says `"resolves": "<present id of the same kind>"`.
- Only a notice or a source may carry `"gone": "<ISO date>"`, for one that was withdrawn. Nothing else may disappear.

To rename a series, change its `id`, put the old id in its `was`, and add an entry for the new id. Never edit or delete the old entry.

## The season ledger

`data/ledger/<season>.jsonl` holds one JSON object per line, in time order, appended by the scripts that change data for a season: the schedule scripts, the weekly bot and the route writers. A line says what changed and why:

```json
{"at": "2026-12-17T14:02:11Z", "kind": "series", "id": "gcca", "field": "2027 run 0 evidence", "from": "reported", "to": "confirmed", "sources": ["gcca-2027"], "by": "agree-sources"}
```

A moved `checked` date writes no line: reading a source again is not a change. The keys are exactly those, in that order. `kind` is `series`, `group` or `notice`, and the id must be in `data/ids.json`. The checker validates each line. A change a person makes through a pull request has its record in git, so the ledger is for what a script did.

## `data/routes/` and its history

`data/routes/<group>.geojson` is one GeoJSON line per route group. Its properties carry the group, town, season, review state, direction, each leg with its length, the total length, a hash of the definition it came from, and the OpenStreetMap attribution. `scripts/build-boxed-in.mjs` adds `boxedIn` (the boxed-in streets, their total length and their own review state). `scripts/build-lots.mjs` adds `lots` (the nearest parking lots, after the boxed-in streets). `scripts/build-sit-down.mjs` adds `sitDown` (benches and named places). Each also writes its name and the definition's hash under `worked`, whether or not it found anything: a route one of them has not seen since it was traced fails the data check. Rerun the scripts instead of editing.

When a later season's trace replaces a line that differs, the script first copies the old one to `data/routes/history/<group>.<season>.geojson`. A history file is never deleted or overwritten, and CI fails if one that is on `main` goes missing. The group must have an entry in `data/ids.json` and the file's season must match its name.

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

**Routes read off a published map.** The City of Mobile publishes each route (A to I) only as a map, a vector PDF with the season's parades printed above it. `node scripts/routes-from-maps.mjs --write` reads them with no one placing a map by hand (`lib/route-from-map.mjs`, with the line reading in `lib/pdf-text.mjs`). It puts the map on the ground from its own street labels: where the lines through two labels cross on the page is matched to where those streets meet in the open data, and the best fit of scale, turn and shift over all such pairs places every point. It then reads, along the map's route line, which street each stretch runs beside, puts the start and finish at the corners nearest the map's START and FINISH marks (a loop drawn once, whose line stops where its first block turned, finishes back at its start), traces the result, and keeps it only when at least 90% of the map's street labels land on their street and the traced line and the map's line stay within about 200 feet of each other. The parades printed on a kept map get `route.status` `map-seen` and its group; their names are matched like any source's (`data/aliases.json`).

After changing a definition, run `node scripts/trace-routes.mjs`, then `node scripts/build-boxed-in.mjs` and `node scripts/build-sit-down.mjs` (those two need the state street file). `npm run check` reports a traced file as stale when its definition changed and it was not traced again. A traced line must be between 0.1 and 10 miles long.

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
| key | A series `id`. |
| value | A non-empty list of names as a source writes them. |

Most names need no alias: before comparing, the parser takes out case, accents, apostrophes, numbers and filler words ("Krewe of", "Mardi Gras", "Parade"), and a name matches when all its words are in a parade's name, or the other way round, within the same region. Add an alias only when the report lists a known parade as a possible new one. A name that matches nothing is reported, never added.

## Agreement rules

`scripts/agree-sources.mjs` turns the parsed schedules into runs by rule (`lib/agree.mjs`), so a posted schedule needs no hand copying:

- An organizer, city or transit source makes a date `confirmed`; tourism or news makes it `reported`. A list that lays dates out from each parade's usual day (marked `projected` in `lib/parsers/index.mjs`) never writes a date.
- Sources that disagree: the stronger one is kept and the other goes in the run's `note` ("A news list gives Saturday, February 6, 2027."). Two sources of the same weight that disagree are held for a person; the data is left as it is.
- A source the season already cites, read again with a new date or time, means the parade moved: the new reading replaces the old one.
- A time is taken only from a source that gave the date, at the date's weight, and never when it was written without am or pm. Different times from sources of the same weight leave the time out, and the note says so.
- A date off the parade's slot is written only from a Confirmed source or when two sources give it, with a `slotException` saying which. Otherwise it is held.
- Nothing is removed, and no `state` is ever written. A run that already carries a state is left alone, and a schedule that disagrees with it is held for a person. A parade a list leaves out is reported; a name that matches no parade is reported as a possible new parade.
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
| `distinct` | Normalized names of separate parades that should bypass the near-name check. Use lowercase and omit filler words like "Krewe of" and "parade". |
| `names` | Spellings to fix before matching ("Joe CainSociety" from a PDF's spacing). |

## What is public and what is internal

**`/feed/v1/` is the public contract.** It is documented in [feed.md](feed.md), it only ever grows, and other people may build on it.

**`/data/` is the phone's own data.** It is internal: its files and their shape may change with any release, and nothing outside the app should read it. Use the feed instead.

**`/p/`, the region pages, `sitemap.xml` and `og/`** are built from the data on every deploy. Never edit them by hand; change the data and the build rewrites them.

## Generated files

**`data/drive-times.json`.** Road miles and minutes for every pair of parade towns in the same region, under `pairs`, keyed `"Town A|Town B"` in alphabetical order. The checker requires a pair for every two towns of a region, so adding a parade in a new town means running `scripts/build-drive-times.mjs` again; each region is read from its own state file.

**`worker/src/rules.json`.** The small slice of the data the backend bundles: the time zone, each route's length, and each series with its slot and written runs, enough to tell whether a sighting's parade rolls today. Written by `node scripts/build-worker-data.mjs`; `npm run check` reports it stale when the data moved and it was not rebuilt.
