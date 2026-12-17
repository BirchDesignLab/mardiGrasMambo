import { runs, routeFor } from "./occurrences.mjs";
import { sideOfRoute, insideBoxedIn } from "./boxed-in.mjs";
import { distanceWords } from "./distance-words.mjs";
import { formatDate, formatTime } from "./view-model.mjs";
import { esc, band, badge, bigDate, backLink } from "./views.mjs";
import { pageUrl } from "./links.mjs";
import { eventsIcs } from "./ics.mjs";

const cleanSpot = (value) => {
  if (!value || typeof value.name !== "string" || !Number.isFinite(value.lat) || !Number.isFinite(value.lon)) return null;
  if (value.lat < -90 || value.lat > 90 || value.lon < -180 || value.lon > 180) return null;
  const name = value.name.trim().slice(0, 24).trim();
  if (!name) return null;
  return { name, lat: Number(value.lat.toFixed(4)), lon: Number(value.lon.toFixed(4)) };
};

export function readSpots(saved) {
  if (!Array.isArray(saved)) return [];
  return saved.map(cleanSpot).filter(Boolean).slice(0, 3);
}

export function addSpot(saved, spot) {
  const spots = readSpots(saved);
  const clean = cleanSpot(spot);
  return clean && spots.length < 3 && !spots.some((item) => item.name.trim().toLowerCase() === clean.name.trim().toLowerCase()) ? [...spots, clean] : spots;
}

export function removeSpot(saved, name) {
  return readSpots(saved).filter((spot) => spot.name !== name);
}

export function renameSpot(saved, oldName, name) {
  const spots = readSpots(saved);
  const clean = cleanSpot({ ...spots.find((spot) => spot.name === oldName), name });
  if (!clean || spots.some((spot) => spot.name !== oldName && spot.name.trim().toLowerCase() === clean.name.trim().toLowerCase())) return spots;
  return spots.map((spot) => spot.name === oldName ? clean : spot);
}

const linesOf = (route) => {
  const geometry = route?.geometry;
  if (geometry?.type === "LineString") return [geometry.coordinates];
  if (geometry?.type === "MultiLineString") return geometry.coordinates;
  return [];
};

function routeDistance(route, position) {
  const lines = linesOf(route);
  let best = { metres: Infinity, line: null };
  for (const line of lines) {
    if (!Array.isArray(line) || line.length < 2) continue;
    const result = sideOfRoute(line, [position.lon, position.lat]);
    if (result.metres < best.metres) best = { metres: result.metres < 0.01 ? 0 : result.metres, line };
  }
  return best;
}

const noticeLines = (info, kind) => (info?.groups ?? []).filter((group) => group.kind === kind).flatMap((group) => group.items ?? []).map((item) => ({
  timeText: item.timeText ?? null,
  text: item.text,
  season: String(item.lastSeasonYear ?? info.year),
  reported: Boolean(item.reported),
  sources: item.sourceLinks ?? [],
  checked: item.checkedText ?? null,
}));

function within(region, spot) {
  const box = region?.box;
  return Array.isArray(box) && box.length === 4 && spot.lon >= box[0] && spot.lon <= box[2] && spot.lat >= box[1] && spot.lat <= box[3];
}

export function blockSeason({ spot, events = [], routes = {}, regions = [], noticesFor = () => null, season, radius = 200, today = "", showPast = false }) {
  const position = cleanSpot({ name: spot?.name ?? "Spot", lat: spot?.lat, lon: spot?.lon });
  const held = (regions ?? []).find((region) => within(region, position ?? spot ?? {}));
  const localRegions = new Set(events.map((event) => event.region));
  if (!held) return { rows: [], noLine: [], outside: { none: true } };
  if (!localRegions.has(held.id)) return { rows: [], noLine: [], outside: { region: held.id } };
  if (!position) return { rows: [], noLine: [], outside: null };

  const occurrences = [];
  const lineEvents = [];
  for (const series of events) {
    const routeRef = routeFor(series, season);
    const route = routeRef?.group ? routes[routeRef.group] : null;
    const nearest = routeDistance(route, position);
    const candidates = runs(series, season).map((run) => ({ run, date: run.date ?? run.movedFrom })).filter(({ run, date }) => run.state !== "not-held" && date);
    if (!route || !nearest.line) {
      if (candidates.length) lineEvents.push({ series, routeRef });
      continue;
    }
    for (const { run, date } of candidates) {
      if (nearest.metres > radius || (!showPast && today && date < today)) continue;
      const info = noticesFor(series, season) ?? {};
      const timeIsUsual = run.computed ? series.usualTime != null
        : run.time === null && run.evidence === "confirmed" && series.usualTime != null && run.state !== "postponed";
      const time = timeIsUsual ? series.usualTime : run.time ?? null;
      const boxed = route.properties?.boxedIn;
      const boxedIn = boxed == null ? null : (boxed.streets?.length
        ? insideBoxedIn(boxed.streets, nearest.line, [position.lon, position.lat])
        : false);
      occurrences.push({
        key: run.key,
        seriesId: series.id,
        name: series.name,
        place: series.place,
        date,
        time,
        timeLabel: `${formatTime(time)}${timeIsUsual ? " (usual time)" : ""}`,
        timeIsUsual,
        evidence: run.evidence,
        state: run.state,
        movedFrom: run.movedFrom,
        metres: nearest.metres,
        onRoute: nearest.metres <= 25,
        boxedIn,
        review: route.properties?.review ?? "unreviewed",
        closures: noticeLines(info, "closure"),
        tows: noticeLines(info, "tow"),
        sources: run.sources ?? [],
        checked: run.checked ?? null,
        route: routeRef,
        region: series.region,
        id: series.id,
      });
    }
  }
  occurrences.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99:99").localeCompare(b.time ?? "99:99") || a.key.localeCompare(b.key));
  const places = new Set(occurrences.map((row) => row.place));
  const noLine = lineEvents.filter(({ series }) => places.has(series.place)).map(({ series, routeRef }) => ({
    id: series.id, name: series.name, place: series.place, status: routeRef?.status ?? "no-line", region: series.region,
  }));
  return { rows: occurrences, noLine, outside: null };
}

const sourceLine = (sources = [], checked) => `${sources.map((source) => `${source.name}: ${source.url}`).join("; ")}${checked ? `${sources.length ? ". " : ""}Checked ${checked}.` : ""}`;
const sourceMarkup = (sources = [], checked) => `${sources.map((source) => `<a href="${esc(source.url)}" rel="noopener">${esc(source.name)}</a>`).join(", ")}${checked ? `${sources.length ? ". " : ""}Checked ${esc(checked)}.` : ""}`;

export function blockView(model) {
  const spots = readSpots(model.spots);
  const rows = model.result?.rows ?? [];
  const grouped = new Map();
  for (const row of rows) grouped.set(row.date, [...(grouped.get(row.date) ?? []), row]);
  const dates = [...grouped.keys()].sort();
  const sections = dates.map((date) => `<section class="block-date">${bigDate(date, { year: true })}<ol class="rows">${grouped.get(date).map((row) => {
    const distance = row.onRoute ? "On the route" : `${distanceWords(row.metres)} from your spot (straight line)`;
    const notices = [...row.closures.map((item) => `<li>${item.timeText ? `Streets close at ${esc(item.timeText)}. ` : ""}${esc(item.text)} ${sourceMarkup(item.sources, item.checked)}<p>No reopening time is published.</p></li>`), ...row.tows.map((item) => `<li>${esc(item.text)} ${sourceMarkup(item.sources, item.checked)}</li>`)];
    const earlier = [...row.closures, ...row.tows].filter((item) => item.season !== String(model.season)).map((item) => `<p>From the ${esc(item.season)} season, not yet published for ${esc(model.season)}</p>`).join("");
    const review = row.review === "unreviewed" ? `<p>Not yet checked by someone who knows the route.</p>` : "";
    const boxed = row.boxedIn === true ? `<p>Inside streets the route boxes in</p>` : row.boxedIn === null ? `<p>Boxed-in streets are not worked out for this route. This list rests on distance and what the city posts.</p>` : "";
    const evidenceLabel = row.evidence === "expected" ? "Expected" : row.evidence === "reported" ? "Reported" : "Confirmed";
    const status = row.state === "cancelled" ? "Cancelled" : row.state === "postponed" ? "Postponed" : row.state === "moved" ? "Moved" : evidenceLabel;
    const badgeStatus = ["cancelled", "postponed", "moved"].includes(row.state) ? row.state : row.evidence;
    const sourceLinks = row.sources?.map((id) => model.sources?.[id]).filter(Boolean) ?? [];
    const source = sourceLinks.length || row.checked
      ? sourceMarkup(sourceLinks, row.checked ? formatDate(row.checked) : null)
      : row.evidence === "expected" ? "Expected from the usual slot. Not yet published."
        : "Source or checked date not available.";
    const link = pageUrl(model.config, row.seriesId);
    return `<li class="block-row"><strong>${esc(row.name)}</strong> ${badge({ status: badgeStatus, statusLabel: status })}<p>${evidenceLabel} date</p>${row.movedFrom ? `<p>Moved from ${esc(formatDate(row.movedFrom))}</p>` : ""}<p>${esc(row.timeLabel)}</p><p>${esc(distance)}</p>${boxed}${review}${earlier}<p>${source}</p>${notices.length ? `<ul>${notices.join("")}</ul>` : ""}<p><a href="${esc(link)}">Parade page</a></p><p>Check the source on the day.</p></li>`;
  }).join("")}</ol></section>`).join("\n");
  const spotsHtml = spots.map((spot) => `<li>${esc(spot.name)} <button type="button" data-rename="${esc(spot.name)}">Rename</button> <button type="button" data-remove="${esc(spot.name)}">Remove</button></li>`).join("");
  const outside = model.result?.outside?.none ? `<p>No parade region covers this spot.</p>` : model.result?.outside?.region ? `<p>This spot is in ${esc(model.regions?.find((r) => r.id === model.result.outside.region)?.name ?? model.result.outside.region)}. Pick <a href="#/regions">that region</a> to see its parades.</p>` : "";
  const noLinePlaces = [...new Set((model.result?.noLine ?? []).map((item) => item.place))];
  const noLine = noLinePlaces.length ? `<p>These parades in ${esc(noLinePlaces.join(", "))} have no drawn route yet, so this page cannot tell whether they pass your spot:</p><ul>${model.result.noLine.map((item) => `<li><a href="${esc(pageUrl(model.config, item.id))}">${esc(item.name)}</a></li>`).join("")}</ul>` : "";
  const editor = model.editor ? `<form data-form="spot-name"><label>Name this spot <input name="spotName" maxlength="24" value="${esc(model.editor.name)}" required></label><button type="submit">Save</button></form>` : "";
  const downloads = spots.map((spot) => `<button type="button" data-calendar="${esc(spot.name)}">Add these dates to my calendar</button>`).join("");
  const selector = spots.length > 1 ? `<label>Show dates for <select data-active-spot>${spots.map((spot) => `<option value="${esc(spot.name)}"${spot.name === model.spot?.name ? " selected" : ""}>${esc(spot.name)}</option>`).join("")}</select></label>` : "";
  return `${band("Your block's season", { back: backLink("#/", "Back to all parades") })}<section><h2>Your spots</h2><ul>${spotsHtml}</ul><button type="button" data-save-position>Save where I am now</button>${selector}${editor}<label>Straight-line distance from the route's line <select data-radius><option value="100"${model.radius === 100 ? " selected" : ""}>About 300 feet</option><option value="200"${model.radius === 200 ? " selected" : ""}>About 650 feet</option><option value="400"${model.radius === 400 ? " selected" : ""}>About 1,300 feet</option></select></label><label><input type="checkbox" data-show-past${model.showPast ? " checked" : ""}> Show earlier dates</label></section>${outside}${noLine}${sections}${downloads}<p>Worked out on this phone. Your spots never leave it.</p><p>Check the source on the day.</p>`;
}

const spotHash = (value) => {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0").slice(0, 8);
};

export function blockIcs(model, spotName, config, { stamp }) {
  const spot = readSpots(model.spots).find((candidate) => candidate.name === spotName);
  const suffix = spotHash(spot ? `${spot.lat},${spot.lon}` : spotName);
  const items = (model.result?.rows ?? []).map((row) => {
    const summary = `${row.state === "cancelled" ? "Cancelled: " : row.state === "postponed" ? "Postponed: " : row.evidence === "expected" ? "Expected: " : ""}Parade near ${spotName}: ${row.name}`;
    const runSources = (row.sources ?? []).map((id) => model.sources?.[id]).filter(Boolean);
    const checked = row.checked ? formatDate(row.checked) : null;
    const description = [row.evidence === "expected" ? "Expected date." : row.evidence === "reported" ? "Reported date." : "Confirmed date.", sourceLine(runSources, checked) || (row.evidence === "expected" ? "No source or checked date has been published for this expected date." : "Source or checked date not available."), row.timeIsUsual ? "Time not published. The usual start time is shown." : "", row.onRoute ? "On the route" : `${distanceWords(row.metres)} from your spot (straight line)`, ...row.closures.map((n) => `${n.text} ${sourceLine(n.sources, n.checked)}`), ...row.tows.map((n) => `${n.text} ${sourceLine(n.sources, n.checked)}`), row.review === "unreviewed" ? "Not yet checked by someone who knows the route." : "", row.movedFrom ? `Moved from ${formatDate(row.movedFrom)}` : "", "Check the source on the day."].filter(Boolean);
    return {
      uid: `${row.key}.${suffix}.block@mambo`, date: row.date, time: row.time, summary, description,
      location: row.place ?? "", status: row.state === "cancelled" || row.state === "postponed" ? "CANCELLED" : null, url: pageUrl(config, row.seriesId),
    };
  });
  return eventsIcs(items, config, { stamp });
}
