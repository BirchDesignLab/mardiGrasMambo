# Existing parade apps: features, data, cost, complaints

Checked 11-23-26. Detail and failed pages are in `research/apps-*.md`. Review themes below were counted from Apple's public review feed, pulled by `scripts/research/fetch-app-reviews.ps1`. The raw review text is not kept in this repo; run the script to fetch it again.

Source keys:
- **WDSU** = https://apps.apple.com/us/app/id420840487
- **WWL** = https://apps.apple.com/us/app/6560116918
- **PP** = https://apps.apple.com/us/app/parade-pal-parade-tracker/id6477649023
- **WALA** = https://apps.apple.com/us/app/-/id1069096457 and https://www.fox10tv.com/apps/
- **RW** = https://routewise.nola.gov
- **MGNO** = https://www.mardigrasneworleans.com/parades/
- **MOB** = https://www.cityofmobile.gov/mardi-gras-general-information/
- **PNS** = https://www.visitpensacola.com/events/holidays/catch-a-good-time-this-mardi-gras/pensacola-mardi-gras-parade-routes-information/
- **WWNO** = https://www.wwno.org/post/cant-find-mardi-gras-parade-app-can-help (2015 article)
- **R-WDSU / R-WALA** = the fetched review files (50 WDSU reviews 2018 to 2026, 22 WALA reviews 2017 to 2026)

## Corrections to the brief

- The Parade Pal link in the brief (id1604642199) is dead (404). Parade Pal's listing is id6477649023, developer Parade Pal LLC.
- The WWL tracker's store developer is "NOLA Parades LLC". So "NOLA Parades" is the maker of the WWL app, not another name for Parade Pal. (Session's reading from the two store pages.)
- WDSU and the cell towers: found. A 2015 public radio article says crowds "overwhelmed cell towers" (WWNO) and that the tracker moved to sending small data packets from staff vehicles.
- "GPS unit on the lead float": WDSU uses staff vehicles at the front, per WWNO. WALA says it uses its own trackers but no opened page says how. WWL and Parade Pal: not stated on any page we could open.

## The apps at a glance

| App | Where | Cost | Store rating (iOS) | Data | Source |
|---|---|---|---|---|---|
| WDSU Parade Tracker | New Orleans area | Free; full-screen pop-up ad on almost every tap (reviews) | 3.6 of 5, 140 ratings | Station vehicles at parade front send position; routes and schedule entered by station | WDSU, WWNO, R-WDSU |
| WWL Parade Tracker | New Orleans area | Free; no ad complaints seen | 4.1 of 5, 70 ratings | Not verified (station pages returned 403) | WWL |
| Parade Pal | Orleans Parish | Free, no ads, no sign-up | 4.5 of 5, 67 ratings | Not stated | PP |
| FOX10 WALA tracker | Mobile | Free | 4.8 of 5, 2.1K ratings; last updated 08-26-23 | "Own GPS trackers"; front of parade only | WALA |
| Routewise (city web map) | New Orleans | Free, web | none | Police GPS on some events; city layers | RW |
| mardigrasneworleans.com | New Orleans area | Free, ads | none | "traditional day to roll", no source cited | MGNO |
| City of Mobile pages | Mobile | Free | none | City-published story map, PDFs, images | MOB |
| Visit Pensacola page | Pensacola | Free | none | Tourism office page with route images | PNS |
| Mississippi Coast | | | | **Nothing found.** Only static lists and PDFs (WLOX list, Coastal Mississippi list, Biloxi PDF, Coast Transit PDF). 7 searches. | `research/apps-mobile-gulfcoast.md` |

## Feature table: take, change or leave

"Reading" = a real measured position. "Estimate" = computed. Hand work is per year unless marked once.

| # | Feature | Who has it | Source | Ruling (session's) | Why |
|---|---|---|---|---|---|
| 1 | Live position of parade front | WDSU, WWL, PP, WALA, RW | WDSU, PP, WALA, RW | **Change** | Needs hardware, a backend and signal. Replace with a labeled estimate now; a real reading later if a krewe carries a phone. |
| 2 | Position of parade end (tail) | PP, WDSU (store text) | PP, WDSU | **Take, as estimate** | Most-asked-for thing in WDSU reviews after ads and accuracy: people want to know when they can cross or drive home (R-WDSU 2018, 2019 x2, 2026). We can estimate it from parade length. |
| 3 | "Reaches you at" time for your spot | WDSU | WDSU | **Take** | Already the core of the brief. |
| 4 | Season schedule by day | all | all | **Take** | Table stakes. |
| 5 | Route map per parade | all | all | **Take** | Table stakes. Must be pannable without snapping back: two 2026 WDSU reviews complain the map jumps to the parade front (R-WDSU). |
| 6 | Filter by area | none of WDSU/WWL; asked for | R-WDSU (3 reviews), WWL | **Take** | Requested in reviews for years. City filter is in the brief already. |
| 7 | Status: lining up, rolling, finished | PP | PP | **Change** | Real status needs someone on site. Show computed status from the clock, labeled "by the schedule". |
| 8 | Your location on the map | WDSU, PP, RW | PP, RW | **Take** | On the phone only, as the brief says. |
| 9 | Favorites / personal schedule | WDSU, WWL, PP | WWL, PP | **Take** | Stored on the phone. No account. No hand work. |
| 10 | Add to calendar | WWL, MGNO (calendar feed) | WWL, MGNO | **Take** | Per parade, plus one season feed file. No hand work. |
| 11 | Share a parade or route | WWL, PP | WWL, PP | **Take** | Link to the parade. No hand work. |
| 12 | Share your own spot by link | RW | RW | **Take** | A link that puts a pin on a friend's map. No server sees it if the spot rides in the part of the link after `#`. |
| 13 | Friend tracking (continuous) | WWL (per a review), WDSU ("location sharing") | WWL, WDSU | **Leave** | Needs accounts and a backend; a privacy burden. The one-shot shared pin covers the need. |
| 14 | Push notifications (start, delay, change) | PP, WDSU (unverified) | PP | **Leave for now** | Needs a server and someone to send them. A calendar alert set to your "reaches you" time does most of it with no server. |
| 15 | Restroom pins | WDSU, PP, RW, MOB | WDSU, PP, RW, MOB | **Later** | No Mississippi city was found publishing portable-toilet locations. Hand work unknown until a city is asked. |
| 16 | First aid and lost-child station pins | PP, RW | PP, RW | **Take, only where posted** | Developer's ruling 11-23-26: show them if an official source publishes the locations; never guess. No Mississippi source found yet. |
| 17 | Food pins | WDSU, RW | WDSU, RW | **Later** | See idea list: businesses on the route. |
| 18 | Parking and closure layers | RW, WALA, MOB | RW, WALA, MOB | **Take, and go further** | Developer 11-23-26: parking here "is a nightmare". Closure times where a city publishes them (Biloxi does), plus the parking ideas in `03-ideas.md` section P. |
| 19 | Accessible viewing / special-needs parking | MOB, PNS | MOB, PNS | **Later, ask cities** | Worth having; no Mississippi source found yet. |
| 20 | Kids zone | PNS | PNS | **Later, ask cities** | Same. |
| 21 | Weather | WALA, WDSU (unverified) | WALA | **Later** | Free from the National Weather Service; needs signal, so it is a nice-to-have on top of the offline core. |
| 22 | Krewe history, photos, theme | PP | PP | **Later** | High hand work unless krewes fill it in themselves. |
| 23 | Float count, parade type | PP; asked for in WALA review | PP, R-WALA | **Take, light** | Tags only: day or night, walking, kids, pets, golf carts. Float count where a source gives it. |
| 24 | Search | PP | PP | **Leave** | 26 parades. A filter is enough. |
| 25 | Popularity leaderboard | WWL | WWL | **Leave** | Needs a backend; adds nothing on the route. |
| 26 | News, video, live TV | WALA | WALA | **Leave** | Not ours to make. Link to the station's coverage instead. |
| 27 | Ads | WDSU, MGNO | R-WDSU, MGNO | **Leave** | The single biggest complaint (see below). |
| 28 | "Follows" notes (parade B rolls behind A) | MGNO | MGNO | **Take** | Ocean Springs Elks and Krewe Unique roll together on one route. Costs one field. |
| 29 | Schedule-change check / "updated" refresh | WWL | WWL | **Take** | The page shows when its data was last checked and fetches a newer file when there is signal. |
| 30 | Works with no signal | none claim it | | **Ours** | None of the apps says it works offline. WDSU reviews include "no internet connection" and blank schedules (R-WDSU). |

## What users complain about

Only the App Store feed gave real volume. Google Play pages would not load, no Reddit thread was found, and the feed returned nothing for WWL or Parade Pal (their store pages show 4 reviews each, mostly positive). So the complaint picture is mostly WDSU and WALA. Counts are from the fetched reviews.

**WDSU, 50 most recent written reviews, average 1.96 stars (R-WDSU)**

| Theme | Count | Example, paraphrased |
|---|---|---|
| Schedule blank, "no parades", will not load | about 11 (8 of them in the first week of Feb 2018) | Schedule says no parades today on a day with five. |
| Pop-up ads | about 10 (2020 to 2025) | An ad after every tap; "would pay to remove it"; several say they left for the other tracker. |
| Position wrong or frozen | about 8 | Marker sat in one place for two hours while the parade moved; tracker car in front of me shows miles back. |
| Missing parades | 5 | Only big float parades; walking parades and outlying towns left out. |
| No tracking of the end | 4 | "Just as important to know where the end is." Wants to know when it is safe to drive home. |
| No filter by area, list not in time order | 3 | Would be five stars with a location filter. |
| Map snaps back to parade front | 2 (both Feb 2026) | Cannot pan to find the cross street near me. |
| Wrong route or time | 2 | Route differs from the other app, and the error is here. |

Asked for: a timestamp showing how old the position is; the lineup route for drivers; what the krewe throws.
Praised: timing when to leave the house; used all year; "works even when it's super crowded" (2020).

**WALA, 22 written reviews, average 3.0 stars (R-WALA)**

| Theme | Count | Example, paraphrased |
|---|---|---|
| Location locked to Mobile, cannot change | 4 | Shows Alabama parades to a user in Louisiana; no setting. |
| Tracker shows nothing or does not move | 4 | Icon on the route on Fat Tuesday, nothing moved. |
| Will not open, crashes, never loaded | 3 | Closes whenever the schedule is opened. |
| Parades dropped from the schedule early | 1 | |

Asked for: parade type and theme; alerts when a parade is behind schedule; routes for other towns.
Praised: lives downtown, waits until it is on the block, then walks down; knows when they can cross or leave the neighborhood.

**Others.** WWL: asks for end-of-parade tracking and a region filter; one report that it failed for a major parade (WWL). Parade Pal: praised for no ads and a clean screen; one user confused the route map with the live map (PP).

## What this means for Parade Day (session's reading)

1. The loudest complaints are not missing features. They are ads, an empty schedule in the first week, a live marker that is silently wrong, and small parades left out. A page with no ads, the whole season stored on the phone, every parade listed, and an estimate that says it is an estimate answers four of the top five without any live data.
2. A stale "live" marker with no timestamp is worse than an honest estimate. Whatever we show must say what it is and how old it is.
3. People use these apps for two moments: when to leave the house, and when they can get out. The second is poorly served everywhere. That is where the new ideas should push.

## Not verified

- Google Play ratings and reviews for every app. Reddit threads. WWL's and Parade Pal's hardware and data source. Whether WDSU has weather and push. Ads or sponsors in WWL and WALA.
- The FOX10 tracker's store rating (4.8 of 2.1K) does not match its written reviews (average 3.0 of 22); ratings without text outnumber written ones.
