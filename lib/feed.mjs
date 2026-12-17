import { isDeepStrictEqual } from "node:util";
import { isIso } from "./calendars/dates.mjs";
import { feedSchema } from "./feed-schema.mjs";
import { validate } from "./schema-check.mjs";
import { seasonIcs } from "./ics.mjs";
import { absolute, feedUrl, pagePath, pageUrl, regionUrl } from "./links.mjs";
import { routeFor, runs, seasonOf, today } from "./occurrences.mjs";
import { regionData, regionRoutes } from "./region-split.mjs";
import { regionPath } from "./regions.mjs";
import { slimRoutes } from "./slim-routes.mjs";
import { paradeRows } from "./view-model.mjs";
import { PRIMARY_SOURCE_KINDS } from "./notices.mjs";

const root = "feed/v1/";
const regionFiles = { events: "events.json", routes: "routes.geojson", closures: "closures.geojson", calendar: "season.ics" };

function header(config, generated) {
  const source = config.about?.source?.url ?? "https://github.com/BirchDesignLab/mardiGrasMambo";
  return {
    feed: "v1", generated,
    attribution: `${config.name}, ${config.origin}. Route lines and drawn closures (c) OpenStreetMap contributors.`,
    license: { name: "Open Database License (ODbL) 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" },
    source, docs: source + "/blob/main/docs/feed.md",
  };
}

function sources(data, ids) {
  return ids.map((id) => {
    const { name, url } = data.sources[id];
    return { name, url };
  });
}

function regionSchedule(data, day) {
  // In December the Carnival year has advanced, but the civil year has not.
  const byCalendar = new Map();
  for (const { calendar } of data.events) {
    if (byCalendar.has(calendar)) continue;
    const first = seasonOf(day, calendar);
    byCalendar.set(calendar, [first, String(Number(first) + 1)]);
  }
  const seasons = [...new Set([...byCalendar.values()].flat())].sort();
  const rows = seasons.flatMap((season) => {
    const events = data.events.filter((e) => byCalendar.get(e.calendar).includes(season));
    return paradeRows({ ...data, events }, season, day);
  });
  return { published: seasons, byCalendar, rows };
}

function publicEvents(data, config, routes, schedule) {
  // Rows supply usual times, but only the raw runs preserve undated states.
  const rows = new Map(schedule.rows.map((row) => [row.key, row]));
  return data.events.map((series) => {
    const { id, was, kind, shape, name, place, counties, organiser, tags, retired } = series;
    const seasons = schedule.byCalendar.get(series.calendar);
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
    const primary = n.sources.some((id) => PRIMARY_SOURCE_KINDS.includes(data.sources[id].kind));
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

// The build's publicInputs applies the same visibility rules to pages, previews and feeds.
export function feedFiles({ data, config, routes, closures, built }) {
  if (!config.origin) return {};
  const day = today(config.timeZone, Date.parse(built));
  const common = header(config, built);
  const files = {};
  function write(path, body, replacer) {
    files[`feed/v1/${path}`] = JSON.stringify({ ...common, ...body }, replacer) + "\n";
  }
  const regions = [];
  for (const r of Object.values(data.regions)) {
    const { id, slug, name } = r;
    const local = regionData(data, id);
    if (!local.events.length) continue;
    const schedule = regionSchedule(local, day);
    const links = Object.fromEntries(Object.entries(regionFiles).map(([key, file]) => [key, feedUrl(config, `${id}/${file}`)]));
    const page = regionUrl(config, regionPath(r));
    regions.push({ id, slug, ...(r.state ? { state: r.state } : {}), name, timeZone: config.timeZone, page, ...links });
    const groups = slimRoutes(regionRoutes(routes, local.events));
    write(`${id}/events.json`, { region: { id, name }, seasons: schedule.published, events: publicEvents(local, config, groups, schedule) });
    const slim = (k, v) => k === "defHash" ? undefined : typeof v === "number" ? Math.round(v * 1e5) / 1e5 : v;
    write(`${id}/routes.geojson`, { type: "FeatureCollection", features: routeFeatures(groups) }, slim);
    write(`${id}/closures.geojson`, { type: "FeatureCollection", features: closureFeatures(local, closures) });
    // The calendar is plain text, not JSON: a phone or program subscribes to it by address.
    files[`${root}${id}/season.ics`] = seasonIcs(schedule.rows, config, {
      stamp: built, page, source: links.calendar, title: `${config.shortName ?? config.name}: ${name}`,
      description: `${common.attribution} Licensed under the ${common.license.name}, ${common.license.url}. Dates move: check the source on the day.`,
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

function validCalendar(text, page, source) {
  if (typeof text !== "string" || !text.endsWith("END:VCALENDAR\r\n")) return false;
  const header = text.replace(/\r\n /g, "").split(/\r\nBEGIN:/, 1)[0].split("\r\n");
  return header[0] === "BEGIN:VCALENDAR" && header.includes("VERSION:2.0")
    && header.includes("URL:" + page) && header.includes("SOURCE;VALUE=URI:" + source);
}

export function checkFeed(files) {
  const problems = [];
  const config = builtEdition(files);
  if ([...files.keys()].some((path) => path.startsWith(root))) {
    for (const where of [root + "regions.json", root + "schema.json"]) {
      if (!files.has(where)) problems.push({ where, problem: "missing feed file" });
    }
  }
  for (const [where, body] of files) {
    if (!where.startsWith(root) || !where.endsWith("json")) continue;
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
    // Check the combined header and body strictly here. Subscribers can ignore new fields.
    const bodyRule = feedSchema.$defs[kind];
    const errors = validate({
      $defs: feedSchema.$defs, type: "object",
      properties: { ...feedSchema.properties, ...bodyRule.properties },
      required: [...feedSchema.required, ...bodyRule.required],
    }, file, { strict: kind !== "schema" });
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
      for (const region of file.regions) {
        // The page address is the region's path: its state's slug, then its own.
        const base = absolute(config, "");
        const path = typeof region.page === "string" && region.page.startsWith(base) ? region.page.slice(base.length) : "";
        if (/^(?:[a-z][a-z0-9-]*\/)?[a-z][a-z0-9-]*\/$/.test(path) && path.endsWith(region.slug + "/")) page(region.page, path);
        else add(`expected page ${base}<state>/${region.slug}/`);
        for (const [key, filename] of Object.entries(regionFiles)) {
          const path = root + region.id + "/" + filename;
          const url = absolute(config, path);
          if (region[key] !== url) add(`expected ${key} URL ${url}`);
          if (!files.has(path)) add(`missing feed file ${path}`);
          else if (key === "calendar" && !validCalendar(files.get(path), region.page, url)) {
            problems.push({ where: path, problem: "invalid season calendar or subscription links" });
          }
        }
      }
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
      const { feed, generated, attribution, license, source, docs, ...schema } = file;
      if (!isDeepStrictEqual(schema, feedSchema)) add("published schema differs from the feed contract");
    }
  }
  return problems;
}
