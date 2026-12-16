// Turns the data files into GeoJSON layers for QGIS (authoring time only; the page never reads these).
// Pure functions: scripts/qgis-export.mjs reads the files and writes the layers, and qgis/*.py load them.
//   regions: one box per region, from its region.json
//   routes:  one line per traced route group, with the parades that follow it
//   parades: one point per parade, at its town, with its date for a season
// Coordinates are [longitude, latitude]. Map data: (c) OpenStreetMap contributors.
import { runs } from "./occurrences.mjs";

const collection = (features) => ({ type: "FeatureCollection", features });

// A region's box [south, west, north, east] as a closed ring.
export function regionLayer(regions) {
  return collection(
    Object.values(regions)
      .filter((r) => Array.isArray(r.bbox))
      .map((r) => {
        const [s, w, n, e] = r.bbox;
        return {
          type: "Feature",
          properties: { id: r.id, name: r.name, slug: r.slug ?? null, counties: r.counties.join(", "), places: r.places.length },
          geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
        };
      }),
  );
}

// The point [lon, lat] of a series: its town, or null when the town has no coordinates.
export const townPoint = (series, towns) => towns?.[series.place] ?? null;

// `routeFiles` are parsed data/routes/*.geojson (one Feature each). Each gets the region whose
// box holds its middle, and the series that name its group, as seen in `season`.
export function routeLayer(routeFiles, events, regionOf, season) {
  const bySeries = new Map();
  for (const e of events) {
    const g = e.route?.group;
    if (g) bySeries.set(g, [...(bySeries.get(g) ?? []), e]);
  }
  return collection(
    routeFiles.map((f) => {
      const p = f.properties;
      const users = bySeries.get(p.group) ?? [];
      return {
        type: "Feature",
        properties: {
          group: p.group, town: p.town, region: regionOf(f.geometry.coordinates), year: p.year, review: p.review,
          directionKnown: p.directionKnown, miles: p.lengthMiles, legs: (p.legs ?? []).length,
          parades: users.map((e) => e.name).join("; "), season,
        },
        geometry: f.geometry,
      };
    }),
  );
}

// A parade's times for a view: `time` is only a time a page posted for that season (a Reported or Confirmed run that has one);
// `usualTime` is the usual start from past seasons. An Expected parade has no posted time: its slot's time is the usual one.
export function timesOf(run, series) {
  if (!run || run.evidence === "expected") return { time: null, usualTime: run?.time ?? series.usualTime ?? null };
  return { time: run.time ?? null, usualTime: series.usualTime ?? null };
}

// One point per series that has a town on the map. `season` picks the run: a written one, else the slot's.
// `time` is only a time a page posted for that season. `usualTime` is the usual start from past seasons, kept apart so a view
// can say "usually" and never show last season's time as this season's.
export function paradeLayer(events, towns, season, routeStarts = {}) {
  const features = [];
  for (const e of events) {
    // A parade with a traced route sits at the start of that route, so the dots spread out along the streets
    // instead of stacking on one town point. One without a traced route stays at its town.
    const at = routeStarts[e.route?.group] ?? townPoint(e, towns);
    if (!at) continue;
    const run = runs(e, season)[0];
    features.push({
      type: "Feature",
      properties: {
        id: e.id, name: e.name, place: e.place, region: e.region, counties: e.counties.join(", "),
        date: run?.date ?? null, ...timesOf(run, e), evidence: run?.evidence ?? "expected",
        state: run?.state ?? null, tags: e.tags.join(","), routeStatus: e.route.status, group: e.route.group,
        atRouteStart: Boolean(routeStarts[e.route?.group]),
      },
      geometry: { type: "Point", coordinates: at },
    });
  }
  return collection(features);
}

// Checks on one traced route that do not need a map: the problems as sentences, empty when none.
// `box` is the route group's own bbox from route-defs.json, `region` its region (or null).
export function routeProblems(feature, def, region) {
  const out = [];
  const p = feature.properties;
  const c = feature.geometry.coordinates;
  if (feature.geometry.type !== "LineString" || c.length < 2) return [`${p.group}: not a single line`];
  if (p.lengthMiles < 0.1 || p.lengthMiles > 10) out.push(`${p.group}: ${p.lengthMiles} miles is outside 0.1 to 10`);
  if (def?.bbox) {
    const [s, w, n, e] = def.bbox;
    const out_ = c.filter(([lon, lat]) => lat < s || lat > n || lon < w || lon > e).length;
    if (out_) out.push(`${p.group}: ${out_} points outside the route's own box`);
  }
  if (region?.bbox) {
    const [s, w, n, e] = region.bbox;
    const [lon, lat] = c[Math.floor(c.length / 2)];
    if (lat < s || lat > n || lon < w || lon > e) out.push(`${p.group}: the middle of the line is outside region ${region.id}`);
  }
  const gaps = c.slice(1).filter((q, i) => Math.abs(q[0] - c[i][0]) + Math.abs(q[1] - c[i][1]) > 0.01).length;
  if (gaps) out.push(`${p.group}: ${gaps} jumps of more than about half a mile between points`);
  return out;
}

// The first point of every traced route, by group, for placing parades at the start of their route.
export const routeStartsOf = (routeFiles) =>
  Object.fromEntries(routeFiles.map((f) => [f.properties.group, f.geometry.coordinates[0]]));

// One line per parade that has a traced route: the route's line with the parade's name, date, time and how sure
// the date is, so a tap on the line says which parade it is. Parades that share a route share its line.
export function paradeRouteLayer(events, routeFiles, season) {
  const byGroup = Object.fromEntries(routeFiles.map((f) => [f.properties.group, f]));
  const features = [];
  for (const e of events) {
    const f = byGroup[e.route?.group];
    if (!f) continue;
    const run = runs(e, season)[0];
    features.push({
      type: "Feature",
      properties: {
        id: e.id, name: e.name, place: e.place, date: run?.date ?? null, ...timesOf(run, e),
        evidence: run?.evidence ?? "expected", group: e.route.group, miles: f.properties.lengthMiles,
        review: f.properties.review, directionKnown: f.properties.directionKnown,
      },
      geometry: f.geometry,
    });
  }
  return collection(features);
}
