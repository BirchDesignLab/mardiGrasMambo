# Idea list

Written 11-23-26. The ideas are the session's. The developer has ruled on the list as a whole (see `decisions.md`): every idea that can be done stays on it; position and pace cannot be counted on, so estimates are a secondary layer; parking is a headline problem; a small backend is in scope. Build facts (map licence, hosting, offline limits) are sourced in `research/build-constraints.md`.

Columns: **Build** = S (a day or less), M (a few days), L (a week or more). **Yearly feed** = hand work to keep it true each season. **Kind** = Reading (measured), Estimate (computed, labeled every time), Fact (published by a source, shown with source and checked date), Tool (uses nothing but the phone).

## A. Cutting the hand work first

The data is what would make this a pain, so these come before features.

| # | Idea | What it saves | Build | Yearly feed |
|---|---|---|---|---|
| A1 | **Slot rule per parade.** Each parade stores its usual slot ("Saturday, 3 days before Fat Tuesday"). The page computes an "expected" date for any year and labels it expected until a source confirms it. | The season exists on day one of every year with zero typing. The slot rule already matched all three confirmed 2027 dates. | S | None. Confirming flips one field. |
| A2 | **Routes carry a year.** A route is stored once and marked "2026 route, not yet confirmed for 2027". | Yearly work is checking, not retracing. | S | Look at about 21 maps against last year's; redraw only the ones that moved. |
| A3 | **Click-to-trace tool.** Click a handful of corners; a free routing engine snaps the line to the streets; out comes the route file. Used at authoring time only, nothing runs on the phone. | About 5 minutes a route instead of hand-drawing. 21 lines is an afternoon, once. | M | Only for changed routes. |
| A4 | **Source watcher.** A script fetches every source page and file, compares it with the last copy, and prints what changed. Runs on this PC, or free on a schedule once the repo is public. | "Confirm 26 parades city by city" becomes "read one short report". | M | Run it, read it. Some sites block scripts (two returned 403), so a few stay manual. |
| A5 | **Data checker.** A script that refuses bad entries: a date whose weekday does not match, a time missing, a source missing, a checked date older than the season. | Sources contradict themselves (three cases found this session). The checker catches our copies of their mistakes. | S | None. |
| A6 | **"Something wrong?" link on every parade.** Opens a pre-filled report. | Locals and krewes fix what we got wrong. | S | Reading the reports. |
| A7 | **Ask the transit authority for its map file.** Its maps are drawn in a consumer map tool whose routes export as a file. If it shares the file each January, 9 parades' routes arrive already traced. | 7 of 21 lines, every year. | None | One email a year. **Needs the developer to ask.** Not verified that they would. |
| A8 | **Small offline map.** Cut the map to a band around the routes instead of three whole counties. | Keeps the download small enough for free hosting and a phone on a weak signal. | M | Re-cut if a route moves outside the band. |

**Hand work, counted (session's estimate):** once: about 21 routes traced (an afternoon with A3) and 26 entries typed (two hours; most of it is in `02-parade-inventory.md` already). Each year after: read the watcher report, confirm 26 dates and times, redraw the few routes that changed. Call it one evening in late December and a short check each week of the season.

## B. Borrowed features we take

See `01-existing-apps.md` for who has each and why. Listed here with the cost.

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| B1 | Season list, next parade first, with countdown | Opens to the answer | S | Dates (A1, A4) | Fact |
| B2 | Filter by city and by tags (day, night, kids, pets, walking, golf carts) | Asked for in reviews for years | S | Tags set once | Fact |
| B3 | Route map with start, end, direction; pans freely | See where it goes | M | Routes (A2, A3) | Fact |
| B4 | Your dot on the map; never leaves the phone | See where you are against the route | S | None | Reading (your own) |
| B5 | "Reaches you about" | When to walk down | M | Pace figure | Estimate |
| B6 | Favorites, kept on the phone | Your weekend at a glance | S | None | Tool |
| B7 | Add to calendar (one parade, or the whole season file) | It is in your calendar with the source link | S | None | Fact |
| B8 | Share a parade; share your spot as a link | "We're here" | S | None | Tool |
| B9 | Closure times as text, where a city publishes them | When you can no longer drive in | S | Typed per parade per year for cities that publish (Biloxi does) | Fact |
| B10 | "Rolls behind" note for back-to-back parades | Know two parades pass, not one | S | None | Fact |
| B11 | "Data last checked" stamp and quiet refresh when there is signal | Trust | S | None | Fact |

## P. Parking (added after the developer's ruling)

Nobody publishes parking for these parades, so each idea says where its data would come from.

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| P1 | **The closure line.** Draw the streets that shut and when, so the map shows how close you can still drive at a given hour. | "Can I still get in from the north at 4:45?" | M | Closure times per parade where a city publishes them; otherwise the route itself is the line | Fact where published, Estimate otherwise |
| P2 | **Be parked by.** One line per parade: the latest sensible arrival, from the closure time. | Leave the house on time | S | Closure time | Fact plus a stated margin |
| P3 | **Walk rings.** Rings at 5, 10 and 15 minutes' walk from the route. | Stop circling close in; park at the 10 minute ring and walk | M | None | Estimate |
| P4 | **Public lots from open map data.** Lots and garages near the route, each labeled as coming from open map data and not checked, until the developer has confirmed or struck it. | Somewhere to aim for | M | Review once per town; they change slowly | Fact (open map data), upgraded to "checked" by review |
| P5 | **Local knowledge notes.** A sentence or two per parade from someone who has parked there for years: which side fills first, where not to try. Labeled as local advice, not official. | What a neighbor would tell you | S | Written once by the developer; touch up when something changes | Local advice, labeled |
| P6 | **Parking reports.** Tap "full here" or "spaces here". Reports fade after about 30 minutes. Needs the backend and a signal. | Fresh word from people already there | M | Watching for junk reports | Reading (crowd, with its age shown) |
| P7 | **Bus instead.** Coast Transit's published parade-day detours and transfer points, per parade. | Skip parking | S | Copy from the transit page each year | Fact |
| P8 | **Tow warnings.** Each city's posted no-parking rules for the route, with source. | Not getting towed | S | Recheck yearly | Fact |

C6 (boxed-in warning), C7 (which side) and C8 (where I parked) below belong with these.

## C. New: none of the apps studied has these

### Deciding which parade

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| C1 | **The whole Coast on one day strip.** The Saturday before Fat Tuesday has five parades in five towns. Show a day as a timeline across cities. | See at once that you can do Pascagoula at noon and Biloxi at 5:30 | S | None | Fact |
| C2 | **Double-header check.** Pick two parades; the page says whether you can make both, using a fixed table of drive times between the towns. | Out-of-towners plan a day; locals stop guessing | M | None (towns do not move) | Estimate |
| C3 | **"How long will this take us?"** Time from the first float reaching a spot to the last float leaving it. | A family or someone who cannot stand long knows it is 40 minutes, not two hours | S once B5 exists | A float count or duration per parade where known | Estimate |

### Getting there and picking a spot

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| C4 | **Shortest-wait spot.** Near the start, the parade arrives at roll time and is gone soonest. Mark the stretch where "arrive, watch, leave" is shortest, and the stretch that gives latecomers the most time. | People who cannot stand for two hours; parents of small children | S | None | Estimate |
| C5 | **Sun side.** For a daytime parade, which side of the street has the sun at your back when the floats pass. Computed from the street's direction and the sun's position. | No squinting; better photos | M | None | Estimate |
| C6 | **Boxed-in warning.** Several routes are loops (Gulfport's is). Anything parked inside the loop cannot leave until the last float passes. Shade the boxed-in blocks and say from about when to about when. | Nobody learns this the hard way | M | None | Estimate |
| C7 | **Which side are you on?** A route cuts a town in two for a while. Show which side each main approach lands you on. | Park on the side you need to leave from | M | None | Estimate |
| C8 | **Where I parked.** Drop a pin; later an arrow and a distance lead back. Works with no signal. | Out-of-towners at night | S | None | Tool |
| C9 | **Sit-down spots.** Parks, benches and plazas along the route, pulled from open map data when the route is traced. | People who need a seat | M | None; refreshed with the map | Fact (from open map data, labeled so) |

### The wait, and the parade with no signal

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| C10 | **An honest band, not a dot.** Show the stretch where the front probably is, widening the longer it has been since roll time. Front and tail both. | You see how sure the page is. A dot would be false precision. | M | Pace figure | Estimate |
| C11 | **"I see the front."** One tap when the first float passes you. Your phone re-times everything from that moment, so a late start stops mattering. | The estimate becomes right for the rest of your day | S | None | Reading (yours) feeding an estimate |
| C12 | **Pass it on by text.** That tap makes a short link: "Front passed Howard at Lameuse, 6:42". Texts often get through when data does not. A friend down the route opens it and their page re-times too. No server. | A real sighting reaches people who have no signal for anything else | M | None | Reading (a named friend's, with its time shown) |
| C13 | **Alarm for your spot.** A calendar alert set for 15 minutes before the parade reaches where you stand. | Wait in the car or the cafe; no server needed | S | None | Estimate |
| C14 | **Throw bingo.** A checklist of throws for kids: beads, cup, doubloon, moon pie, stuffed toy. Works offline. | Something to do during the wait | S | None | Tool |
| C15 | **First-timer card.** What to bring, what the words mean, and each city's posted rules with their source (Biloxi prints its rules: no glass, no animals, no parking on the route). | Visitors do not get caught out | S | Recheck city rules yearly | Fact |
| C16 | **Night mode.** Dark screen, big type, low battery use. | Night parades | S | None | Tool |

### Getting out

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| C17 | **"Clear of you about".** When the last float passes your spot, and when the whole route is done. With the note that streets can stay shut for cleanup. | The second-most asked-for thing in the reviews; nobody here would have it | S once C10 exists | Float count or duration | Estimate |
| C18 | **Which way out.** While the parade is still running, which direction from your spot is already clear of it. | Leave without driving into the route again | M | None | Estimate |

### Krewes and businesses on the route

| # | Idea | For a person on the route | Build | Yearly feed | Kind |
|---|---|---|---|---|---|
| C19 | **Window sign for a business.** A printable page for one address: "The parade reaches this door about 6:25", with a code that opens Parade Day at that spot. | Businesses hand out the page for us; walkers get the time at the door | M | None | Estimate |
| C20 | **Krewe card, filled in by the krewe.** Theme, signature throw, float count, lineup time, how to join. They submit; we approve. | Something to read during the wait; float count improves C3 and C17 | M | Approving submissions | Fact (from the krewe) |
| C21 | **"Open during the parade" list.** Route businesses add themselves: open, restroom for customers, sells king cake. | Food and a restroom, the two things people hunt for | M | Approving submissions; goes stale | Fact (from the business) |
| C22 | **Route card to embed.** A small map a krewe or city can put on its own site, linking back. | People find Parade Day from the krewe's page | M | None | Fact |
| C23 | **A phone on the lead float.** A krewe member opens a page; the estimate is replaced by the real position while it reports, with its age shown. | The real thing | L | A willing person per parade, every parade | Reading |
| C24 | **Crowd sightings.** Everyone's "I see the front" taps pooled. | Real positions with no krewe needed | L | Watching for bad reports | Reading (crowd) |

## D. Thought of and cut

| Idea | Why cut |
|---|---|
| Crowd-size or "busy" indicator | No data. Any number would be invented. |
| Restroom pins | No Mississippi city found publishing them. Revisit if a city shares a list; C21 covers part of it. |
| Rain-out or delay status | Needs a person watching every parade. The page says "check the source on the day" and links it. |
| Push notifications | Needs the page installed first on iPhones. Possible now that a backend is in scope; revisit after the first season. C13 covers the main use. |
| Continuous friend tracking | Needs accounts. B8 and C12 cover it. |
| Accounts, leaderboards, news, video | Nothing for a person on the route. |
| "Best spot for throws" claims | Folk wisdom; cannot be checked. |

Moved out of this list by the developer's rulings: parking (now section P) and first aid and lost-child stations (shown only where an official source posts them).

## Pace: not to be counted on

The developer's ruling: "position and pace are things we cannot count on." The research agrees. Only one pace figure was found (about 2.5 mph, a New Orleans guide, seen in a search summary only), and nothing for Coast parades.

So every Estimate above (B5, C3, C4, C6, C10, C13, C17, C18, C19) is a second layer, shown as a wide window and labeled, and the page must stand without it. A sighting (C11, C12, C24, or a phone on the float, C23) is the only thing that turns a window into a real time, and sightings are a bonus, not a plan.
