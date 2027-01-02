// The snapshot of a tree that keeps the model (data/edition.json, data/regions/**). The tree's own
// build makes the files a phone fetches (region data, slimmed routes, drive times, closures, the
// regions list, route cards); each screen is then composed from them as site/app.mjs composes it,
// with the tree's own modules. `model` reads the data (the model files, the traced routes, the drive
// times and the closures) from another folder, the test fixture, and nothing of those from the tree.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FILES, PAGE_TODAY, STAMP, TODAYS, TODAY_MINUTES, gateWindow, reduceDay, reduceRow, seasonsFor } from "./vocabulary.mjs";

// The site files scripts/build-site.mjs hands the build; the ones a tree lacks are left out.
const SITE_FILES = ["index.html", "address.js", "theme.js", "app.css", "app.mjs", "map.mjs", "admin.mjs", "sw.js", "manifest.webmanifest", "icon.svg", "_headers"];

// Older trees count every row on the About page.
function aboutCountsOld(rows) {
  const counts = { total: rows.length };
  for (const k of ["confirmed", "expected"]) counts[k] = rows.filter((r) => r.status === k).length;
  return counts;
}

const firstPoint = (coords) => (typeof coords[0] === "number" ? coords : firstPoint(coords[0]));

// A tree that sends a source by its place in the list (lib/route-code.mjs) gets its ids back, from the repo's own list.
function named(data, sources) {
  if (!Array.isArray(data?.sources)) return data;
  const key = (s) => `${s.kind} ${s.url} ${s.name}`;
  const ids = new Map(Object.entries(sources).map(([id, s]) => [key(s), id]).reverse());
  const names = data.sources.map((s) => ids.get(key(s)));
  return { ...JSON.parse(JSON.stringify(data, (k, v) => (k === "sources" && typeof v[0] === "number" ? v.map((n) => names[n]) : v))), sources: Object.fromEntries(data.sources.map((s, n) => [names[n], s])) };
}

// Returns Map<path, JSON value or text>: every file and field the vocabulary names.
export async function snapshotFiles({ repo, model, flags: mode = "none" }) {
  const mod = (name) => import(pathToFileURL(join(repo, "lib", name)).href);
  const [vm, viewModule, regionsLib, along, links, ics, build, occ, files, flagsLib] = await Promise.all(
    ["view-model.mjs", "views.mjs", "regions.mjs", "along.mjs", "links.mjs", "ics.mjs", "build-site.mjs", "occurrences.mjs", "data-files.mjs", "flags.mjs"].map(mod));
  // The legend words are in lib/map-legend.mjs in a tree that has split them out of lib/map-data.mjs, and in map-data.mjs before.
  const legendLib = await mod(existsSync(join(repo, "lib", "map-legend.mjs")) ? "map-legend.mjs" : "map-data.mjs");
  const read = (...p) => readFileSync(join(repo, ...p), "utf8");
  const has = (...p) => existsSync(join(repo, ...p));
  // The live screens are in their own module in newer trees; an older tree has them in views.mjs.
  const views = { ...viewModule, ...(has("lib", "live-views.mjs") ? await mod("live-views.mjs") : {}) };
  // The About page's privacy line is the tree's own generated one; an older tree has none.
  const wire = has("lib", "wire.mjs") ? await mod("wire.mjs") : null;
  const dataRoot = model ?? repo;
  const dataRead = (...p) => readFileSync(join(dataRoot, ...p), "utf8");
  const dataHas = (...p) => existsSync(join(dataRoot, ...p));
  const all = files.flat(files.readModel(dataRoot));
  const routeFeatures = {};
  const routesDir = join(dataRoot, "data", "routes");
  for (const f of (existsSync(routesDir) ? readdirSync(routesDir) : []).filter((n) => n.endsWith(".geojson")).sort()) {
    routeFeatures[f.slice(0, -".geojson".length)] = JSON.parse(dataRead("data", "routes", f));
  }
  // The page's flags as the run asks: every one off (the default), every one on, or a list of names.
  // A name this tree does not have is ignored, and a tree with no flag list has none, so a change that
  // deletes a flag compares empty when both sides run with that flag on: pass --flags all (or its name).
  const flagNames = has("data", "flags.json") ? flagsLib.readFlagList(JSON.parse(read("data", "flags.json"))) : [];
  const flags = flagsLib.resolveFlags(flagNames, mode === "all" || mode === "none" ? mode : String(mode).split(",").map((s) => s.trim()).filter((n) => flagNames.includes(n)).join(",") || "none");
  const seasons = seasonsFor(all.events.flatMap(occ.seasonsOf));
  if (seasons.length === 0) throw new Error("no season is written in the model");
  // Every season is drawn, so the build is from the first: a later one leaves past runs off the phone's copy.
  const plan = build.planBuild({
    siteFiles: Object.fromEntries(SITE_FILES.filter((n) => has("site", n)).map((n) => [n, read("site", n)])),
    libFiles: Object.fromEntries([...build.BROWSER_LIBS, ...(build.ADMIN_LIBS ?? [])].map((n) => [n, read("lib", n)])),
    model: all, routeFeatures, edition: all.edition, builtIso: `${seasons[0]}-01-01${STAMP.slice(10)}`, flags,
    driveTimes: dataHas("data", "drive-times.json") ? JSON.parse(dataRead("data", "drive-times.json")) : undefined,
    closures: dataHas("data", "closures.json") ? JSON.parse(dataRead("data", "closures.json")) : undefined,
  });
  const fetched = (path) => (plan.files.has(path) ? JSON.parse(plan.files.get(path)) : null);
  const routeCode = has("lib", "route-code.mjs") ? await mod("route-code.mjs") : null;
  const config = fetched("data/edition.json");
  const facts = fetched("facts.json");
  const buildInfo = { ...fetched("build.json"), built: STAMP };
  const list = fetched("data/regions.json");

  const [newest, next] = seasons.slice(-2);
  const out = new Map();
  const put = (path, value) => {
    if (out.has(path)) throw new Error(`${path} would be written twice`);
    out.set(path, value);
  };

  put(FILES.index(), { season: list.season, ...(list.states ? { states: list.states } : {}), regions: list.regions, index: list.index ?? fetched("data/index.json").index });
  const pickable = regionsLib.pickable(list.regions);
  put(FILES.regions(), views.regionsView({ regions: pickable, states: list.states ?? [], current: null, config }));
  const current = Object.fromEntries(TODAYS.map((t) => [t, {}]));

  for (const region of pickable) {
    const dir = `data/r/${region.id}/`;
    const data = named(routeCode?.decodeEvents ? routeCode.decodeEvents(fetched(`${dir}events.json`)) : fetched(`${dir}events.json`), all.sources);
    // A tree that writes its lines as strings (lib/route-code.mjs) has the page decode them on load.
    const routes = routeCode ? routeCode.decodeRoutes(fetched(`${dir}routes.json`)) : fetched(`${dir}routes.json`);
    const written = fetched(`${dir}drive-times.json`);
    const drive = routeCode?.decodeDrive ? routeCode.decodeDrive(written) : written;
    const closures = fetched(`${dir}closures.json`);
    const rowsOf = (season, today) => vm.paradeRows(data, season, today);
    // Trees from before the run states have no not-rolling list and no rolling-only helpers.
    const notRollingOf = (season) => vm.notRolling?.(data, season) ?? [];
    const nextOf = (rows) => (vm.nextParade ? vm.nextParade(rows, 1) : rows.find((r) => r.daysAway > 0) ?? null);
    const filters = { city: null, tags: [], showPast: false };

    for (const today of TODAYS) current[today][region.id] = occ.currentSeason(data.events, today);

    for (const season of seasons) {
      for (const today of TODAYS) {
        const rows = rowsOf(season, today);
        put(FILES.rows(region.id, season, today), rows.map(reduceRow));
        put(FILES.list(region.id, season, today), views.listView({
          rows: vm.filterRows(rows, filters), all: rows, cities: vm.cityList(rows), tags: vm.tagList(rows), filters,
          year: season, config, filtersOpen: false, title: region.title, otherRegions: pickable.length > 1, notRolling: notRollingOf(season),
        }));
      }
    }

    // The day page with the pair shown before anyone chooses.
    for (const season of [newest, next]) {
      const rows = rowsOf(season, PAGE_TODAY);
      for (const date of [...new Set(rows.map((r) => r.date))].sort()) {
        const day = vm.dayInfo(rows, date);
        const chosen = vm.defaultPair(day);
        const pair = chosen ? views.pairBlock({ day, pair: chosen.map((r) => r.id), result: vm.doubleHeader(chosen[0], chosen[1], drive) }) : "";
        put(FILES.day(region.id, date), reduceDay(day));
        put(FILES.dayPage(region.id, date), views.dayView({ day, config, pairBlock: pair }));
      }
    }

    for (const today of TODAYS) {
      const rows = rowsOf(occ.currentSeason(data.events, today), today);
      for (const minutes of TODAY_MINUTES) {
        put(FILES.today(region.id, today, minutes), views.todayView({ day: vm.dayInfo(rows, today), nowMinutes: minutes, next: nextOf(rows) }));
      }
    }

    for (const season of seasons) {
      const rows = rowsOf(season, PAGE_TODAY);
      for (const row of firstOfEach(rows)) {
        put(FILES.parade(row.id, season), paradePage({ vm, views, legendLib, config, data, routes, closures, rows, row, season }));
        // The page offers the single download only for a run with a day to add.
        if (!ics.canDownload || ics.canDownload(row)) put(FILES.ics(row.id, season), ics.paradeIcs(row, config, { stamp: STAMP }));
      }
      // A series not rolling this season keeps its page, which says why.
      for (const row of notRollingOf(season)) put(FILES.parade(row.id, season), paradePage({ vm, views, legendLib, config, data, routes, closures, rows, row, season }));
      put(FILES.seasonIcs(region.id, season), ics.seasonIcs(rows, config, { stamp: STAMP }));
      put(FILES.firstTime(region.id, season), views.firstTimerView({ posted: vm.postedByCity(data, season), year: season }));
      const counts = vm.aboutCounts ? vm.aboutCounts(rows) : aboutCountsOld(rows);
      put(FILES.about(region.id, season), views.aboutView({
        config, build: buildInfo, counts, year: season, about: config.about, regionCounts: facts?.bySeason?.[season] ?? vm.factRows?.(facts, season, list.regions) ?? undefined,
        region: regionsLib.regionById(list.regions, region.id), regions: pickable, states: list.states ?? [],
        privacy: wire ? wire.privacyLine({ botCheck: Boolean(config.turnstileSiteKey) }) : undefined,
      }));
    }

    // The route card and window sign pages, for the newest season; the sign stands at the route's start.
    for (const row of firstOfEach(rowsOf(newest, PAGE_TODAY))) {
      const f = routes[row.routeGroup];
      if (!f) continue;
      put(FILES.card(row.id), views.cardView({ row, config }));
      const [lon, lat] = firstPoint(f.geometry.coordinates);
      const { spot } = links.parseHash(links.signHash(row.id, lat, lon));
      const p = f.properties;
      put(FILES.sign(row.id), views.signView({ row, config, spot, door: along.doorText(along.alongRoute(f.geometry.coordinates, p.legs, spot), p.legs, p.directionKnown) }));
    }
  }
  put(FILES.current(), current);

  for (const path of [...plan.files.keys()].filter((p) => p.startsWith("card/"))) put(FILES.svg(path.slice(5, -4)), plan.files.get(path));

  // The backend's gate, on the full model: the newest season and the next, day by day; older
  // seasons at their written dates.
  const byId = [...all.events].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const season of seasons) {
    const asked = (e) => (season === newest || season === next ? gateWindow(season) : [...new Set(occ.writtenRuns(e, season).map((r) => r.date).filter(Boolean))]);
    put(FILES.gate(season), Object.fromEntries(byId.map((e) => [e.id, asked(e).filter((d) => occ.acceptsOn(e, d) !== null)])));
  }
  return out;
}

// A series with two runs in a season has two rows; the page opens the first, by date.
function firstOfEach(rows) {
  const seen = new Set();
  return rows.filter((r) => !seen.has(r.id) && seen.add(r.id));
}

// The parade page as the page draws it: the map shown, no spot in the address, nothing kept on the
// phone and no answer from the backend yet.
function paradePage({ vm, views, legendLib, config, data, routes, closures, rows, row, season }) {
  const feature = routes[row.routeGroup] ?? null;
  const withMap = feature !== null;
  const parking = vm.parkingInfo(data, row, season, closures);
  const canSee = row.rolling !== false && row.date === PAGE_TODAY;
  const crowdOn = Boolean(config.live) && canSee;
  return views.paradeView({
    row, routeInfo: vm.routeInfo(row, feature, season, { hasMap: withMap, parking }), config, spot: undefined,
    mapLegend: withMap ? (legendLib.mapWords ?? legendLib.mapLegend)(feature) : null,
    parking, rules: vm.rulesInfo(data, row, season), hasRings: withMap,
    krewe: vm.kreweCardInfo(data, row, season), places: vm.placesInfo(data, row, season),
    dayOthers: vm.othersOnDay ? vm.othersOnDay(rows, row) : (vm.dayCounts(rows)[row.date] ?? 1) - 1,
    sightings: feature ? views.sightingsView({ items: [], canSee, note: "", crowdNote: "", shared: crowdOn }) : "",
    parkLive: feature && crowdOn ? views.parkingLive({ canReport: true, spots: [], note: "" }) : "",
  });
}
