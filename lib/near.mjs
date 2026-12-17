import { plane, nearestOnSegment } from "./boxed-in.mjs";
import { paradeRows, formatDate } from "./view-model.mjs";
import { distanceWords } from "./distance-words.mjs";
import { band, esc, badge } from "./views.mjs";
import { pageUrl } from "./links.mjs";
import { routeFor } from "./occurrences.mjs";

function distanceToLine(feature, spot) {
  const geometry = feature?.geometry;
  const lines = geometry?.type === "MultiLineString" ? geometry.coordinates : [geometry?.coordinates];
  if (!Array.isArray(lines)) return null;
  const p = plane(spot.lon, spot.lat);
  let best = Infinity;
  for (const coords of lines) {
    if (!Array.isArray(coords) || coords.length < 2) continue;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i];
      best = Math.min(best, nearestOnSegment(0, 0, p.x(a[0]), p.y(a[1]), p.x(b[0]), p.y(b[1])).d);
    }
  }
  return Number.isFinite(best) ? best : null;
}

function sourceLinks(event, data) {
  return (event.sources ?? []).filter((id) => data.sources?.[id]).map((id) => ({ name: data.sources[id].name, url: data.sources[id].url }));
}

function eventRows(events, from, to, sources) {
  const years = new Set();
  for (let year = Number(from.slice(0, 4)) - 1; year <= Number(to.slice(0, 4)) + 1; year++) years.add(String(year));
  const data = { events, sources };
  return [...years].flatMap((season) => paradeRows(data, season, from))
    .filter((row) => row.date >= from && row.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99:99").localeCompare(b.time ?? "99:99") || a.name.localeCompare(b.name));
}

// The nearby list uses the same occurrence and date wording as the parade list.
export function nearHere({ spot, from, to, walk = 10, events = [], routes = {}, sources = {} }) {
  const limit = Number(walk) * 80;
  const byDate = new Map();
  const noLine = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  for (const row of eventRows(events, from, to, sources)) {
    const event = byId.get(row.id);
    if (!event) continue;
    const route = routeFor(event, row.season);
    const feature = route?.group ? routes[route.group] : null;
    const base = {
      ...row,
      statusLabel: row.statusLabel,
      sourceLinks: sourceLinks({ sources: row.sources }, { sources }),
      checkedText: row.checkedText,
      routeStatus: route?.status ?? null,
    };
    if (!feature) {
      noLine.push({ ...base, label: row.statusLabel, reason: "No drawn route yet." });
      continue;
    }
    const metres = distanceToLine(feature, spot);
    if (metres === null || metres > limit) continue;
    const p = feature.properties ?? {};
    const street = p.start?.street;
    const startStreet = street && p.legs?.some((leg) => leg.along === street) ? street : null;
    const item = {
      ...base,
      metres: Math.round(metres),
      distanceText: `${distanceWords(metres)} (straight line)`,
      startStreet,
      review: p.review ?? "unreviewed",
    };
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(item);
  }
  return {
    groups: [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, rows]) => ({ date, dateText: formatDate(date), rows })),
    noLine: noLine.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)),
    from, to, walk: Number(walk),
  };
}

export function walkWords(walk) {
  return `within about ${Number(walk)} minutes on foot (an estimate: a straight line at an easy pace, real streets take longer)`;
}

export function nearCardModel({ from, to, walk = 10, address = "", asOf }) {
  return {
    title: `Parades near here, ${formatDate(from)} to ${formatDate(to)}`,
    walkWords: walkWords(walk),
    address,
    reminder: "Check the source on the day.",
    asOf: `List as of ${formatDate(asOf)}`,
  };
}

function nextWeekend(today) {
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  // The coming Friday; on a Friday, today.
  const offset = (5 - day + 7) % 7;
  const from = new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.parse(`${from}T00:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

export function nearMakeView(state) {
  const weekend = nextWeekend(state.today);
  return `<section class="near-make">${band("A link for your guests", { back: "#/" })}
<button type="button" data-action="near-location">Use where I am now</button>
<p data-near-position aria-live="polite"></p>
<form data-form="near-make">
<label>From <input name="startDate" type="date" value="${esc(weekend.from)}" required></label>
<label>To <input name="endDate" type="date" value="${esc(weekend.to)}" required></label>
<label>Walk <select name="walk"><option value="5">5 minutes</option><option value="10" selected>10 minutes</option><option value="15">15 minutes</option></select></label>
</form>
<div data-near-result><p>Use where I am now to make a link.</p></div>
<p>Made on this phone. The spot stays in the link after the #, which no server sees.</p></section>`;
}

function sourcesAndCheck(row) {
  const sources = row.sourceLinks?.length
    ? `Source: ${row.sourceLinks.map((s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.name)}</a>`).join(", ")}.`
    : "Source not published yet.";
  const checked = row.checkedText ? `Checked ${esc(row.checkedText)}.` : "Checked date not published yet.";
  return `<p class="credit">${sources} ${checked}</p>`;
}

function nearRow(row, config) {
  const stateLine = row.stateLine ? `<span class="sub state-line">${esc(row.stateLine)}</span>` : "";
  const stateWord = row.stateWord ? `<span class="t-none">${esc(row.stateWord)}</span>` : `<strong>${esc(row.timeText)}</strong>`;
  const routeLine = `<p class="credit">${esc(row.distanceText)}${row.startStreet ? `; starts on ${esc(row.startStreet)}` : ""}</p>`;
  const review = row.review === "unreviewed" ? `<p class="note">Not yet checked by someone who knows the route.</p>` : "";
  return `<li><a href="${esc(pageUrl(config, row.id))}"><span class="when">${stateWord}</span><span class="what"><span class="name">${esc(row.name)}</span><span class="sub">${badge(row)}</span>${stateLine}</span></a>${routeLine}${sourcesAndCheck(row)}${review}</li>`;
}

function noLineList(rows) {
  if (!rows.length) return "";
  return `<h2>No drawn route yet</h2><ul>${rows.map((r) => `<li><strong>${esc(r.name)}</strong> - ${esc(r.dateText)}, ${esc(r.timeText)}. ${esc(r.label)}. ${sourcesAndCheck(r)}</li>`).join("")}</ul>`;
}

export function nearView(model) {
  const groups = model.groups.map((group) => `<section><h2>${esc(group.dateText)}</h2><ol class="parades">${group.rows.map((row) => nearRow(row, model.config)).join("")}</ol></section>`).join("");
  const noRows = model.groups.length === 0 && model.noLine.length === 0
    ? `<p>No parade passes within about ${esc(model.walk)} minutes of this spot between ${esc(formatDate(model.from))} and ${esc(formatDate(model.to))}.</p>` : "";
  return `<section class="near-list">${band("Parades near here", { back: "#/near" })}
<p>${esc(formatDate(model.from))} to ${esc(formatDate(model.to))}, ${esc(walkWords(model.walk))}.</p>
${groups}${noLineList(model.noLine)}${noRows}
<p>Parades get moved and rained out. Check the source on the day.</p></section>`;
}
