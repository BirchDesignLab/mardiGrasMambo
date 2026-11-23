# Plan: Step 1 data layer

The parade data file, the date rules that make a season exist before anyone publishes it, and the checker that refuses bad entries. No screens. Background: `docs/04-recommendation.md` (Step 1), `docs/02-parade-inventory.md` (where every value below comes from), `docs/decisions.md`.

## Shared rules for every task

- Plain JavaScript ES modules (`.mjs`), Node 22+, **no dependencies**. Tests use `node:test` and `node:assert/strict`, live in `tests/*.test.mjs`, and run with `npm test`.
- All date maths in UTC. Dates are ISO strings `YYYY-MM-DD`. Times are 24-hour `HH:MM` strings, local to the parade, or `null` when no source gives one.
- Library code goes in `lib/`. Command-line entry points go in `scripts/` and stay thin (parse arguments, call `lib/`, print, set the exit code).
- This repo is public: no individual named, no email, phone or local path, no em dashes, anywhere.
- TDD: write the failing test first.

## Task 1: Carnival dates and slot rules

Create `lib/carnival.mjs` and `tests/carnival.test.mjs`.

Exports:

- `fatTuesday(year)`: ISO date of Mardi Gras for a Gregorian year: 47 days before Easter Sunday (Western, Gregorian computus).
- `weekdayOf(isoDate)`: one of `"sun" "mon" "tue" "wed" "thu" "fri" "sat"`.
- `addDays(isoDate, n)`: ISO date `n` days later (`n` may be negative).
- `resolveSlot(slot, year)`: the ISO date a slot lands on in the Carnival season that ends on `fatTuesday(year)`. Two slot shapes:
  - `{ "type": "offset", "days": <integer> }`: `fatTuesday(year)` plus `days` (negative is before, 0 is Fat Tuesday itself).
  - `{ "type": "nth-weekday", "month": <1-12>, "n": <1-5>, "weekday": "<sun..sat>" }`: the nth such weekday of that month in `year`.
  - Any other shape, or out-of-range values, throws an `Error` whose message names the problem.

Tests must cover at least:

- `fatTuesday`: 2025 is `2025-03-04`, 2026 is `2026-02-17`, 2027 is `2027-02-09`, 2028 is `2028-02-29`, 2030 is `2030-03-05`.
- `weekdayOf("2027-02-09")` is `"tue"`; `weekdayOf("2026-01-03")` is `"sat"`.
- `addDays` across a month end, a year end and a leap day.
- `resolveSlot({type:"offset",days:-3}, 2027)` is `2027-02-06`; `days:5` in 2026 is `2026-02-22`; `days:-10` in 2025 is `2025-02-22`.
- `resolveSlot({type:"nth-weekday",month:1,n:1,weekday:"sat"}, 2026)` is `2026-01-03`, and in 2027 is `2027-01-02`; `n:2` in 2027 is `2027-01-09`.
- An nth weekday that does not exist (a 5th Saturday in a month with four) throws. Unknown `type`, non-integer `days`, bad `weekday` throw.

## Task 2: The parade data file and its checker

Create `data/parades.json`, `lib/check-data.mjs`, `scripts/check-data.mjs`, `tests/check-data.test.mjs`. Uses Task 1's `lib/carnival.mjs`.

### File shape

```json
{
  "version": 1,
  "regions": { "ms-coast": { "name": "Mississippi Gulf Coast", "counties": ["Hancock", "Harrison", "Jackson"] } },
  "sources": { "<source id>": { "name": "...", "kind": "organiser|city|transit|tourism|news", "url": "https://..." } },
  "parades": [
    {
      "id": "os-night",
      "name": "Ocean Springs Carnival Association night parade",
      "region": "ms-coast",
      "city": "Ocean Springs",
      "counties": ["Jackson"],
      "organiser": "Ocean Springs Carnival Association",
      "tags": ["night"],
      "slot": { "type": "offset", "days": -4 },
      "usualTime": "18:00",
      "follows": null,
      "route": { "status": "map-seen", "group": "os-downtown", "note": "" },
      "years": {
        "2026": { "date": "2026-02-13", "time": "18:00", "status": "confirmed", "sources": ["wlox-2026", "cta-maps-2026", "oscarnival"], "checked": "2026-11-23" },
        "2027": { "date": "2027-02-05", "time": "18:00", "status": "confirmed", "sources": ["oscarnival"], "checked": "2026-11-23", "note": "From Front Beach." }
      }
    }
  ]
}
```

Field notes:

- `organiser` is a krewe, club, association or city body, or `null`. Never a person.
- `tags`: any of `day`, `night`, `kids`, `pets`, `walking`, `golf-carts`, `jeeps`. Exactly one of `day` or `night` is required.
- `follows`: the `id` of the parade this one rolls directly behind, or `null`.
- `route.status`: `map-seen` (a drawn map has been looked at), `image-reported` (a source is said to show a map image; nobody has viewed it), `text` (words only), `none`.
- `route.group`: parades that share one line on the map share a group id. `null` when the route has no source.
- A year entry's `status`: `confirmed` or `reported`. An entry is written only when a source gives that year's date. A year with no entry is "expected" and is computed from `slot` (Task 3); expected dates are never stored.
- `note` is optional everywhere it appears.

### Sources (enter exactly these)

| id | kind | name | url |
|---|---|---|---|
| wlox-2026 | news | WLOX 2026 parade schedule list | https://www.wlox.com/2025/12/26/list-official-2026-mardi-gras-parade-schedule/ |
| wxxv-2026 | news | WXXV 2026 schedule | https://www.wxxv25.com/mardi-gras-2026-schedule/ |
| cm-2026 | tourism | Coastal Mississippi 2026 guide | https://www.coastalmississippi.com/blog/coastal-mississippis-official-2026-mardi-gras-guide/ |
| cta-maps-2026 | transit | Coast Transit Authority 2026 parade maps | https://coasttransit.com/wp-content/uploads/2026/01/MardiMaps_2026_draft-4.pdf |
| biloxi-2026 | city | City of Biloxi 2026 route maps | https://biloxi.ms.us/wp-content/uploads/2026/02/Mardi-Gras-route-maps-Feb-2026-updated.pdf |
| oscarnival | organiser | Ocean Springs Carnival Association | https://www.oscarnival.com/os-night-parade |
| msgcca | organiser | Gulf Coast Carnival Association | https://www.msgcca.org/ |
| diamondhead-city | city | City of Diamondhead event page | https://diamondhead.ms.gov/node/12331 |
| neptune-site | organiser | Krewe of Neptune route page | https://www.kreweofneptune.org/mardi-gras-prade-route-biloxi-mississippi/ |
| chandygras | tourism | Coastal Mississippi event page | https://www.coastalmississippi.com/events/chandygras/ |
| wxxv-jcca-2026 | news | WXXV article on the Pascagoula parade | https://wxxv25.com/jackson-county-carnival-association-parade-set-to-roll-saturday |
| gcw-seahorse-2026 | news | Gulf Coast Weekend article | https://www.gulfcoastweekend.com/2026/02/16/mystic-krewe-seahorse-hold-11th-annual-lundi-gras-parade-bay-st-louis/ |
| gcw-real-people-2026 | news | Gulf Coast Weekend article | https://www.gulfcoastweekend.com/2026/02/17/bay-st-louis-celebrates-mardi-gras-with-krewe-real-people-parade/ |
| gcw-pawseidon-2026 | news | Gulf Coast Weekend article | https://www.gulfcoastweekend.com/2026/02/23/krewe-pawseidon-parade-returns-bay-st-louis-third-year/ |
| gazebo-kids-2025 | news | Gazebo Gazette article | https://thegazebogazette.com/2025/02/44th-annual-krewe-of-kids-parade-strolls-through/ |

### The 26 parades (enter exactly these; every `checked` is `2026-11-23`; every `region` is `ms-coast`)

Slot notation: `-3` means `{ "type": "offset", "days": -3 }`; `Jan Sat #1` means `{ "type": "nth-weekday", "month": 1, "n": 1, "weekday": "sat" }`.

| id | name | city | counties | organiser | tags | slot | usualTime | route status / group |
|---|---|---|---|---|---|---|---|---|
| moss-point-kings | The King's Parade | Moss Point | Jackson | null | day | Jan Sat #1 | 14:00 | text / moss-point-main |
| jeep-a-gras | Jeep-A-Gras parade | Long Beach | Harrison | null | night, jeeps | Jan Sat #2 | 18:00 | none / null |
| os-elks | Ocean Springs Elks parade | Ocean Springs | Jackson | Ocean Springs Elks Lodge | day | -17 | 13:00 | map-seen / os-downtown |
| krewe-unique | Krewe Unique parade | Ocean Springs | Jackson | Krewe Unique | day | -17 | 13:00 | map-seen / os-downtown |
| barkloxi | Krewe of Barkloxi pet parade | Biloxi | Harrison | null | day, pets, walking | -16 | 11:00 | image-reported / barkloxi |
| lizana | Lizana Carnival Association parade | Lizana | Harrison | Lizana Carnival Association | day | -16 | 13:00 | none / null |
| biloxi-childrens | Biloxi Children's Mardi Gras Walking Parade | Biloxi | Harrison | City of Biloxi | day, kids, walking | -10 | 10:00 | map-seen / biloxi-childrens |
| long-beach | Carnival Association of Long Beach parade | Long Beach | Harrison | Carnival Association of Long Beach | night | -10 | 18:00 | image-reported / long-beach |
| little-rascals | Krewe of Little Rascals children's parade | Pascagoula | Jackson | City of Pascagoula | day, kids | -10 | 10:30 | image-reported / little-rascals |
| gautier | Gautier Men's Club parade | Gautier | Jackson | Gautier Men's Club | night | -10 | 19:00 | image-reported / gautier |
| pine-island | Mystic Krewe of Pine Island parade | Vancleave | Jackson | Mystic Krewe of Pine Island | day | -10 | 13:30 | text / pine-island |
| nereids | Krewe of Nereids parade | Waveland | Hancock | Krewe of Nereids | day | -9 | 12:00 | image-reported / nereids |
| krewe-of-kids | Krewe of Kids walking parade | Bay St. Louis | Hancock | Krewe of Kids | day, kids, walking | -10 | null | text / krewe-of-kids |
| os-night | Ocean Springs Carnival Association night parade | Ocean Springs | Jackson | Ocean Springs Carnival Association | night | -4 | 18:00 | map-seen / os-downtown |
| second-liners | Second Liners parade | Biloxi | Harrison | Second Liners Mardi Gras Club | day | -3 | 12:00 | map-seen / second-liners |
| neptune | Krewe of Neptune parade | Biloxi | Harrison | Krewe of Neptune | night | -3 | 17:30 | map-seen / biloxi-main |
| gemini | Krewe of Gemini parade | Gulfport | Harrison | Krewe of Gemini | day | -3 | 14:00 | map-seen / gemini |
| jcca | Jackson County Carnival Association parade | Pascagoula | Jackson | Jackson County Carnival Association | day | -3 | 12:00 | image-reported / jcca |
| diamondhead | Krewe of Diamondhead parade | Diamondhead | Hancock | Krewe of Diamondhead | day | -3 | 12:00 | text / diamondhead |
| second-street | Second Street Social Club parade | Gulfport | Harrison | Second Street Social Club | day | -2 | 13:00 | map-seen / second-street |
| st-pauls | St. Paul's Carnival Association parade | Pass Christian | Harrison | St. Paul's Carnival Association | day | -2 | 12:00 | image-reported / st-pauls |
| north-bay | North Bay Area Mardi Gras Association parade | D'Iberville and St. Martin | Harrison, Jackson | North Bay Area Mardi Gras Association | day | -2 | 13:30 | map-seen / north-bay |
| seahorse | Mystic Krewe of the Seahorse golf cart parade | Bay St. Louis | Hancock | Mystic Krewe of the Seahorse | night, golf-carts | -1 | 17:30 | image-reported / seahorse |
| gcca | Gulf Coast Carnival Association parade | Biloxi | Harrison | Gulf Coast Carnival Association | day | 0 | 13:00 | map-seen / biloxi-main |
| real-people | Krewe of Real People parade | Bay St. Louis | Hancock | Krewe of Real People | day | 0 | 13:00 | image-reported / real-people |
| pawseidon | Krewe of PAWseidon dog parade | Bay St. Louis | Hancock | Krewe of PAWseidon | day, pets, walking | 5 | 14:00 | text / pawseidon |

`follows`: `krewe-unique` follows `os-elks`. All others `null`.

Year entries. Each 2026 entry's `date` is the slot resolved for 2026 and its `time` is `usualTime`, with these statuses and sources:

| id | 2026 status | 2026 sources |
|---|---|---|
| moss-point-kings | reported | wlox-2026, wxxv-2026, cm-2026 |
| jeep-a-gras | reported | wlox-2026, wxxv-2026 |
| os-elks | confirmed | wlox-2026, cta-maps-2026 |
| krewe-unique | confirmed | wlox-2026, cta-maps-2026 (note: "One list gives 1:30 pm.") |
| barkloxi | reported | wlox-2026, wxxv-2026 (note: "Listed as 11 am to 3 pm.") |
| lizana | reported | wlox-2026 |
| biloxi-childrens | confirmed | wlox-2026, cta-maps-2026, biloxi-2026 |
| long-beach | reported | wlox-2026, wxxv-2026 |
| little-rascals | reported | wlox-2026, wxxv-2026 |
| gautier | reported | wlox-2026 |
| pine-island | reported | wlox-2026, wxxv-2026, cm-2026 |
| nereids | reported | wlox-2026, wxxv-2026, cm-2026 |
| krewe-of-kids | **no 2026 entry** (not verified). Instead a 2025 entry: date `2025-02-22`, time `null`, reported, gazebo-kids-2025 |
| os-night | confirmed | wlox-2026, cta-maps-2026, oscarnival |
| second-liners | confirmed | wlox-2026, biloxi-2026 (note: "The city map also prints 1:00 pm.") |
| neptune | confirmed | wlox-2026, cta-maps-2026, biloxi-2026 |
| gemini | confirmed | wlox-2026, cta-maps-2026 |
| jcca | reported | wlox-2026, wxxv-jcca-2026 |
| diamondhead | confirmed | wlox-2026, diamondhead-city |
| second-street | confirmed | wlox-2026, cta-maps-2026 |
| st-pauls | reported | wlox-2026 |
| north-bay | confirmed | wlox-2026, cm-2026, cta-maps-2026 |
| seahorse | reported | wlox-2026, gcw-seahorse-2026 |
| gcca | confirmed | wlox-2026, cta-maps-2026, biloxi-2026 |
| real-people | reported | wlox-2026, gcw-real-people-2026 |
| pawseidon | reported | wlox-2026, gcw-pawseidon-2026 |

2027 entries, only these six:

| id | date | time | status | sources | note |
|---|---|---|---|---|---|
| os-night | 2027-02-05 | 18:00 | confirmed | oscarnival | From Front Beach. |
| diamondhead | 2027-02-06 | 12:00 | confirmed | diamondhead-city | |
| gcca | 2027-02-09 | 13:00 | confirmed | msgcca | Downtown Biloxi. |
| neptune | 2027-02-06 | null | reported | neptune-site | The krewe's site marks this date; the parade and its time are not stated. |
| gemini | 2027-02-06 | 14:00 | reported | chandygras | An event page says the parade rolls at 2 pm that day. |
| pawseidon | 2027-02-14 | null | reported | gcw-pawseidon-2026 | A news recap gives this date. |

### The checker

`lib/check-data.mjs` exports `checkData(data)`, returning an array of problem objects `{ where, problem }` (empty when the data is clean). It never throws on bad data; it reports. Rules:

1. `version` is 1. `regions`, `sources`, `parades` exist with the right types.
2. Every source has `name`, a `kind` from the list, and an `https://` url.
3. Parade `id`s are unique, lowercase, letters digits and hyphens only.
4. `region` exists in `regions`; every entry of `counties` is one of that region's counties; `counties` is not empty.
5. `tags` are from the allowed list, with exactly one of `day` or `night`.
6. `slot` resolves without throwing for the year 2027.
7. `usualTime` and each year `time` are `HH:MM` (00:00 to 23:59) or `null`.
8. `follows` is `null` or the id of another parade (not itself).
9. `route.status` is from the list; `route.group` is `null` exactly when `status` is `none`.
10. Each key of `years` is a four-digit year. Each entry has a valid ISO `date`, a `status` of `confirmed` or `reported`, at least one source id that exists in `sources`, and a valid ISO `checked` date.
11. A `confirmed` entry has at least one source of kind `organiser`, `city` or `transit`.
12. **Slot agreement:** each year entry's `date` equals `resolveSlot(slot, year)`. A mismatch is a problem unless the entry has `"slotException": "<reason>"`.
13. **No stray text:** no string anywhere in the file contains an em dash, an `@` sign, or a run of ten or more digits.

`scripts/check-data.mjs`: reads `data/parades.json` (or a path given as the first argument), prints each problem as `where: problem`, prints a one-line summary with the parade count, exits 1 if there are problems, else 0.

Tests: the real `data/parades.json` passes with zero problems and has exactly 26 parades; and for each numbered rule, a small synthetic fixture built in the test (not a file) that breaks only that rule produces a problem.

## Task 3: The season view

Create `lib/season.mjs`, `scripts/season.mjs`, `tests/season.test.mjs`. Uses Tasks 1 and 2.

`season(data, year)` returns one row per parade for the Carnival season ending on `fatTuesday(year)`, sorted by date, then time (`null` times last within a day), then id. Each row:

```
{ id, name, city, date, time, status, sources, checked, note, fatTuesdayOffset }
```

- If the parade has an entry for `year`: `date`, `time`, `status`, `sources`, `checked`, `note` come from it (`time` falls back to `usualTime` only when the entry's time is `null` **and** status is `confirmed`; otherwise a `null` time stays `null`).
- If it has none: `status` is `"expected"`, `date` is `resolveSlot(slot, year)`, `time` is `usualTime`, `sources` is `[]`, `checked` is `null`, and `note` is `"Expected from this parade's usual slot. Not yet published."`.
- `fatTuesdayOffset`: whole days from Fat Tuesday to `date` (negative before).

Also export `summary(rows)`: `{ total, confirmed, reported, expected, first, last }` where `first` and `last` are ISO dates.

`scripts/season.mjs [year]` (default: the year of the next Fat Tuesday on or after today, UTC) prints a plain-text table (date, weekday, time, status, city, name) and the summary line. No colour codes.

Tests must cover at least, against the real data file:

- 2027: 26 rows; 3 confirmed, 3 reported, 20 expected; first is `2027-01-02` (`moss-point-kings`), last is `2027-02-14` (`pawseidon`).
- 2027: `os-elks` and `krewe-unique` are both on `2027-01-23`; `gcca` and `real-people` are on `2027-02-09`.
- 2026: every row with a 2026 entry keeps that entry's date; `krewe-of-kids` is `expected` on `2026-02-07`.
- 2028: all 26 rows are `expected` and every date's weekday matches the same parade's 2026 weekday.
- Sorting: within one date, timed rows come before `null`-time rows.
- The neptune 2027 row has `time: null` (reported entries do not borrow `usualTime`).
