# Build constraints research

Checked: 11-23-26. Findings come from WebFetch/WebSearch summaries of the cited pages (summaries are by a small model; quotes are as returned).

## 1. Map data, tiles, offline basemap

- OSM tile policy: "Offline use is not permitted on tile.openstreetmap.org"; bulk download = any pre-emptive fetching beyond tiles a user is viewing; attribution must be clearly visible (typically bottom-right). https://operations.osmfoundation.org/policies/tiles/ -> Cannot pre-cache OSM tiles. Do not use tile.openstreetmap.org.
- OSM data is ODbL; must credit OpenStreetMap and indicate ODbL (link to copyright page). Exact string not fixed on the page; OSMF Attribution Guidelines linked from it hold details. https://www.openstreetmap.org/copyright (Common practice "© OpenStreetMap contributors" is from memory, see Not verified.)
- Protomaps basemap: distributed as ODbL Produced Work, OSM attribution required; full planet ~120 GB (zoom 0-15); use `pmtiles extract` with `--bbox=minlon,minlat,maxlon,maxlat` or `--region=geo.json`, `--maxzoom` to shrink (each zoom level roughly doubles size); copy to own storage, do not hotlink. https://docs.protomaps.com/basemaps/downloads , https://docs.protomaps.com/pmtiles/cli
- Regional (3-county) extract size: not found; see Not verified.
- OpenFreeMap terms: offline downloads at most 3,000 tiles or 50 MB each; max 4 parallel requests; unique User-Agent; automated collection otherwise prohibited; larger needs email. Attribution/self-hosting not addressed on page. https://openfreemap.org/tos/ -> Weak fit for a shipped offline file; runtime tile use online is the intended case.
- MapLibre GL JS: BSD-3-Clause. https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt
- Leaflet: BSD-2-Clause. https://github.com/Leaflet/Leaflet/blob/main/LICENSE
- Combination that is legal and free: Protomaps/OSM-derived PMTiles extract (ODbL Produced Work, attribution shown) self-hosted as a static file + MapLibre GL JS (BSD) + pmtiles JS protocol; cached by service worker. Hosting size limits in section 4.

## 2. Cutting route-tracing work

- geojson.io: about page 404 (https://geojson.io/about.html); no routing/snap feature verified. Draw/edit only (from memory).
- OSRM demo server: "restricted to reasonable, non-commercial use-cases", at most 1 request/sec, no uptime guarantee; sponsored by FOSSGIS. https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server -> OK for authoring-time use (a few dozen routes at 1/s).
- Valhalla public instance (FOSSGIS, valhalla.openstreetmap.de): fair-usage policy modeled on OSRM/Nominatim; rate limits; asks apps to send X-Client-Id. Page lists Map matching (Meili) but the demo server's trace_route support was not confirmed. https://valhalla.github.io/valhalla/ (map-matching API page returned only a redirect).
- openrouteservice: plans page redirects to https://account.heigit.org/info/plans; fetched text did not include numeric limits (page says per-day and per-minute limits for directions, matrix, snap). Numbers not verified.
- Overpass API (overpass-api.de): under 10,000 queries/day, 1 GB/day, 10 min processing/day; for regular use divide by 100; identify with User-Agent/Referer; no parallel scripts; 429/406 -> wait 30 s; server often overloaded. https://wiki.openstreetmap.org/wiki/Overpass_API -> Fine for authoring-time street-geometry pulls, cache results.
- Another free source of street geometry: Census TIGER/Line All Roads per county on data.gov https://catalog.data.gov/dataset/tiger-line-shapefile-current-county-harrison-county-ms-all-roads ; MDOT centerlines at MARIS https://maris.mississippi.edu/METAdata/METAdata_Transportation/MS_MDOTLRM_Nov25_meta.html (centerline licence not checked).
- Best authoring-time approach (my inference): list ordered waypoints (intersections) per parade, run a one-time script against OSRM demo (or self-run OSRM/Valhalla locally on a Geofabrik extract, no limits) to produce GeoJSON, then eyeball/fix; commit output. Nothing at runtime.

## 3. Open data on the Coast

- Coast Transit Authority publishes GTFS: page "CTA GTFS Data" https://coasttransit.com/about-cta/about-cta-2/ , file https://coasttransit.com/wp-content/uploads/2026/03/CTA_MS_GTFS-1.zip . No licence or terms stated on page. Transitland lists feed f-coast~transit~ms~us, version 20260316, service period 2023-10-01 to 2026-09-30 (so calendar may be expired) https://www.transit.land/feeds/f-coast~transit~ms~us (from search snippet). Note GTFS is bus routes, not parade routes; CTA also posts parade-related PDFs, e.g. https://coasttransit.com/wp-content/uploads/2024/01/Biloxi-Childrens-Walking-Parade-2024.pdf
- Harrison/Jackson/Hancock county, Biloxi, Gulfport, Ocean Springs, Pascagoula, Bay St. Louis ArcGIS Hub: a search found none (not proof none exists). Search result https://services7.arcgis.com/YQoQOxGbfm5KFwwS/ArcGIS/rest/services/Web_AccessToResources_WFL1/FeatureServer/28 is a "Coast Transit Authority Routes" layer (owner unverified).
- Biloxi publishes parade route maps as PDFs and traffic/closure posts, e.g. https://biloxi.ms.us/wp-content/uploads/2026/02/Mardi-Gras-route-maps-Feb-2026-updated.pdf , https://biloxi.ms.us/your-guide-to-the-parades-and-traffic/ ; not machine-readable (not opened beyond search listing). Opened 11-23-26: the guide page is a 2022 article; the 2026 closure times are in the route-maps file.
- MDOT: no closure data feed found. MDOT PATH https://path.mdot.ms.gov/ is a viewer; statewide centerlines at MARIS https://maris.mississippi.edu/HTML/DATA/Transportation.html (static geometry).

## 4. Free hosting

- GitHub Pages: published site max 1 GB; soft 100 GB/month bandwidth; soft 10 builds/hour (not for custom Actions workflow); deploy timeout 10 min. https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- GitHub repo files: warn at 50 MiB, block at 100 MiB; browser upload 25 MiB. https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github
- Cloudflare Pages free: 20,000 files per site; 25 MiB max per asset; 100 custom domains per project; bandwidth not stated on page. https://developers.cloudflare.com/pages/platform/limits/
- Verdict: a 10-50 MB PMTiles is fine on GitHub Pages (under 100 MiB). On Cloudflare Pages it is a problem above 25 MiB (would need R2 or splitting into <25 MiB pieces, e.g. per-county files).

## 5. Weather, tides, sunset

- api.weather.gov: free for any purpose, no fee, no key now (key may replace User-Agent later); User-Agent required; rate limit not public (retry after ~5 s); forecast and hourly cover 7 days. https://www.weather.gov/documentation/services-web-api
- CORS: docs page does not mention it; not verified (discussion page 404).
- NOAA CO-OPS API: predictions product, intervals h/1/5/6/10/15/30/60/hilo, json/xml/csv, up to 1 year for non-hilo, 10 years hilo; page does not mention CORS or key; optional application parameter. https://api.tidesandcurrents.noaa.gov/api/prod/
- Tide predictions are harmonic, so authoring-time precomputed files for the season are feasible (inference).
- Sunset calculation without API: not searched; known NOAA/SunCalc algorithm (from memory, unverified).

## 6. Offline web app facts

- Safari ITP: script-writable storage (IndexedDB, LocalStorage, SessionStorage, service worker registrations and caches) deleted after 7 days of Safari use without user interaction on the site; home-screen web apps are exempt and track own use; deletion there would be "a serious bug". https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ (consistent with MDN)
- Quotas: Chrome origin up to 60% of disk, evicts LRU origins under pressure unless persist() granted; Safari (macOS 14 / iOS 17+) ~60% of disk per origin in browser apps, earlier versions 1 GiB with prompt. https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- Geolocation: secure context (HTTPS) required; page does not state offline behaviour, only that GPS is an example source. https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API (offline fix: not verified)
- Web Share: caniuse shows iOS Safari support from 12.2; file sharing reportedly iOS 15 (forum, unverified); Web Share Target not supported on iOS. https://caniuse.com/web-share , https://bugs.webkit.org/show_bug.cgi?id=194593
- .ics download on iOS Safari: not verified.
- Web push on iOS: only for home-screen web apps (manifest display standalone/fullscreen), iOS/iPadOS 16.4+, permission requested from user tap; goes via Apple Push service (*.push.apple.com). https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ Whether a server is needed: page does not say; web push generally needs a sender server (from memory, unverified). Implication: avoid push; use in-page time-based reminders or .ics.

## 7. Parade pace

- One New Orleans guide: average float about 2.5 mph; ~70-75 parades, 134 total miles; Gasparilla 4.5 miles, 100+ floats. https://www.neworleansonline.com/tools/infographics/mardi-gras-2015.html (search summary only; page not opened)
- Biloxi 2011 Fat Tuesday route: 2.7 miles. https://biloxi.ms.us/mardi-gras-route-tale-of-the-tape-and-the-barricades-and-more/ . A TV report (undated) says GCCA parade 2.8 miles, https://www.wxxv25.com/?p=107368 (snippet only).
- Krewe of Neptune route described by streets only: Main St, Beach Blvd, MLK Blvd, Howard Ave, Porter Ave, Beach Blvd. https://biloxi.ms.us/?p=48344 (snippet). No miles.
- Typical delay behaviour: no source found. Gulfport/Ocean Springs lengths: not found.

## 8. Free live-position backends (limits as published)

- Cloudflare Workers free: 100,000 requests/day; 10 ms CPU per request; 50 subrequests. https://developers.cloudflare.com/workers/platform/limits/
- Workers KV free: 100,000 reads/day, 1,000 writes/day (a position every 10 s from one phone is 8,640 writes/day, over limit by 8x). https://developers.cloudflare.com/kv/platform/pricing/
- Durable Objects free (SQLite-backed): 100,000 requests/day; 13,000 GB-s/day; 5M rows read, 100,000 rows written/day; 5 GB; WebSocket open = 1 request, incoming messages 20:1, outgoing free; use Hibernation API. https://developers.cloudflare.com/durable-objects/platform/pricing/
- Firebase Spark: Realtime DB 100 concurrent connections, 1 GB stored, ~10 GB/month downloads (360 MB/day); Firestore 20K writes/day, 50K reads/day, 10 GiB/month egress. https://firebase.google.com/pricing
- Supabase free: 200 concurrent realtime connections, 2M realtime messages/month, 256 KB max message, 500 MB DB, projects paused after 1 week of inactivity, 2 active projects. https://supabase.com/pricing
- ntfy.sh: per-visitor burst 60 requests, replenish 1 per 5 s, 30 subscriptions per visitor (config defaults; ntfy.sh's own settings may differ), 4,096-byte messages. https://docs.ntfy.sh/config/#rate-limiting , https://docs.ntfy.sh/publish/ Browser subscribe/CORS not read.
- WebRTC with free signalling: not researched.
- Feasibility (inference): one position update every 15-30 s fits Durable Objects or Firebase free tiers easily. Cloudflare Workers/DO need an account but no payment is claimed on free plan.

## Not verified

- Exact OSM attribution string ("© OpenStreetMap contributors" widely used; not on fetched page).
- PMTiles size for Hancock+Harrison+Jackson extract (no figure found; try `pmtiles extract --bbox` at maxzoom 14/15 once and measure).
- openrouteservice numeric free limits; Valhalla demo trace_route support and limits.
- geojson.io snap-to-road ability (none known).
- api.weather.gov CORS; CO-OPS CORS/key; sunset algorithm source.
- Geolocation fix with no signal on iOS/Android; .ics handling on iOS Safari; whether web push needs a server of ours.
- Cloudflare Pages bandwidth; whether CTA GTFS licence permits reuse; whether a newer GTFS covers after 2026-09-30.
- Existence of county/city ArcGIS Hub portals or special-event layers (not found; not proven absent); MDOT closure feed (not found).
- Parade pace beyond one 2.5 mph float figure; delay behaviour; Gulfport and Ocean Springs route lengths; Neptune length.
- WebRTC / free signalling services.
- Licence of MDOT/MARIS and TIGER centerlines (TIGER is US federal, believed public domain; unverified).

## Pages that failed to load

- https://geojson.io/about.html (404)
- https://webkit.org/blog/14403/updates-to-storage-policy/ (502)
- https://github.com/openrouteservice/openrouteservice/blob/main/README.md (404)
- https://github.com/weather-gov/api/discussions/532 (404)
- https://blog.mapbox.com/ (403, irrelevant probe)
- https://valhalla.github.io/valhalla/api/map-matching/api-reference/ (redirect only)
- https://openrouteservice.org/plans/ -> https://account.heigit.org/info/plans loaded but without numeric limits; https://playground.heigit.org/ not fetched
- Result URLs seen only as search snippets (not opened): transit.land, biloxi.ms.us route-map PDF, wxxv25, neworleansonline infographic, caniuse.
