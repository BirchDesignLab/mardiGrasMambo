# The public feed

The site publishes parade data as plain files anyone can read without a key or an account. Each deployment rebuilds the files. The `generated` field gives the build time.

## Try it

```sh
curl https://mardigrasmambo.app/feed/v1/regions.json
```

No key, no account. Every file says when it was built, what license it carries and how to credit it.

## Addresses

Start with `regions.json` on the site's own domain. Use a region's permanent `id` for `<region>` in the paths below. A region can change its page address and keep the same feed addresses.

| Address | What it is |
|---|---|
| `/feed/v1/regions.json` | The list of regions and links to their pages and files. |
| `/feed/v1/<region>/events.json` | The region's series and runs for two seasons, with dates, sources and checks. |
| `/feed/v1/<region>/routes.geojson` | Route drawings and directions. |
| `/feed/v1/<region>/closures.geojson` | Street closures that have been drawn. |
| `/feed/v1/<region>/season.ics` | A calendar subscription covering the same runs with dates. |
| `/feed/v1/schema.json` | A JSON Schema for the JSON and GeoJSON files. |

## What every JSON and GeoJSON file starts with

| Field | Meaning |
|---|---|
| `feed` | The version, `"v1"`. |
| `generated` | When the file was built, in UTC. |
| `attribution` | The credit line to show where you use the data. |
| `license` | The license `name` and the `url` of its terms. |
| `source` | The address of the project's code and data. |
| `docs` | The address of this guide. |

## Regions

Each entry in the `regions` list in `regions.json` describes one region. All links are absolute.

| Field | Meaning |
|---|---|
| `id` | The permanent region id used in feed addresses. |
| `slug` | The region's own part of its page address, under its state's (`coast` in `/mississippi/coast/`). |
| `state` | The region's state as a postal code (`MS`). Added in v1 without a break; `null` only in test data. |
| `name` | The region's display name. |
| `timeZone` | The time zone for local dates and starts, such as `America/Chicago`. |
| `page` | The region's page on the site. |
| `events` | The region's `events.json` address. |
| `routes` | The region's `routes.geojson` address. |
| `closures` | The region's `closures.geojson` address. |
| `calendar` | The region's `season.ics` subscription address. |

## Events

In `events.json`, `region` gives the region's `id` and `name`. The `seasons` list gives the years covered across all series. Each series covers the season selected by the local build date and the next season.

The Carnival year changes on December 1. A build in March still includes the season that ended on Fat Tuesday. A civil calendar year changes on January 1, so a region with both calendars can list three years in December.

Each entry in `events` describes one series.

| Field | Meaning |
|---|---|
| `id` | The permanent series id. Use it to match a series across builds. |
| `was` | Older ids for this series. |
| `kind`, `shape` | The kind of event and whether it follows a route or stays in one place. |
| `name`, `place`, `counties` | The event name, town and counties it touches. |
| `organiser` | The organizer's `id` and `name`, or `null` if unknown. |
| `tags` | Short labels such as `day` or `night`. |
| `page` | The series' own page on the site. |
| `route` | The route for the series' first season in this feed, or `null` if there is no group. A different route for the next season does not appear in this field. |
| `retired` | `null` for an active series. Otherwise `since` gives the first retired season, `note` explains the change, and `sources` and `checked` document it. |
| `occurrences` | The runs of the series, including changes and seasons explicitly marked as not held. |

A route's `group` identifies the shared route. Its `status` says how the route was learned from a published map (`map-seen`), a reported image (`image-reported`) or written directions (`text`). Its `review` matches the drawing's review status below, or is `null` if there is no drawing.

### Runs

Each entry in `occurrences` describes one run.

| Field | Meaning |
|---|---|
| `key` | The series id and day joined by `@`. It stays stable while the day stays the same. A move or a correction to an expected date changes it. A postponed run keeps the original day. A run marked `not-held` has a `null` key. |
| `season` | The four-digit season the run belongs to. |
| `date`, `time` | The day (`YYYY-MM-DD`) and start (`HH:MM`, local time). Either can be `null`. |
| `timeIsUsual` | True when the start shown is the usual time because no source published a time. |
| `evidence` | How the date is known. |
| `state` | Whether the run is on, moved, postponed, canceled or not held. |
| `movedFrom` | The original day for a moved or postponed run, otherwise `null`. |
| `sources` | Each source's `name` and `url`. Empty only for an expected run. |
| `checked` | The day a person or script last read the sources. Only an expected run has `null`. |

### Evidence and state

| `evidence` | How the date is known |
|---|---|
| `confirmed` | An organizer, city or transit agency published it. |
| `reported` | Another source, such as a news or tourism site, gives the date. The site shows it as Expected. |
| `expected` | The date comes from the series' usual slot. There is no published date in the feed for this run. |

| `state` | What happens to the run |
|---|---|
| `scheduled` | It is on for `date`. |
| `moved` | It moved from `movedFrom` to `date`. |
| `cancelled` | It will not roll. The original date stays in `date`. |
| `postponed` | No new day has been published. The original day is in `movedFrom` and `date` is `null`. |
| `not-held` | The series is not rolling this season. There is no date. |

Parades get moved and rained out. Show the evidence, sources and checked date with each published date. Remind readers to check the source on the day.

## Routes and closures

Both GeoJSON files have `type` set to `FeatureCollection`. Each entry in `features` has `type` set to `Feature`, a `geometry` and the `properties` described below. Geometry can be any GeoJSON geometry type, including a collection. Read positions as longitude first, then latitude.

### Routes

`routes.geojson` includes one drawing per available route group used by the region. Several parades can share a group. Route lines are thinned with a tolerance of about 3 feet.

| Property | Meaning |
|---|---|
| `group` | The id that matches a series' route group. |
| `review` | `developer-reviewed` means a person checked the drawing against its sources. `unreviewed` means that check is still pending. |
| `year` | The season of the source map or directions. A drawing from an earlier year does not confirm this season's route. |
| `lengthMiles` | The total route length in miles. |
| `legs` | The route in order. Each leg follows the street in `along` to the endpoint in `to` and gives its own `lengthMiles` in miles. |

### Closures

`closures.geojson` includes only notices with a drawing. A notice can cover streets, corners or both. An empty file can mean that no closures have been drawn yet.

| Property | Meaning |
|---|---|
| `notice` | The closure notice id. |
| `title` | The text of the notice. |
| `season` | The season the notice covers. Check it before relying on an older closure. |
| `evidence` | `confirmed` if at least one source is an organizer, city or transit agency. Otherwise `reported`. This describes the notice, not the accuracy of its drawing. |
| `sources` | Each source's `name` and `url`. |
| `checked` | The day a person or script last read the sources. |

## The season calendar

`season.ics` lists each run with a day and links to its page. If a start is the usual time, the description says "Time not published." A canceled run stays marked as canceled. A postponed run stays on its original day, marked as canceled and titled "Postponed". A season marked `not-held` has no event.

For one run in a season, the calendar's `UID` stays the same when the date moves. For multiple runs, the second in date order gets `-2`, the third gets `-3` and so on. If a move changes that order, a subscriber may see two entries trade places.

The calendar requests a refresh every 12 hours. Your calendar app decides how often to refresh.

### Subscribe

Copy the region's `calendar` address from `regions.json`.

- **iPhone** Open Calendar and tap **Calendars**, **Add Calendar**, then **Add Subscription Calendar**. Paste the address and follow the prompts in [Apple's instructions](https://support.apple.com/en-us/102301). We have not yet verified this feed on a phone, including whether `https` or `webcal` works better.
- **Google Calendar** On a computer, click the plus next to **Other calendars**, choose **From URL**, paste the public `https` address and click **Add calendar**. [Google's instructions](https://support.google.com/calendar/answer/37100) cover adding a public calendar by link. Importing the file makes a one-time copy.

## License and credit

The data is published under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). You may copy, share and adapt it if you credit it and share what you build from it under the same terms.

To credit it, show the `attribution` line from the file you used, and link the site. Route lines and drawn closures include OpenStreetMap contributors' work.

## What we promise

Within `/feed/v1/`, changes are additive only. We may add optional fields to the document types listed here. Existing fields keep their names, types and meanings. Read the fields you know and ignore the rest. A breaking change gets `/feed/v2/`, and `/feed/v1/` keeps answering for at least a season after that.

`schema.json` describes the shape of each file, and tests check the published schema against the original v1 contract.
