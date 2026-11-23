# Recommended build order

Rewritten 11-23-26 after the developer's rulings (`decisions.md`). The order is the session's recommendation; the rulings it rests on are the developer's. Idea numbers refer to `03-ideas.md`.

## What the rulings changed

- **No headline that depends on position or pace.** The first version must be worth opening with no estimate on the screen at all. Times along the route are a second layer: a wide window, labeled.
- **Parking moves to the front.** It was cut for lack of data; the developer says it is the real pain.
- **A small backend is allowed**, so sightings and parking reports can be shared between people instead of only by text link.
- **Routes are stable and the developer knows them.** Trace once, carry forward, developer reviews.
- **Smallest useful version, then keep adding.** Nothing on the idea list is rejected.

## The calendar

- Fat Tuesday is 02-09-27. By the 2026 slot, the first parade is **Sat 01-02-27** (session's projection).
- The official 2027 list is expected about 12-26-26.
- So: live about **01-01-27**, useful before the official list. The slot rule (A1) makes that possible: every parade shows an "expected" date on day one and flips to "confirmed" as sources post.

## Step 1, the smallest useful version: live by 01-01-27

Works with no signal and no backend.

| Piece | Ideas | Why first |
|---|---|---|
| All 26 parades, next one first; filters by city and type | B1, B2, B10 | "Every parade" and "filter by area" are top complaints about the apps next door. |
| Each date marked confirmed, expected, or last year's; source and checked date on every entry | A1, A2, B11 | The honesty rules, and the only way to launch before the list. |
| Offline route map with your dot; start, end, direction | B3, B4, A8 | Routes with no source show as schedule only, and say so. |
| Parking, first cut: the closure line, "be parked by", walk rings, the developer's local notes, bus option, tow rules | P1, P2, P3, P5, P7, P8 | The developer's headline problem. All of it is published fact, geometry, or the developer's own knowledge. Nothing guessed. |
| Add to calendar, share a parade, share your spot | B7, B8 | Small and expected. |
| "Something wrong?" link | A6 | Corrections start arriving in season one. |
| Authoring tools: trace tool, data checker | A3, A5 | Invisible, and what keeps year two from being a chore. |

**Hand work:** trace about 21 routes once with the tool (session traces, developer reviews); type 26 entries, mostly done in the inventory; the developer writes a parking note per parade, once; closure times typed where a city publishes them.

## Step 2, the backend and sightings: during January

| Piece | Ideas | Notes |
|---|---|---|
| "I see the front" and "I see the end" taps, pooled | C11, C24 | A sighting shows with its age. With none, the page shows the schedule window and says so. |
| Schedule window along the route: "by the schedule, between about 6:10 and 6:50 here"; "clear of you" the same way | B5, C10, C17, C3 | Second layer. A sighting narrows it. |
| Pass a sighting on by text link | C12 | Still worth having: it works when data does not. |
| Parking reports that fade | P6 | Same backend, same pattern as sightings. |
| Public lots from open map data, reviewed by the developer | P4 | Town by town, as time allows. |

Backend, session's lean: one small worker with a little storage on the free tier of the hosting account the Lab already uses. No accounts, no personal data, reports age out. The research found one free store too small for this (1,000 writes a day) and another that fits; the limits need rechecking when it is built (`research/build-constraints.md`).

## Step 3, toward WOW: through the season and after

In rough order of value for effort.

1. Boxed-in warning, which side, which way out (C6, C7, C18).
2. Day strip and double-header check for the big weekend (C1, C2).
3. Where I parked; alarm for your spot; night mode; throw bingo; first-timer card (C8, C13, C16, C14, C15).
4. Sun side; shortest-wait spot; sit-down spots (C5, C4, C9).
5. Source watcher (A4), before the second season.
6. First aid and lost-child stations, only where a city posts them. Restrooms and accessible viewing the same way. All need a city to publish or answer.
7. Krewe cards, "open during the parade" list, window sign for businesses, route card to embed (C20, C21, C19, C22).
8. A phone on the lead float (C23), when a krewe says yes.
9. Events alongside parades (developer: "parades first then add events later").
10. Other regions (developer: "the whole area down the road"). The data carries a region from the start, so this is adding entries, not rebuilding.

## Home and hosting

Developer: its own repo, listed in the Lab, piggyback on what exists for now. Session's reading: a separate project on the Lab's existing hosting account, with its own address, sharing nothing with the Lab's site but the account. That keeps "pivot later" to a change of address.

## Risks, plainly

1. **Nine routes exist only as images nobody here has viewed.** Until they are, "21 lines" is an estimate. The developer knowing the routes lowers this a lot.
2. **Parking data is thin.** Step 1's parking is closure facts, geometry and local notes. It is honest, but it is not a list of open spaces.
3. **Sightings may never come.** The page is designed to be fine without them.
4. **iPhones drop stored pages after seven days unused unless the page is added to the home screen.** The page must ask, and must cope with an empty store.
5. **Small parades may be missing.** The corrections link is how they turn up.
6. **Five and a half weeks to Step 1.**
