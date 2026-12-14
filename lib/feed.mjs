import { isDeepStrictEqual } from "node:util";
import { isIso } from "./calendars/dates.mjs";
import { feedSchema } from "./feed-schema.mjs";
import { validate } from "./schema-check.mjs";
import { seasonIcs } from "./ics.mjs";
import { makeOn } from "./flags.mjs";
import { absolute, feedUrl, pagePath, pageUrl, regionUrl } from "./links.mjs";
import { routeFor, runs, seasonOf } from "./occurrences.mjs";
import { regionData, regionRoutes } from "./region-split.mjs";
import { seasonRows } from "./season.mjs";
import { slimRoutes } from "./slim-routes.mjs";
import { paradeRows } from "./view-model.mjs";

const root = "feed/v1/";

function header(config, generated) {
  const source = config.about?.source?.url ?? "https://github.com/BirchDesignLab/mardiGrasMambo";
  return {
    feed: "v1", generated,
    attribution: `${config.name}, ${config.origin}. Route lines and drawn closures (c) OpenStreetMap contributors.`,
    licence: { name: "Open Database License (ODbL) 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" },
    source, docs: source + "/blob/main/docs/feed.md",
  };
}

function sources(data, ids) {
  return ids.map((id) => {
    const { name, url } = data.sources[id];
    return { name, url };
  });
}

function publicEvents(data, config, routes, seasons) {
  // Rows supply usual times, but only the raw runs preserve undated states.
  const rows = new Map(seasons.flatMap((s) => seasonRows(data, s)).map((row) => [row.key, row]));
  return data.events.map((series) => {
    const { id, was, kind, shape, name, place, counties, organiser, tags, retired } = series;
    const route = routeFor(series, seasons[0]);
    const occurrences = seasons.flatMap((season) => runs(series, season).map((o) => {
      const row = rows.get(o.key);
      return {
        key: o.key, season, date: o.date, time: row?.time ?? null, timeIsUsual: row?.timeIsUsual ?? false,
        evidence: o.evidence, state: o.state, movedFrom: o.movedFrom, sources: sources(data, o.sources), checked: o.checked,
      };
    }));
    return {
      id, was, kind, shape, name, place, counties,
      organiser: organiser ? { id: organiser, name: data.organisers[organiser].name } : null,
      tags, page: pageUrl(config, id),
      route: route?.group ? { group: route.group, status: route.status, review: routes[route.group]?.properties.review ?? null } : null,
      retired: retired ? { ...retired, sources: sources(data, retired.sources) } : null,
      occurrences,
    };
  });
}

function routeFeatures(routes) {
  return Object.entries(routes).map(([group, { geometry, properties }]) => {
    const { review, year, lengthMiles, legs } = properties;
    return {
      type: "Feature", geometry,
      properties: { group, review, year, lengthMiles, legs: legs.map(({ along, to, lengthMiles }) => ({ along, to, lengthMiles })) },
    };
  });
}

function closureFeatures(data, closures) {
  const features = [];
  for (const n of data.notices) {
    const drawing = closures?.closures?.[n.id];
    const geometries = [];
    if (drawing?.lines?.length) geometries.push({ type: "MultiLineString", coordinates: drawing.lines });
    if (drawing?.points?.length) geometries.push({ type: "MultiPoint", coordinates: drawing.points });
    if (!geometries.length) continue;
    const primary = n.sources.some((id) => ["organiser", "city", "transit"].includes(data.sources[id].kind));
    features.push({
      type: "Feature", geometry: geometries.length === 1 ? geometries[0] : { type: "GeometryCollection", geometries },
      properties: {
        notice: n.id, title: n.text, season: n.season, evidence: primary ? "confirmed" : "reported",
        sources: sources(data, n.sources), checked: n.checked,
      },
    });
  }
  return features;
}

export function feedFiles({ data, config, routes, closures, built, flags }) {
  if (!config.origin) return {};
  const on = makeOn(flags);
  const events = data.events.filter((e) => (e.kind === "parade" && e.calendar === "carnival") || on("events"));
  const season = seasonOf(built.slice(0, 10));
  const seasons = [season, String(Number(season) + 1)];
  const common = header(config, built);
  const files = {};
  function write(path, body, replacer) {
    files[`feed/v1/${path}`] = JSON.stringify({ ...common, ...body }, replacer) + "\n";
  }
  const regions = [];
  for (const { id, slug, name } of Object.values(data.regions)) {
    const local = regionData({ ...data, events }, id);
    if (!local.events.length) continue;
    const url = (file) => feedUrl(config, `${id}/${file}`);
    regions.push({
      id, slug, name, timeZone: config.timeZone, page: regionUrl(config, slug),
      events: url("events.json"), routes: url("routes.geojson"), closures: url("closures.geojson"), calendar: url("season.ics"),
    });
    const groups = slimRoutes(regionRoutes(routes, local.events));
    write(`${id}/events.json`, { region: { id, name }, seasons, events: publicEvents(local, config, groups, seasons) });
    const slim = (k, v) => k === "defHash" ? undefined : typeof v === "number" ? Math.round(v * 1e5) / 1e5 : v;
    write(`${id}/routes.geojson`, { type: "FeatureCollection", features: routeFeatures(groups) }, slim);
    write(`${id}/closures.geojson`, { type: "FeatureCollection", features: closureFeatures(local, closures) });
    // The calendar is plain text, not JSON: a phone or program subscribes to it by address.
    const rows = seasons.flatMap((s) => paradeRows(local, s, built.slice(0, 10)));
    files[`${root}${id}/season.ics`] = seasonIcs(rows, config, {
      stamp: built, title: `${config.shortName ?? config.name}: ${name}`,
      description: `${common.attribution} Licensed under the ${common.licence.name}, ${common.licence.url}. Dates move: check the source on the day.`,
    });
  }
  write("regions.json", { regions });
  write("schema.json", feedSchema);
  return files;
}

function builtEdition(files) {
  try {
    const config = JSON.parse(files.get("data/edition.json"));
    return typeof config?.origin === "string" ? config : null;
  } catch {
    return null;
  }
}

function validProvenance({ evidence, sources, checked }) {
  if (evidence === "expected") return sources.length === 0 && checked === null;
  return sources.length > 0 && checked !== null;
}

export function checkFeed(files) {
  const problems = [];
  const config = builtEdition(files);
  for (const [where, body] of files) {
    if (!where.startsWith("feed/v1/") || !where.endsWith("json")) continue;
    const add = (problem) => problems.push({ where, problem });
    let file;
    try {
      file = JSON.parse(body);
    } catch {
      add("invalid JSON");
      continue;
    }
    const name = where.split("/").at(-1);
    const kind = where === "feed/v1/regions.json" ? "regions"
      : where === "feed/v1/schema.json" ? "schema"
      : name === "events.json" ? "events"
      : ["routes.geojson", "closures.geojson"].includes(name) ? "collection" : null;
    if (!kind) {
      add("unexpected feed document");
      continue;
    }
    // The public schema accepts several documents. Each address requires one specific shape.
    const errors = validate({ ...feedSchema, $ref: "#/$defs/" + kind }, file);
    if (errors.length) {
      errors.forEach(add);
      continue;
    }
    // The frozen pattern checks the UTC shape. Check the actual day and clock here.
    const [hour, minute, second] = file.generated.slice(11, 19).split(":").map(Number);
    if (!isIso(file.generated.slice(0, 10)) || hour > 23 || minute > 59 || second > 59) {
      add("invalid generated timestamp");
    }
    function page(address, path) {
      const expected = absolute(config, path);
      if (!config?.origin) add("missing edition origin for page /" + path);
      else if (address !== expected) add(`expected page ${expected}`);
      if (!files.has(path + "index.html")) add(`missing page ${path}index.html`);
    }
    if (kind === "regions") {
      for (const region of file.regions) page(region.page, region.slug + "/");
    } else if (kind === "events") {
      if (where !== `feed/v1/${file.region.id}/events.json`) add("wrong region for this path");
      for (const event of file.events) {
        page(event.page, pagePath(event.id));
        if (event.retired && !validProvenance(event.retired)) add(`invalid retirement provenance for ${event.id}`);
        for (const run of event.occurrences) {
          if (!validProvenance(run)) add(`invalid ${run.evidence} provenance for ${event.id} in ${run.season}`);
        }
      }
    } else if (kind === "collection") {
      const key = name === "routes.geojson" ? "group" : "notice";
      for (const { properties } of file.features) {
        if (!properties[key]) add(`expected ${key} on every feature`);
        else if (key === "notice" && !validProvenance(properties)) add(`invalid provenance for ${properties.notice}`);
      }
    } else {
      const { feed, generated, attribution, licence, source, docs, ...schema } = file;
      if (!isDeepStrictEqual(schema, feedSchema)) add("published schema differs from the feed contract");
    }
  }
  return problems;
}
