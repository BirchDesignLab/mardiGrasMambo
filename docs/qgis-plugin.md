# Mardi Gras Tools: a QGIS plugin

Two Processing algorithms for checking a parade route drawn as a line. They live in `qgis/plugin/mardi_gras_tools/`. Fork only; nothing here is proposed upstream.

| Algorithm | What it does |
|---|---|
| **Nearby places along a route** | Asks OpenStreetMap for places within a distance of the route (in feet) and returns them as points, nearest first. 15 kinds: bars, liquor stores, gas stations, restrooms, parking, pharmacies, medical places, transit stops, restaurants, video poker and casinos, jazz and comedy clubs, gentlemen's clubs, smoke shops and dispensaries. Each point carries its hours if the map has them, its address and a Google Maps link. Eight are ticked by default (drinks and fuel, and services); the food and nightlife kinds and the smoke and cannabis kinds are unticked until chosen. |
| **Compare a GPS track with a route** | Says how much of a recorded track stays within a tolerance of the traced route, how much of the route the track covers, and the farthest it strays. The output is the stretches that drift, to read against the sources. |

Both appear in the Processing Toolbox under **Mardi Gras Tools > Route checks**, so they also work in the Graphical Modeler and from Python (`processing.run("mardigras:comparetrack", ...)`).

## Install

```sh
node scripts/build-plugin.mjs            # writes qgis/plugin/dist/mardi_gras_tools.zip
```

In QGIS: **Plugins > Manage and Install Plugins > Install from ZIP**, choose the zip. The plugin is marked experimental, so turn on **Settings > Show also experimental plugins** if it does not show in the list. QGIS 3.34 or later.

## Use

- **Nearby places:** open the Processing Toolbox, run *Nearby places along a route*, pick a line layer (for example `qgis/layers/routes.geojson`, filtered to one route), a distance and the kinds you want. It needs a network. Keep it to one route: the public map servers are shared, and a route more than about 20 miles across is refused.
- **Compare a track:** record a walk or drive in QField (its tracking tool writes a line layer), then run *Compare a GPS track with a route* with the track, the traced route and a tolerance. Read the log for the three numbers, then look at the drifting stretches on the map.

A person still decides whether a route is right. These tools find places to look.

## Test

```sh
node scripts/build-plugin.mjs test       # pure-Python tests of the maths and the kinds, no QGIS needed
node scripts/qgis.mjs plugin-test        # runs both algorithms inside QGIS with no network
```

The second test builds a track from a real route (nudged about 30 feet, with a 600 foot detour), checks the detour shows as a drifting stretch, and runs the places tool on a saved map answer.

## Rules it keeps

- Map data is OpenStreetMap's (Open Database License) and is credited in the plugin's description.
- Places are leads, not facts: volunteer-edited, no hours, a place may have closed.
- Only a box (four numbers) around the route is sent to the map service.
- Feet and miles only.

The plugin keeps its own copy of the kinds of place (plain Python, no shared code with the web page and phone project). `tests/plugin-kinds.test.mjs` fails if its kinds, order, labels or groups ever differ from `lib/nearby-places.mjs`.
