# Open questions for the developer

Updated 11-23-26. Answered questions moved to `decisions.md`. Each has the session's lean, marked as such.

## Needed before building starts

1. **The name and the address.** "Parade Day" is a working name. What is it called, and where does it live: a path or subdomain under the Lab's address, or an address of its own?
   - Session's lean: its own subdomain, so a later move is one change.
   - 11-23-26: the developer chose to decide later. Screens are planned with placeholders. Still needed before go-live.
2. **Built how.** On its own (plain static page plus a small worker), or on the Lab's site framework?
   - Answered 11-23-26: plain, no framework. See `decisions.md`.
3. **Is Step 1 right?** `04-recommendation.md`: the full list, offline routes, first-cut parking, calendar and share, no backend yet. Add, drop or swap?
4. **Go-live.** About 01-01-27, with dates shown as "expected" until a source confirms. Right date? Is "expected" acceptable on a public page?

## Only you can supply these

5. **The six weak routes.** Gemini, Diamondhead, Biloxi Children's, Nereids, North Bay and St. Paul's are traced but not signed off (the other 11 are, 11-23-26). Each needs a look in the preview page. Six loops also need their direction.
   - Routes with no map: You know most of them. Would you rather review lines the session traces from the published maps, or sketch the ones with no map yourself? Fourteen parades have no map the session has seen.
6. **Parking notes.** A sentence or two per parade on where people park and what to avoid. Will you write them, and are you comfortable with them shown as local advice, not official?
7. **Parades the lists miss.** Neighborhood, school, base or boat parades you know of.
8. **Picayune.** One inland parade exists (Krewe of the Pearl). Stay with three counties, or add it?
   - Session's lean: leave it for the "whole area" expansion.
9. **Where corrections go.** An email address you are willing to publish, or the repo's public issue page.

## Raised by the screens plan (`plans/step-1-screens.md`)

10. **The map downloads.** Answered 11-23-26: yes. See `decisions.md`.
    - New: would you import one generated calendar file into the calendar programs you use and check the start time? The session cannot test those.
    - New: the map library's licence text names two individuals, as its licence requires. The session kept the library out of the repo (the build copies it from a local cache) so the repo names no one. The cost: a fresh copy of the repo cannot build the map until those files are fetched again. Keep it that way, or commit the library with its licence text as the one exception? Either way the licence text ships with the built site.
11. **"Reported" as a third label.** Dates listed by a news or tourism source, but not yet read on the organiser's or city's page, show as "Reported". Acceptable beside Confirmed and Expected?

## Asking other people

12. Would you email the transit authority for its route map file each January? It could save tracing 7 routes a year.
13. Would you ask cities whether they post first aid, lost-child, restroom or accessible-viewing locations? Nothing was found for any Mississippi city.
14. A phone on a lead float: this season or next?

## Housekeeping

15. No tool-gating note reached this session, so it could not see what was switched off. Nothing was blocked. Worth a look on your side.
