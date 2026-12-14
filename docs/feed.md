# The public feed

The site publishes its parade data as plain files anyone may read, with no key and no sign-up. This page says what is in them, how to credit them and what we promise about them.

The files are rebuilt on every deploy, which is after every merge to the main branch. A file's `generated` field says when it was built.

## Addresses

Every address is under the site's own origin. `<region>` is a permanent region id, which you can read from `regions.json`; it does not change when a region page's short address does.

| Address | What it is |
|---|---|
| `/feed/v1/regions.json` | The regions, with the address of each region's page and files. Start here. |
| `/feed/v1/<region>/events.json` | The parades of one region: this season and the next, with state, sources and when each was checked. |
| `/feed/v1/<region>/routes.geojson` | The route lines, as GeoJSON. |
| `/feed/v1/<region>/closures.geojson` | Street closures that have been drawn, as GeoJSON. |
| `/feed/v1/<region>/season.ics` | A calendar of the region's parades for this season and the next, which a phone or program can subscribe to. |
| `/feed/v1/schema.json` | A JSON Schema that describes every JSON and GeoJSON file above. |

## What every JSON file starts with

| Field | Meaning |
|---|---|
| `feed` | The version, `"v1"`. |
| `generated` | When the file was built, in UTC. |
| `attribution` | The credit line to show where you use the data. |
| `licence` | The licence name and its address. |
| `source` | The address of the project's code and data. |
| `docs` | The address of this page. |

## Events

`events.json` has the `region`, the two `seasons` it covers (the one now under way and the next), and `events`, one per parade series.

| Field | Meaning |
|---|---|
| `id` | A permanent id. It never changes, so you can key on it. |
| `was` | Older ids this series used to have. |
| `kind`, `shape` | What sort of event it is, and whether it is a route or a fixed place. |
| `name`, `place`, `counties` | What it is called, the town and the counties it touches. |
| `organiser` | The krewe or group that puts it on, or `null`. |
| `tags` | Short labels such as `day` or `night`. |
| `page` | The address of the parade's own page on the site. |
| `route` | The route group, how it was learned (`map-seen`, `image-reported` or `text`), and whether a person has reviewed it. `null` when there is no route. |
| `retired` | Set when the series no longer rolls: since which season, a note, and the sources. |
| `occurrences` | One entry per run, below. |

Each entry in `occurrences`:

| Field | Meaning |
|---|---|
| `key` | A permanent key for the run, or `null` for a season that is not held. |
| `season` | The Carnival season it belongs to. |
| `date`, `time` | The day (`YYYY-MM-DD`) and the start (`HH:MM`, local time). Either can be `null`. |
| `timeIsUsual` | True when no source gives the time and `time` is the parade's usual one. |
| `evidence` | How sure we are of the date: see below. |
| `state` | What is happening to the run: see below. |
| `movedFrom` | The original day, for a moved or postponed run. |
| `sources` | Where the date was read: a name and an address for each. Empty only for an expected run. |
| `checked` | The day a person last read the sources. `null` only for an expected run. |

### Confirmed, Expected and the rest

`evidence` is how the date is known:

- `confirmed`: read on the organizer's or the city's page.
- `reported`: a news or tourism source gives the date, and it is not yet on the organizer's or the city's page. The site shows this as Expected.
- `expected`: worked out from the parade's usual slot. Nothing has been published. It has no sources and no checked date.

`state` is what the run is doing:

- `scheduled`: it is on for `date`.
- `moved`: it is on, on `date`, which differs from `movedFrom`.
- `cancelled`: it will not roll. `date` stays as the day it was set for.
- `postponed`: it is off its day and no new day has been published. `date` is `null` and `movedFrom` is the day it was set for.
- `not-held`: the series is not rolling this season. There is no date.

## Dates move

Parades get moved and rained out. Every date is a reading of a published source on the day in `checked`, not a promise. Check the source on the day, and say so where you show the data.

## The season calendar

`season.ics` holds one event per run with a day. Each event links the parade's page. An event keeps the same `UID` as the run's date moves, so a subscriber's calendar updates in place. A cancelled run stays, marked cancelled. A postponed run stays on the day it was set for, marked cancelled and titled "Postponed", because calendar programs have no postponed state. A season that is not held has no event.

The calendar asks programs to refresh every 12 hours. Your calendar program decides how often it really does.

To subscribe on an iPhone: Settings, Calendar, Accounts, Add Account, Other, Add Subscribed Calendar, and paste the address (it may start with `https` or `webcal`). Or open the address in Safari and tap Subscribe.

To subscribe in Google Calendar: on a computer, open Google Calendar, next to Other calendars choose the plus, From URL, and paste the `https` address. Google decides when it refreshes, which can be many hours. Google's Import makes a one-time copy that never updates, so use From URL.

## Licence and credit

The data is published under the Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/. You may copy, share and adapt it if you credit it and share what you build from it under the same terms.

To credit it, show the `attribution` line from the file you used, and link the site. Route lines and drawn closures include OpenStreetMap contributors' work.

## What we promise

The version in the path is a promise. Within `/feed/v1/` changes are additive only: new files and new fields may appear, and nothing is renamed, removed or given a new meaning. Read the fields you know and ignore the rest. A breaking change gets `/feed/v2/`, and `/feed/v1/` keeps answering for at least a season after that.

`schema.json` describes the shape of each file, and tests keep the published copy from changing in a way that breaks this promise.
