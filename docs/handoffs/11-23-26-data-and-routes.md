# Handoff: data-and-routes, 11-23-26

- Working from: `docs/04-recommendation.md` (Step 1), `docs/plans/step-1-data.md` (done), `docs/plans/step-1-routes.md` (done, with changes noted at its top). Read `CLAUDE.md` first; it has the direction, the limits and how to run everything.
- Branch and head: `main` at the commit that adds this file (pushed: no; remote: none)
- Done:
  - Research and direction: `docs/01` to `docs/05`, `docs/decisions.md`, `docs/research/`.
  - Data layer: `data/parades.json` (26 parades), `lib/carnival.mjs`, `lib/check-data.mjs`, `lib/season.mjs`. `npm run check` reports 0 problems; `npm run season` prints 2027 (3 confirmed, 3 reported, 20 expected).
  - Route tracing: `lib/route-line.mjs`, `lib/osm-pbf.mjs`, `lib/street-data.mjs`, `scripts/trace-routes.mjs`, `scripts/build-street-extract.mjs`, `scripts/find-streets.mjs`. 17 routes traced into `data/routes/`, covering 20 parades.
  - Preview page for checking routes: `scripts/preview-routes.mjs`, `scripts/serve-preview.mjs`. The chosen route now shows alone at full strength; the others fade.
  - 93 tests pass (`npm test`).
- In progress: the developer's review of the 17 traced routes. Nothing is half-edited.
- Decided by the developer (all in `docs/decisions.md` except the last, which is new):
  - "these look pretty good." (11-23-26, on the traced routes in the preview page)
  - "it's difficult to tell which route you have selected when there's a bunch of overlap like the biloxi parades" (11-23-26). Fixed in this commit.
- Session's own readings:
  - "these look pretty good" is general approval, not a route-by-route sign-off. Every route stays `"review": "unreviewed"` in `data/route-defs.json` until the developer confirms each one, or says to mark them all.
  - Every route is the session's reading of a published 2026 map. The weak ones, in order: Gemini (order round its two loops is a guess), Diamondhead (the map labels the first stretch Gex Drive; the open data calls that road Diamondhead Drive East; the line follows the open data), Biloxi Children's (start corner), Nereids (end corner not named on the map), North Bay (start placed from the map's scale), St. Paul's (two connecting streets from the open data).
  - Six loops have `directionKnown: false`: Second Liners, Little Rascals, Jackson County, Real People, PAWseidon, St. Paul's.
- Not verified:
  - Only the downtown Biloxi and Second Liners lines were looked at on the map by the session. The other 15 were checked by length only.
  - All "expected" 2027 dates (computed from each parade's usual slot).
  - Whether small parades are missing from the 26.
- Not done:
  - Gautier is not traced: one of its streets is not named in the open data. It is listed under `pending` in `data/route-defs.json`.
  - Five parades have no route source or text only: Moss Point, Krewe of Kids, Jeep-A-Gras, Lizana, the Biloxi pet parade.
  - Deferred minor review notes from the route build (about a dozen): the worst are a corrupt cache file crashing the online fetch, and the preview page throwing if a route has no line. None affects the traced data.
  - No screens. No backend. No remote.
- Open questions (full list with options in `docs/05-questions.md`):
  - The name and the address it lives at. Needed before any screen.
  - Built on its own, or on the Lab's site framework. Session's lean: on its own.
  - Is Step 1 in `docs/04-recommendation.md` the right first version, and is 01-01-27 the right go-live.
  - Parking notes per parade: will the developer write them.
  - Where corrections go (an address to publish, or the repo's issue page).
- Next step: ask the developer for route-by-route corrections (or a blanket yes), apply them in `data/route-defs.json`, run `node scripts/trace-routes.mjs` and `npm run check`. Then get answers to the first two open questions and write the plan for the Step 1 screens (the list, the offline map, first-cut parking).

## Notes for the next session

- The state street file and its extract are not in the repo. If `.cache/osm/` is empty, follow the top of `scripts/build-street-extract.mjs` (one 95 MB download, then one script). Ask before downloading.
- Edits made with the file tools turn a typed em dash escape into the real character, and this repo forbids em dashes. Count them before committing.
- The build so far ran through the developer's sdd-kit workflow, one plan per piece, on the `lean` budget, committing straight to `main`. Task briefs carry only their own section of a plan, so shared rules must also be passed as constraints. A task that needs the network can stop the run; the route work finished by hand for that reason.
- No individual is named anywhere in this repo. Keep it that way.
