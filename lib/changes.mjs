import { projector } from "./card.mjs";
import { isRolling, routeFor, runs, seasonsOf, slotDate } from "./occurrences.mjs";
import { regionPath } from "./regions.mjs";
import { esc } from "./views.mjs";
import { formatDate, shownStatus, STATUS } from "./view-model.mjs";

function line(feature) {
  const { year, lengthMiles, legs, review, boxedIn } = feature.properties;
  const { type, coordinates } = feature.geometry;
  return { year, lengthMiles, legs, review, boxedIn: !!boxedIn?.streets?.length,
    lines: type === "MultiLineString" ? coordinates : [coordinates] };
}

const streets = (line) => new Set(line.legs.map(leg => leg.along).filter(Boolean));

export function routeChanges({ routes, history = {}, season, events = [] }) {
  const result = { routes: [], notKept: 0 };
  for (const [group, feature] of Object.entries(routes)) {
    const old = history[group]?.[Number(season) - 1];
    if (!old) {
      result.notKept++;
      continue;
    }
    if (String(feature.properties.year) !== String(season) ||
        JSON.stringify(old.geometry) === JSON.stringify(feature.geometry)) continue;
    const before = line(old);
    const after = line(feature);
    const from = streets(before);
    const to = streets(after);
    const series = events.filter(e => routeFor(e, season)?.group === group).map(e => e.id);
    result.routes.push({ group, series, before, after,
      streetsAdded: [...to].filter(s => !from.has(s)),
      streetsDropped: [...from].filter(s => !to.has(s)),
      lengthChange: Number((after.lengthMiles - before.lengthMiles).toFixed(3)) });
  }
  return result;
}

export function dateChanges({ events, season }) {
  const dates = [], newSeries = [], notRolling = [];
  for (const event of events) {
    const { id, name, place, retired } = event;
    if (retired && String(retired.since) === String(season)) {
      notRolling.push({ seriesId: id, name, place, ...retired, state: "retired" });
      continue;
    }
    const first = seasonsOf(event)[0] === String(season);
    for (const run of runs(event, season)) {
      if (run.computed) continue;
      const row = { name, place, ...run };
      if (run.state === "not-held") {
        notRolling.push(row);
        continue;
      }
      const usual = slotDate(event, season);
      if (run.date !== usual || run.state !== "scheduled") dates.push({ ...row, usual });
      if (first && isRolling(run)) newSeries.push(row);
    }
  }
  return { dates, newSeries, notRolling };
}

export function changeWords({ before, after, streetsAdded, streetsDropped, lengthChange }) {
  const words = [];
  if (streetsAdded.length) words.push(`The new line runs along ${streetsAdded.join(", ")}.`);
  if (streetsDropped.length) words.push(`Only the earlier line shows ${streetsDropped.join(", ")}.`);
  const miles = Math.abs(lengthChange);
  if (miles) words.push(`${miles} ${miles === 1 ? "mile" : "miles"} ${lengthChange > 0 ? "longer" : "shorter"}.`);
  if (!words.length) words.push("The lines differ on the map.");
  if ([before, after].some(l => l.review === "unreviewed")) words.push("Not yet checked by someone who knows the route.");
  return words.join(" ");
}

export function changePicture({ before, after }) {
  const project = projector([...before.lines, ...after.lines].flat(), { x: 12, y: 12, w: 576, h: 320 });
  const draw = (line, style) => line.lines.map(coords =>
    `<polyline points="${coords.map(project).join(" ")}" fill="none" ${style}/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 370" width="100%" role="img" aria-label="Earlier route dashed, new route solid">
<rect width="600" height="370" fill="#fdfcff"/>
${draw(before, 'stroke="#4e4566" stroke-width="9" stroke-dasharray="12 8"')}
${draw(after, 'stroke="#6a1b9a" stroke-width="5"')}
<text x="12" y="360" fill="#4e4566" font-size="22">Map data © OpenStreetMap contributors</text></svg>`;
}

function credit(row, sources) {
  const links = row.sources.map(id => sources[id]).filter(Boolean)
    .map(s => `<a href="${esc(s.url)}">${esc(s.name)}</a>`);
  const checked = row.checked ? "Checked " + formatDate(row.checked) : "No check recorded";
  return `${links.join(", ") || "No published source"}. ${checked}.`;
}

function dateItem(row, sources) {
  const state = { moved: "Moved", cancelled: "Canceled", postponed: "Postponed",
    "not-held": "Not held", retired: "Retired" }[row.state];
  const label = STATUS[shownStatus(row.evidence)]?.label;
  const details = [state, row.date && [label, formatDate(row.date)].filter(Boolean).join(" for "),
    row.movedFrom && "Originally " + formatDate(row.movedFrom),
    row.usual && row.date && row.usual !== row.date && "Expected from the usual slot on " + formatDate(row.usual)];
  return `<li class="notice-item"><a href="/p/${esc(row.seriesId)}/">${esc(row.name)}</a>, ${esc(row.place)}
<p><strong>${details.filter(Boolean).join(". ")}</strong></p><p>${credit(row, sources)}</p></li>`;
}

function routeItem(change, events, sources) {
  const { before, after, group, series } = change;
  const members = events.filter(e => series.includes(e.id));
  const names = members.map(e => `<a href="/p/${esc(e.id)}/">${esc(e.name)}</a>`);
  const lines = [before, after].map(line => {
    const facts = members.filter(e => routeFor(e, line.year)?.group === group)
      .flatMap(e => runs(e, line.year)).filter(r => r.sources.length);
    const refs = [...new Set(facts.map(r => credit(r, sources)))];
    return `<p>${line === before ? "Dashed" : "Solid"} line, ${esc(line.year)}. ${refs.length ? "Season sources: " + refs.join(" ") : "No season source listed."}</p>`;
  });
  return `<li class="notice-item"><h3>${names.join(", ") || esc(group)}</h3>
<p>${esc(changeWords(change))}</p>${lines.join("")}${changePicture(change)}
${after.boxedIn ? "" : "<p>Boxed-in streets have not been calculated for this line.</p>"}</li>`;
}

function section(title, items, note = "") {
  return `<h2>${title}</h2>${note}${items.length ? `<ul>${items.join("")}</ul>` : "<p>Nothing found.</p>"}`;
}

export function changesFiles({ regions, events, routes, sources = {}, history, season }) {
  const files = {};
  for (const region of Object.values(regions ?? {})) {
    const local = events.filter(e => e.region === region.id);
    const groups = new Set(local.map(e => routeFor(e, season)?.group));
    const lines = Object.fromEntries(Object.entries(routes).filter(([id]) => groups.has(id)));
    const comparison = routeChanges({ routes: lines, events: local, history, season });
    const n = comparison.notKept;
    const missing = n ? `<p>No earlier line kept for ${n} ${n === 1 ? "route" : "routes"}. Without last year's line, we can't tell what changed. Comparisons start with lines kept from the 2027 season.</p>` : "";
    const { dates, newSeries, notRolling } = dateChanges({ events: local, season });
    const title = `What changed for the ${esc(season)} season in ${esc(region.name)}`;
    const item = row => dateItem(row, sources);
    files[`changes/${regionPath(region)}/index.html`] = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="${"../".repeat(regionPath(region).split("/").length + 1)}app.css"></head>
<body><main id="app"><article><header class="band"><h1>${title}</h1>
<p class="sub">Check the source on the day.</p></header>
<p><a href="/${esc(regionPath(region))}/">${esc(region.name)} parades</a></p>
${section("Routes that moved", comparison.routes.map(c => routeItem(c, local, sources)), missing)}
${section("Dates off their usual day", dates.map(item), dates.length ? "<p>Includes moves, cancellations and postponements.</p>" : "")}
${section("New this season", newSeries.map(item), newSeries.length ? "<p>First listed here this season. Some parades have rolled before.</p>" : "")}
${section("Not rolling this season", notRolling.map(item))}
</article></main></body></html>`;
  }
  return files;
}
