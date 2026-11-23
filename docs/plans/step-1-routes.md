# Plan: Step 1 routes

Turn each parade's published route into a line on the map, with as little hand work as possible, and give the developer a page to check every line against what they know.

Background: `docs/04-recommendation.md` (Step 1), `docs/02-parade-inventory.md`, `docs/decisions.md` ("these routes barely change and i know most of them for decades now").

## The approach

A route is written down the way it is published: a starting corner, then "along this street to that cross street", leg by leg. A tool looks the streets up in open street data and builds the line. No drawing by hand, and the written route is something a person who knows the town can read and correct.

- **Street data:** OpenStreetMap, through the public Overpass service. Free. Used only when a route is authored, never by the page. Probed on 11-23-26 (`scripts/research/probe-street-snap.mjs`): the Ocean Springs route's four corners were all found.
- **No routing engine.** A router obeys one-way streets and picks its own way; a parade does neither. The tool walks along the named street between the two corners instead.
- **Every route starts as "unreviewed"** and stays that way until the developer has looked at it on the preview page.
- **Credit:** every generated file carries the open-data credit line. The page must show it.

## What changed while building (11-23-26)

- The public street-data service stopped answering during Task 4. Tracing now reads a downloaded state file instead (`lib/osm-pbf.mjs`, `scripts/build-street-extract.mjs`), with no network. The public service remains as a fallback (`--online`).
- Route definitions gained two optional fields: `aliases` (a street that changes name part way, such as Howard Avenue and West Howard Avenue) and `bridgeGapsMetres` (a short break in a street in the open data).
- On a divided road the line now stays on one carriageway.
- The route table in Task 4 below is the first reading. `data/route-defs.json` is the current one: 17 routes traced, 1 pending (Gautier, where one street is not named in the open data).

## Shared rules for every task

- Plain JavaScript ES modules (`.mjs`), Node 22+, **no dependencies**. Tests use `node:test`, live in `tests/*.test.mjs`, run with `npm test`.
- **Tests never touch the network.** Anything that fetches takes the fetch function as a parameter; tests pass a fake.
- Coordinates are `[longitude, latitude]`, as GeoJSON has them.
- Public repo: no individual named, no email, phone or local path, no em dashes.
- Be polite to the free service: one request at a time, at least 1.5 seconds apart, a 60 second timeout, at most 3 tries with a growing wait, and a cache on disk so nothing is asked twice.

## Route definition format

`data/route-defs.json`:

```json
{
  "version": 1,
  "routes": {
    "os-downtown": {
      "town": "Ocean Springs",
      "bbox": [30.38, -88.86, 30.44, -88.76],
      "year": 2026,
      "review": "unreviewed",
      "directionKnown": true,
      "start": { "street": "Porter Avenue", "cross": "Front Beach Drive" },
      "legs": [
        { "along": "Porter Avenue", "to": "Washington Avenue" },
        { "along": "Washington Avenue", "to": "Government Street" },
        { "along": "Government Street", "to": "Holcomb Boulevard" }
      ],
      "read from": ["cta-maps-2026", "oscarnival"],
      "note": ""
    }
  }
}
```

- The key is the `route.group` used in `data/parades.json`.
- `bbox` is `[south, west, north, east]`, a box around the town, so a street name is only looked up there.
- `start` is a corner (`street` and `cross`) or a point (`{ "street": "...", "point": [lon, lat] }`, snapped to the nearest spot on that street).
- Each leg goes `along` one street `to` a cross street, or to a `point` on that street (`{ "along": "...", "point": [lon, lat] }`) when it ends mid-block.
- `review`: `unreviewed` or `developer-reviewed`.
- `directionKnown`: `false` when the source shows a loop but not which way round it runs.
- `read from`: source ids from `data/parades.json`.

## Task 1: Build a line from street data

Create `lib/route-line.mjs` and `tests/route-line.test.mjs`. Pure functions, no fetching.

Input street data is a list of ways, each `{ id, name, nodes: [nodeId...], geometry: [[lon, lat]...] }` with `nodes` and `geometry` the same length (the shape Task 2 produces).

Exports:

- `crossings(ways, streetA, streetB)`: the node ids, with coordinates, shared by a way named `streetA` and a way named `streetB`. Name match ignores case and surrounding spaces.
- `nearestOnStreet(ways, street, point)`: the node of that street nearest to `point`.
- `pathAlong(ways, street, fromNode, toNode)`: the list of coordinates from one node to the other using only ways named `street` (a street is often several ways end to end; join them through shared nodes; take the shortest by distance). Throws an `Error` naming the street when the two nodes are not connected along it.
- `lengthMiles(coords)`: great-circle length.
- `buildLine(def, ways)`: follows `def.start` and `def.legs` and returns `{ coordinates, lengthMiles, legs: [{ along, to, lengthMiles }] }`. When a corner has more than one crossing node (two streets can meet twice), choose the one nearest the previous point; for the start, the one nearest the first leg's end. Any failure throws an `Error` that names the route step: which leg, which street, what was missing.

Tests, on small made-up grids:

- A three-leg L and U shape gives the expected corner order and a length within 1 percent of the hand sum.
- A street split into three ways is walked end to end.
- A one-way flag on a way makes no difference (the function never reads it).
- Two streets that cross twice: the nearer crossing is used.
- A leg ending at a `point` stops at the nearest node on that street.
- Missing street, streets that never meet, and a street in two unconnected pieces each throw with the street named.
- A closed loop (last leg returns to the start) yields first and last coordinates equal.

## Task 2: Fetch street data and trace routes

Create `lib/street-data.mjs`, `scripts/trace-routes.mjs`, `tests/street-data.test.mjs`.

- `streetQuery(names, bbox)`: the Overpass query text asking for every `highway` way whose `name` is one of `names` inside `bbox`, with node ids and geometry (`out geom;`). Names are escaped so a quote in a street name cannot break the query.
- `parseStreets(json)`: Overpass JSON to the way list Task 1 takes.
- `fetchStreets(names, bbox, { fetchFn, cacheDir, now, sleep })`: one POST to `https://overpass-api.de/api/interpreter`, honouring the politeness rules above; caches the raw response in `cacheDir` under a hash of the query; a cache hit makes no request. A non-OK answer or a timeout is retried; after the last try it throws with the status.
- `scripts/trace-routes.mjs [group...]`: for each route in `data/route-defs.json` (or just those named), collect its street names, fetch, `buildLine`, and write `data/routes/<group>.geojson`: one Feature, a LineString, with properties `group`, `town`, `year`, `review`, `directionKnown`, `lengthMiles` (two decimals), `legs`, `defHash` (a hash of the route's definition, so a stale file can be detected), and `attribution: "© OpenStreetMap contributors"`. A route that fails prints its error and the script carries on; it exits 1 if any failed and prints a summary line `traced N, failed M`. Cache folder: `.cache/street-data/` (already gitignored).

Tests (fake `fetchFn`, fake `sleep`, a temp cache folder): query text for two names and a box; quote escaping; parse of a small canned response; cache hit makes zero requests; two tries then success; three failures throw; requests are spaced by the sleep. No test runs the script against the real service.

## Task 3: The preview page and the checker rules

Create `scripts/preview-routes.mjs`, `lib/preview.mjs`, `tests/preview.test.mjs`; extend `lib/check-data.mjs` and its tests.

- `scripts/preview-routes.mjs` writes `out/route-preview.html` (gitignored): one self-contained page for the developer, not for the public. A list of routes on the left with town, year, length, `review` state, and the parades that use it; a map with every route drawn; clicking a route zooms to it and shows its legs as text; start and end are marked; a route with `directionKnown: false` says so plainly. The map library and street tiles may load from the network here, because this page is an authoring aid on the developer's own machine (use Leaflet from cdnjs with an exact version, and the standard OpenStreetMap tile layer with its credit shown). Route data is inlined.
- `lib/preview.mjs` exports `previewHtml({ routes, parades })` returning the page text; tests check that every route's group, town and length appear, that text is HTML-escaped, and that there is no em dash in the output.
- New checker rules, with a failing fixture each. `checkData(data, { routeDefs, routeFiles })` takes the definitions and a map of group to parsed GeoJSON as optional extra input; when they are not given these rules are skipped, so existing callers keep working. `scripts/check-data.mjs` loads and passes both.
  14. Every non-null `route.group` in the parade data whose status is `map-seen` has a definition, unless the definition file lists the group under `"pending": { "<group>": "<reason>" }`.
  15. Every definition's group is used by at least one parade.
  16. A definition has a valid `bbox` (south less than north, west less than east), a `start`, at least one leg, a `review` value from the list, and `read from` ids that exist in `sources`.
  17. Where a route file exists: its `defHash` matches its definition (else "stale, run trace-routes"), its line has at least two points, every point lies inside the `bbox`, and its length is between 0.1 and 10 miles.

## Task 4: Enter the route definitions and trace them

Create `data/route-defs.json` with the definitions below, run `node scripts/trace-routes.mjs`, and commit the generated `data/routes/*.geojson`. This task uses the network.

Rules for this task:

- Enter each route as written here. **Do not invent a street or a turn.** These were read by the session from published maps; they are a starting point for the developer's review.
- Street names must match the open data. If a name is not found, look the street up in the open data for that town and use its name there (for example "Avenue" for "Ave", or a highway's local name such as "Beach Boulevard" for US 90). Record every such change in the route's `note`.
- If a route still cannot be traced after that, leave its definition in the file, do not commit a line for it, and list it in the task report with the error. A missing line is acceptable; a wrong line is not.
- Every route is `"review": "unreviewed"`.

Routes read from maps the session has looked at. "Loop, direction not shown" means `directionKnown: false`; enter the legs in the order given.

| group | town | used by | read from | start | legs, in order | direction |
|---|---|---|---|---|---|---|
| os-downtown | Ocean Springs | os-elks, krewe-unique, os-night | cta-maps-2026, oscarnival | Porter Ave at Front Beach Dr | Porter Ave to Washington Ave; Washington Ave to Government St; Government St to Holcomb Blvd | known |
| gautier | Gautier | gautier | wlox-2026 | William Paynes Blvd at Dolphin Dr | Dolphin Dr to Gautier Vancleave Rd; Gautier Vancleave Rd to US 90; US 90 to Beasley Rd; Beasley Rd to William Paynes Blvd; William Paynes Blvd to Dolphin Dr | loop, direction not shown |
| long-beach | Long Beach | long-beach | wlox-2026 | Cleveland Ave, at the north end of the drawn line (a point by the high school; use the first crossing of Cleveland Ave north of Railroad St) | Cleveland Ave to US 90; US 90 to Jeff Davis Ave; Jeff Davis Ave to 1st St; 1st St one block east (a point) | known |
| little-rascals | Pascagoula | little-rascals | wlox-2026 | Magnolia St at Delmas Ave | Magnolia St to Watts Ave; Watts Ave to Canty St; Canty St to Delmas Ave; Delmas Ave to Magnolia St | loop, direction not shown |
| pine-island | Vancleave | pine-island | wlox-2026 | Johns Bayou Rd, south end (a point) | Johns Bayou Rd to Paige Bayou Rd; Paige Bayou Rd to Rouse Marina Rd; Rouse Marina Rd to its end at the marina (a point) | known |
| nereids | Waveland | nereids | wlox-2026 | US 90 at Washington St | US 90 west past Nicholson Ave to the end mark (a point; the map shows it about as far west of Nicholson Ave as the start is east of it) | known |
| jcca | Pascagoula | jcca | wlox-2026 | Ingalls Ave at Pascagoula St | Ingalls Ave to Market St; Market St to Jackson Ave; Jackson Ave to Pascagoula St; Pascagoula St to Ingalls Ave | loop, direction not shown |
| diamondhead | Diamondhead | diamondhead | wlox-2026, diamondhead-city | Gex Dr at City Hall (a point) | Gex Dr south to the road the map leaves unnamed; that road east to Golf Club Dr; Golf Club Dr to the country club (a point) | known |
| st-pauls | Pass Christian | st-pauls | wlox-2026 | Davis Ave at W 2nd St | Davis Ave to E Scenic Dr; Scenic Dr to Henderson Ave; Henderson Ave to W 2nd St; W 2nd St to Davis Ave | loop, direction not shown |
| seahorse | Bay St. Louis | seahorse | wlox-2026, gcw-seahorse-2026 | Bookter St at the depot (a point) | Bookter St to S Necaise Ave; S Necaise Ave to Main St; Main St to Second St; Second St to Ulman Ave; Ulman Ave to Beach Blvd; Beach Blvd to Court St; Court St to the parking garage (a point) | known (the map has arrows) |
| real-people | Bay St. Louis | real-people | wlox-2026 | S Necaise Ave at Bookter St | S Necaise Ave to Main St; Main St to S Beach Blvd; S Beach Blvd to Union St; Union St to Blaize Ave; Blaize Ave to Sycamore St; Sycamore St to Old Spanish Trl; Old Spanish Trl to Bookter St; Bookter St to S Necaise Ave | loop, direction not shown |
| pawseidon | Bay St. Louis | pawseidon | wlox-2026 | Blaize Ave at Keller St | Blaize Ave to the east end of the drawn loop; Depot Way back west to the start | loop, direction not shown |

List these under `"pending"` with the reason given. The session could not read their street order with confidence from the maps, and the developer knows them:

| group | used by | reason |
|---|---|---|
| biloxi-main | neptune, gcca | Downtown Biloxi loop; street order to come from the developer |
| second-liners | second-liners | Starts and ends on Bellman St, along Howard Ave and MLK Blvd; turns to come from the developer |
| biloxi-childrens | biloxi-childrens | Howard Ave to the Town Green; start corner to come from the developer |
| gemini | gemini | Downtown Gulfport loop; street order to come from the developer |
| second-street | second-street | Along 2nd St and 20th Ave; ends to come from the developer |
| north-bay | north-bay | Lemoyne Blvd, Rodriguez St, Automall Pkwy; order and ends to come from the developer |

`moss-point-main` and `krewe-of-kids` have only a text description and are not `map-seen`, so rule 14 does not ask for them. Leave them out.

Finish by running `npm test` and `node scripts/check-data.mjs` (both must pass) and `node scripts/preview-routes.mjs`. Report, per route: traced or not, length in miles, and every street-name change made.
