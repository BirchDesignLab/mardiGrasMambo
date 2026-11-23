# Parking facts: what the first reading pass found

Read 11-23-26 by five reader agents, one per area, for Task 7 of `docs/plans/step-1-screens.md`.

**Status: the pages behind every entered notice were read a second time, by separate readers that were not told what the first pass found; the two readings agree.** Entered in `data/parades.json` by `scripts/data-fixes/2026-11-23-parking-notices.mjs`: Biloxi, the transit notice, Ocean Springs (night parade), Gautier and Pass Christian. Not entered: Waveland (an aggregator's summary only) and anything seen only in a search listing. Summaries are in our own words; open the source for the wording.

No page for the 2027 season was found anywhere, except one date listing (Diamondhead, below). No spectator shuttle or park-and-ride was found for any parade.

## Biloxi

City newsletter file, 2026 season: https://biloxi.ms.us/wp-content/uploads/2026/02/Mardi-Gras-route-maps-Feb-2026-updated.pdf (city; the reader pulled the text out of the file).

| Parade | Kind | What the page gives |
|---|---|---|
| Second Liners (Sat 02-14-26) | closure | Howard Ave at Bellman St closes 9:00 am for staging. The rest of the route closes 11:30 am until the parade ends. |
| Neptune (Sat 02-14-26, 5:30 pm) | closure | Cones on eastbound Beach Blvd, Porter Ave to Caillavet St, from 9:00 am. Route closes 4:30 pm until the event ends. Eastbound Beach Blvd down to one lane from 6:30 pm for the floats' return. Southbound I-110 diverted to Division St from 6:30 pm, reopening about 8:30 pm. |
| Gulf Coast Carnival Association (Tue 02-17-26, 1:00 pm) | closure | Route closes at noon. Southbound I-110 diverted to Division St from 2:00 pm (no reopening time). Eastbound Beach Blvd down to one lane at 2:30 pm between Porter Ave and Lee St. |
| All Biloxi parades | tow | No street parking on parade routes. Park only in marked areas, not on the median or sidewalks. Vehicles not moved can be towed. US 90 service drives close at 10:00 pm unless posted otherwise. |

Other city pages:

- https://biloxi.ms.us/mardi-gras-safety-traffic-what-you-need-to-know/ (city, posted 02-13-26; read by two readers). Many downtown streets closed and rerouted; no street list or times. Do not park near the railroad tracks (cars there have been towed) or in the city cemetery. No shuttle.
- https://biloxi.ms.us/parade-time-biloxi-prepares-for-mardi-gras/ (city, 2026). No-parking areas marked, above all along the railroad tracks. No times.
- https://biloxi.ms.us/your-guide-to-the-parades-and-traffic/ is a **2022** article (two readings). `build-constraints.md` section 3 now says so. Its 2022 times (Neptune route closed 5:00 pm; the Tuesday route 12:30 pm) differ from 2026, so closure times move from year to year.

Not found: anything for Barkloxi; closure times for the Children's Walking Parade.

The data already had Neptune on Sat 02-14-26, as the city and the transit notice do.

## Transit

The transit authority's 2026 page: https://coasttransit.com/?p=254791 (transit, posted 01-22-26; read by three readers).

| Date, parade | What the page gives |
|---|---|
| Sat 01-31-26, Ocean Springs Elks and Krewe Unique | Route 7 on an alternate route, 11:30 am to 5:30 pm. |
| Sat 02-07-26, Biloxi Children's | Alternate routes 8:00 am to noon: Beachcomber, Casino Hopper, Route 7, Route 34. |
| Fri 02-13-26, Ocean Springs night parade | Route 7 on an alternate route from 4:30 pm to the end of service. |
| Sat 02-14-26, Gemini (Gulfport) | Temporary transfer point at 22nd St and 22nd Ave, 12:45 pm to 5:10 pm, with a bus between it and the Gulfport transit center. The page text does not list the routes affected. |
| Sat 02-14-26, Neptune (Biloxi) | Alternate routes and a transfer point from 3:20 pm to the end of service: Casino Hopper, Route 4, Route 34, Beachcomber, Route 7. Transfer point on Diaz Ave under the I-110 overpass. Route 34 riders board at a school car park on Irish Hill Dr. Casino Hopper skips two casino stops. |
| Sun 02-15-26, North Bay (D'Iberville and St. Martin) | Route 4 on an alternate route, 10:45 am to 3:45 pm. No service to Auto Mall Pkwy, Rodriguez St, Lemoyne Blvd or Big Ridge Rd. One casino stop cannot be reached. |
| Second Street (Gulfport) | Routes 34 and 37 on alternate routes, 11:24 am to 2:30 pm. **The page gives two dates:** Sun 02-15 in one place, "Sunday, March 2" in the body. |
| Tue 02-17-26, Gulf Coast Carnival Association (Biloxi) | Sunday schedule all day. Alternate route and the same Diaz Ave transfer point, 10:00 am to 5:00 pm: Casino Hopper, Route 4, Route 34. |

The operator's map files (2025, 2026 draft) open but their text cannot be read by a fetch. One reader saw a search summary of the 2026 draft map listing routes for the Gemini detour; not read, not to be used.

## Ocean Springs

- City notice for the 2024 night parade (Fri 02-09-24, 7:00 pm): https://oceansprings-ms.gov/m/newsflash?cat=7 (city, posted 02-08-24). Barricades at intersections from 6:00 pm. Front Beach Dr one-way westbound from 3:00 pm for staging. Closed: Porter Ave, Washington Ave and Government St along the route, and side streets. No parking on the city right-of-way on Government St and Porter Ave; signs read "No Parking After 3:30 am"; vehicles in the route are towed. Reopens at police discretion.
- News report for the 2026 night parade: https://www.wxxv25.com/?p=3002414 (news, dated 02-12-26). Roads close about an hour before the 6:00 pm start (no clock time given). No parking on Government St, Washington Ave and Porter Ave; cars may be towed. No 2026 city page was found.
- Day parades (Elks, Krewe Unique): nothing verified. One older news article was seen in a search listing only.

## Gautier

- News report, 2026: https://www.wxxv25.com/?p=2998283 (news, dated 02-05-26; it credits the city, but no city page was found). Closures from about 6:30 pm for up to two hours on Highway 90, Beasley Rd, Dolphin Dr, Gautier-Vancleave Rd and one more boulevard. Detour by Old Spanish Trail.

## Pass Christian

- The organiser's parking page: https://www.stpaulcarnival.com/parade-parking-tips (organiser). **No year on the page;** it mentions ticket sales starting November 2023, so it likely dates from the 2024 season. Staging streets close 9:00 am; all streets from Davis Ave west to Henderson Ave, with Scenic Dr, Highway 90 and Second St, close 10:00 am. No parking on the Highway 90 median; cars in no-parking areas on the route may be towed. Parking offered by the city at the harbor.
- News list for 2024 (Sun 02-11-24): https://www.wxxv25.com/?p=2106440 (news). Staging streets from 8:00 am; the whole route 10:30 am; median parking banned and towed.
- **These two disagree on times.** They may be different years. No 2026 closure times were found.

## Waveland, Bay St. Louis, Diamondhead

- Waveland, 2026: only an aggregator's summary of a news story was opened. US 90 closed both ways between Drinkwater Rd and Auderer Blvd for the Sunday parade; no time. Not good enough to enter: find the original or the city's notice.
- Waveland, 2026: https://www.gulfcoastweekend.com/2026/02/05/new-safety-measures-implemented-mardi-gras-parade-weekend (news). Spectator rules (no pets, no glass, no roping off spots). Not a closure, bus or tow fact. The same article says fencing went up along the railroad near the Long Beach route because people parked too close the year before.
- Bay St. Louis: nothing found for any of its four parades.
- Diamondhead: the city lists the 2027 parade for Sat 02-06-27 at noon: https://diamondhead.ms.gov/node/12331 (city). No closure or parking words. The data already carries that date as confirmed from this page. The city's 2026 parade page refused the fetch.

## Nothing found

Gulfport (closures or towing for Gemini or Second Street), Long Beach (both parades), Lizana, Pascagoula (both parades), Moss Point, Vancleave, D'Iberville beyond the bus detour.

## Disagreements in dates, from listings not opened

Two 2026 dates came up differently in search listings (Nereids: Sat 02-07 or Sun 02-08; Real People: Sun 02-15 or Tue 02-17). No reader opened the pages. Nothing to record until someone does.

## Pages that would not open

- City sites that refused the fetch: Bay St. Louis, Waveland, Diamondhead's 2026 parade page. Try them in a browser.
- https://www.longbeachcarnival.com/parade-info (not found). The Long Beach city site points to a parade page on that site; its address is not known.
- Pass Christian's city site: address not found.
- A closure file on a `jacksonms.gov` address came up in a search. That is the city of Jackson, not Jackson County. Ignore it.

## Second pass (11-23-26)

- Pascagoula, Jackson County Carnival Association, 2026: https://wxxv25.com/jackson-county-carnival-association-parade-set-to-roll-saturday (news, dated 02-12-26, crediting the city; read twice). The float staging area closes at 8:00 am and the route's roads at 11:00 am, with detours, for the noon parade. No streets named, no parking rules. Entered as a reported closure (`scripts/data-fixes/2026-11-23-second-pass.mjs`).
- Ocean Springs day parades: the article found (https://www.wxxv25.com/?p=105994) is from 2020. Not entered: six seasons old.
- D'Iberville and St. Martin: the article found (https://www.wxxv25.com/?p=6044) is from 2015. Not entered.
- Waveland: still only the aggregator's summary; neither the original story nor a city notice was found. Not entered.
- Long Beach: no closure or parking page found. The same pass found the organiser's 2027 date (Sat 01-30-27, no time) at https://www.longbeachcarnival.com/parade ; the page is headed 2027 but one line still says "Our 2026 Parade". Entered as the 2027 date, with that said in its note.
- 2027 dates otherwise: nothing new on any organiser, city, chamber or tourism page that opened. No coast-wide 2027 list exists yet; last season's was published on 12-26. Repeat the date pass in late December.
- Not read, because the sites refuse a plain fetch: the Bay St. Louis city site, the Waveland city site, the county site, the Nereids krewe site, Diamondhead's 2026 parade page.

## Leads for the next pass

- City and police social pages, where the smaller cities seem to post closures. Not tried.
- A news preview for the Pascagoula parade, seen in a listing, not opened.
- The original of the Waveland closure story.

## Hand work, as measured

Five readers, about a minute and a half each. Two areas (Biloxi, transit) gave facts with clock times from the publisher's own page. The rest gave news reports, an undated page, or nothing. Expect the same each January: two pages that pay off, and a search of the smaller cities that mostly does not.
