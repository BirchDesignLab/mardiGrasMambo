// The snapshot of a tree that still keeps data/parades.json. The tree's own build makes the files a
// phone fetches (region data, slimmed routes, drive times, closures, the regions list, route cards);
// each screen is then composed from them as site/app.mjs composes it, with the tree's own modules.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FILES, PAGE_TODAY, STAMP, TODAYS, TODAY_MINUTES, gateWindow, reduceDay, reduceRow, seasonsFor } from "./vocabulary.mjs";

// The site files scripts/build-site.mjs hands the build; the ones a tree lacks are left out.
const SITE_FILES = ["index.html", "theme.js", "app.css", "app.mjs", "map.mjs", "admin.mjs", "sw.js", "manifest.webmanifest", "icon.svg", "_headers"];

const firstPoint = (coords) => (typeof coords[0] === "number" ? coords : firstPoint(coords[0]));

// Returns Map<path, JSON value or text>: every file and field the vocabulary names.
export async function snapshotFiles({ repo, model }) {
  if (model !== undefined) throw new Error("--model is for the model adapter; this tree has no lib/occurrences.mjs");
  const mod = (name) => import(pathToFileURL(join(repo, "lib", name)).href);
  const [vm, views, regionsLib, mapData, along, links, ics, build, worker] = await Promise.all(
    ["view-model.mjs", "views.mjs", "regions.mjs", "map-data.mjs", "along.mjs", "links.mjs", "ics.mjs", "build-site.mjs", "worker-data.mjs"].map(mod));
  const read = (...p) => readFileSync(join(repo, ...p), "utf8");
  const has = (...p) => existsSync(join(repo, ...p));
  const parades = JSON.parse(read("data", "parades.json"));
  const site = JSON.parse(read("data", "site.json"));
  const routeFeatures = {};
  for (const f of readdirSync(join(repo, "data", "routes")).filter((n) => n.endsWith(".geojson")).sort()) {
    routeFeatures[f.slice(0, -".geojson".length)] = JSON.parse(read("data", "routes", f));
  }
  const plan = build.planBuild({
    siteFiles: Object.fromEntries(SITE_FILES.filter((n) => has("site", n)).map((n) => [n, read("site", n)])),
    libFiles: Object.fromEntries([...build.BROWSER_LIBS, ...(build.ADMIN_LIBS ?? [])].map((n) => [n, read("lib", n)])),
    parades, routeFeatures, siteConfig: site, builtIso: STAMP,
    driveTimes: has("data", "drive-times.json") ? JSON.parse(read("data", "drive-times.json")) : undefined,
    closures: has("data", "closures.json") ? JSON.parse(read("data", "closures.json")) : undefined,
  });
  const fetched = (path) => (plan.files.has(path) ? JSON.parse(plan.files.get(path)) : null);
  const config = fetched("data/site.json");
  const buildInfo = fetched("build.json");
  const list = fetched("data/regions.json");
  // In region id order, as the model keeps regions; the legacy file's own order is not kept.
  list.regions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const seasons = seasonsFor(parades.parades.flatMap((p) => Object.keys(p.years ?? {})));
  if (seasons.length === 0) throw new Error("no season is written in data/parades.json");
  const [newest, next] = seasons.slice(-2);
  const out = new Map();
  const put = (path, value) => {
    if (out.has(path)) throw new Error(`${path} would be written twice`);
    out.set(path, value);
  };

  put(FILES.index(), { season: String(list.year), regions: list.regions, index: list.index });
  const pickable = regionsLib.pickable(list.regions);
  put(FILES.regions(), views.regionsView({ regions: pickable, current: null, config }));
  const current = Object.fromEntries(TODAYS.map((t) => [t, {}]));

  for (const region of pickable) {
    const dir = `data/r/${region.id}/`;
    const data = fetched(`${dir}parades.json`);
    const routes = fetched(`${dir}routes.json`);
    const drive = fetched(`${dir}drive-times.json`);
    const closures = fetched(`${dir}closures.json`);
    const rowsOf = (season, today) => vm.paradeRows(data, Number(season), today);
    const filters = { city: null, tags: [], showPast: false };

    for (const today of TODAYS) current[today][region.id] = String(vm.currentSeasonYear(data, today));

    for (const season of seasons) {
      for (const today of TODAYS) {
        const rows = rowsOf(season, today);
        put(FILES.rows(region.id, season, today), rows.map(reduceRow));
        put(FILES.list(region.id, season, today), views.listView({
          rows: vm.filterRows(rows, filters), all: rows, cities: vm.cityList(rows), tags: vm.tagList(rows), filters,
          year: Number(season), config, filtersOpen: false, title: region.title, otherRegions: pickable.length > 1,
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
      const rows = rowsOf(vm.currentSeasonYear(data, today), today);
      for (const minutes of TODAY_MINUTES) {
        put(FILES.today(region.id, today, minutes), views.todayView({ day: vm.dayInfo(rows, today), nowMinutes: minutes, next: rows.find((r) => r.daysAway > 0) ?? null }));
      }
    }

    for (const season of seasons) {
      const year = Number(season);
      const rows = rowsOf(season, PAGE_TODAY);
      for (const row of rows) {
        put(FILES.parade(row.id, season), paradePage({ vm, views, mapData, config, data, routes, closures, rows, row, year }));
        put(FILES.ics(row.id, season), ics.paradeIcs(row, config, { stamp: STAMP }));
      }
      put(FILES.seasonIcs(region.id, season), ics.seasonIcs(rows, config, { stamp: STAMP }));
      put(FILES.firstTime(region.id, season), views.firstTimerView({ posted: vm.postedByCity(data, year), year }));
      const counts = { total: rows.length };
      for (const k of ["confirmed", "expected"]) counts[k] = rows.filter((r) => r.status === k).length;
      put(FILES.about(region.id, season), views.aboutView({ config, build: buildInfo, counts, year, region: regionsLib.regionById(list.regions, region.id), regions: pickable }));
    }

    // The route card and window sign pages, for the newest season; the sign stands at the route's start.
    for (const row of rowsOf(newest, PAGE_TODAY)) {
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

  // The backend's gate: the newest season and the next, day by day; older seasons at their written dates.
  const accepted = worker.buildWorkerData(parades, routeFeatures, site).parades;
  const ids = Object.keys(accepted).sort();
  const byId = new Map(parades.parades.map((p) => [p.id, p]));
  for (const season of seasons) {
    const asked = (p) => (season === newest || season === next ? gateWindow(season) : [p.years?.[season]?.date].filter(Boolean));
    put(FILES.gate(season), Object.fromEntries(ids.map((id) => [id, asked(byId.get(id)).filter((d) => accepted[id].includes(d))])));
  }
  return out;
}

// The parade page as the page draws it: the map shown, no spot in the address, nothing kept on the
// phone and no answer from the backend yet.
function paradePage({ vm, views, mapData, config, data, routes, closures, rows, row, year }) {
  const feature = routes[row.routeGroup] ?? null;
  const withMap = feature !== null;
  const parking = vm.parkingInfo(data, row, year, closures);
  const crowdOn = Boolean(config.live) && row.date === PAGE_TODAY;
  return views.paradeView({
    row, routeInfo: vm.routeInfo(row, feature, year, { hasMap: withMap, parking }), config, spot: undefined,
    mapLegend: withMap ? mapData.mapLegend(feature, { closures: parking.closures != null }) : null,
    parking, rules: vm.rulesInfo(data, row, year), hasRings: withMap,
    krewe: vm.kreweCardInfo(data, row, year), places: vm.placesInfo(data, row, year),
    dayOthers: (vm.dayCounts(rows)[row.date] ?? 1) - 1,
    sightings: feature ? views.sightingsView({ items: [], canSee: row.date === PAGE_TODAY, note: "", crowdNote: "", shared: crowdOn }) : "",
    parkLive: feature && crowdOn ? views.parkingLive({ canReport: true, spots: [], note: "" }) : "",
  });
}
