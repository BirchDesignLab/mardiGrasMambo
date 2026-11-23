# Decisions

The developer's rulings, in their own words, with the date. Under each, the session's reading of what it means, marked as such.

## 11-23-26, first answer

- **Coverage edge.** "I think just the 3 coastal counties because they don't have any in pearl river, stone, and george. i could be wrong"
  - Session's reading: Hancock, Harrison and Jackson counties. One inland parade does exist (Picayune); it stays out unless the developer says otherwise.

## 11-23-26, after reading the research

- **Position and pace.** "i think position and pace are things we cannot count on. maybe if we're lucky we can get users to hit 'i see the front' or something."
  - Session's reading: the page must be fully useful with no position at all. Estimated times are a secondary layer, never the headline. Sightings are a bonus when they come.
- **Reach.** "I would like to build this out for the gulf coast and then likely expand it to the whole area down the road."
  - Session's reading: Mississippi Coast first. Data and code must not assume one region (every parade carries its region; nothing is hard-coded to three counties).
- **Parking.** "parking here for those is a nightmare."
  - Session's reading: parking moves from "cut" to a headline problem to solve. What data it uses is an open question.
- **First aid and lost-child stations.** "we can do the first aid and lost child thing if they're posted somewhere, don't want to guess on that"
  - Session's reading: show them only where an official source publishes locations, with that source. Never inferred.
- **Earlier limit on safety-adjacent features: lifted.** The developer is "not worried about any of that".
  - Session's reading: closure times, the boxed-in warning, "clear of you", city rules and sightings are all allowed.
- **How to build.** "we'll aim for mvs then enhance until WOW. i do like all your idea suggestions that are possible"
  - Session's reading: smallest useful version first, then keep adding. Every idea in `03-ideas.md` that can be done stays on the list; none is rejected.
- **Order.** "we'll do parades first then add events later."
- **Routes.** "these routes barely change and i know most of them for decades now."
  - Session's reading: routes are stored once and carried forward. The developer is a reviewer of traced routes and a source for the ones no map covers.
- **Backend.** "i think we'll need at least a lightweight backend"
  - Session's reading: a small backend is in scope, on a free tier. The page must still work with no signal and with the backend down.
- **Home.** "it's own repo for sure. gonna go in the lab. maybe we need to host it on its own or something. i'd rather piggyback what we have for now and possibly pivot later."
  - Session's reading: its own repo; listed in the Lab; hosted on the hosting account the Lab already uses, built so it can move.
- **Public from the start.** "let's scrub and setup gitignores since we're planning this to be a public facing repo from the jump"
  - Session's reading: no individual named anywhere in the repo, no private paths or planning notes, raw fetched reviews kept out. Git history rewritten once so the earlier unscrubbed commits are not in it.

## 11-23-26, on the traced routes

- **Routes look right.** "these look pretty good."
  - Session's reading: general approval, not a route-by-route sign-off.
- **Sign-off.** Asked how to sign off the 17 traced routes, the developer chose "All but the weak six".
  - Session's reading: 11 routes are `developer-reviewed`. Gemini, Diamondhead, Biloxi Children's, Nereids, North Bay and St. Paul's stay `unreviewed` until the developer checks each one. Six loops still have no known direction; the sign-off does not settle that.
- **Name and address.** Asked where the app lives, the developer chose "Decide later".
  - Session's reading: the screens are planned with the name and address as placeholders held in one place, so the answer is a one-line change.
- **Built how.** "i'm not sure. make some suggestions and arguments"
  - Session's reading: still open at that point. The session laid out three options (plain, the Lab's framework in this repo, inside the Lab's site repo) and leaned plain.
- **Built how, ruled.** "Plain, no framework"
  - Session's reading: hand-written HTML, CSS and JavaScript modules, a small build script, a hand-written service worker. The map library is the only outside code, copied into the repo at a fixed version. No bundler, no install step.
- **How the build is run.** "let's build this sdd-style if at all possible"
  - Session's reading: the screens plan is written as tasks and run through the developer's task workflow, as the data and route plans were.

- **Map downloads.** Asked "May I download the offline map pieces (cutting tool, one extract, map library, one font)?", the developer answered "Yes, download".
  - Session's reading: a one-time yes for those pieces, fetched 11-23-26 into the uncommitted cache. Measured: the map for a 1.5 km band around the 17 routes is 6.1 MB at street zoom, under the free host's 25 MiB limit per file.

- **The map.** "Build the map", then "and fold in all the minor findings".
  - Session's reading: build the offline map by hand with browser checks, and fix every smaller finding the reviews had set aside. Done 11-23-26.
  - Session's own call, for the developer to overrule: the map library is kept out of the repo because its licence text names individuals. See `05-questions.md`.

## 11-23-26, after the map

- **Map library stays out of the repo.** "let's keep the map out. can we build our own if that's necessary?"
  - Session's reading: the library is fetched to a local cache and copied in at build time; it is never committed. A map drawn by our own code (street lines and names from the street file, on a canvas) is possible and would remove the outside library; it is not needed now. It stays an option, not a task.
- **Calendar check dropped.** "that calendar thing has popped up many times and i'm not installing it here. i don't even use anything with .ics files as far as i know."
  - Session's reading: the developer will not test calendar files in a calendar program, and is not to be asked again. The calendar button stays; how other programs read the file is unverified and is said so in the plan.
- **Parking notes.** "there's really nothing to say about parking. get there early and good luck."
  - Session's reading: no per-parade parking notes from the developer. Parking shrinks to what a source publishes (closure times, bus detours, tow rules). Whether the page carries the developer's one line as local advice is not ruled on.

- **Parking scope.** "we can do published facts only for parking."
  - Session's reading: Task 7 is closure times, bus detours and tow rules, each with its source and checked date, plus walk rings labeled as an estimate. No local notes. The developer's one line about arriving early is not shown unless they say so.
- **Corrections.** "i suppose the repo's issue page. maybe giving a simple error form to submit to the issue page would be best. we're handing this to the general public to use"
  - Session's reading: corrections end up as issues on the repo's public issue page, and the public reaches it through a short form on the page, not by being sent to the issue page itself.
  - Session's note, not ruled on: the issue page only takes reports from people with an account there, which most of the public will not have. A form anyone can use needs the small backend (Step 2) to pass the report on, with a guard against junk. It also needs the repo to have its public home first. Until both exist the "Something wrong?" link stays hidden.

- **Corrections form in Step 1.** Asked "Bring a small piece of the backend forward so the public can use the corrections form from day one?", the developer answered "Bring it forward".
  - Session's reading: Step 1 gains one small backend piece: it takes a report from the form and files it on the repo's issue page. Free tier, no accounts, a guard against junk, and no personal data asked for. The rest of the backend (sightings, parking reports) stays in Step 2. It still needs the repo's public home and the page's address before it can run. This answers the open question in `handoffs/11-23-26-parking-and-corrections.md`.

- **Parking, four choices.** Asked with choices on 11-23-26; the developer picked:
  - "Be parked by" line: "Leave it out".
  - Closed streets on the map: "Draw them later".
  - A source page that states no year (Pass Christian's organiser page): "Enter, say undated".
  - An older city notice against a newer news report (Ocean Springs): "Show both, labeled".
  - Session's reading: the page shows only the published closure time, with no margin of its own. Closed streets are words only for go-live; drawing them joins the later list (idea P1 in `03-ideas.md`). An undated page is entered under its likely season with "gives no year" in its text. For each kind of notice the page shows the newest season's, and when none of those is from a city, transit or organiser page, the newest older one that is; each carries its season.

- **Corrections form, three choices.** Asked with choices on 11-23-26; the developer picked:
  - Where a report lands first: "Private inbox first".
  - How junk is kept out: "Both".
  - What to build now: "Build, do not deploy".
  - Session's reading: the worker files each report as an issue in a private repository; the developer moves the real ones to the public issue page, so nothing a stranger types is public unread. This refines the earlier ruling that reports land on the repo's issue page. The built-in guards (a trap field, length limits, a per-sender limit, a daily cap) are on from the start; the bot check is wired and stays off until a site key is set. Nothing is deployed, no account is touched and no key is made until the developer says yes.

## Standing rules

- Free to run. No purchases, no paid services, no paid model calls.
- No remote, push or public release without the developer's yes.
- It is not official. Every date shows its source and when it was checked.
- Anything estimated is labeled as an estimate every time it appears. No claim of live tracking unless a real position is on the screen.
- No em dashes in public copy. No individual named.
