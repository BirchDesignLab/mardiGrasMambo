import { chartSvg, fit } from "./chart.mjs";
import { traced, routeSteps } from "./passes.mjs";
import {burst, glitter, symbols, crown, emblem, charm, streetArt, showpiece, necklace, brassStreet, porch, festoon} from "./art.mjs";
// Screens as HTML text. Pure: data in, a fragment out. Every value goes through esc().
// Icons are drawn by the stylesheet from each element's class or data-action, so the markup
// stays plain words.
import { STATUS, TAG_LABELS, formatDate, seasonGlance, nextParade } from "./view-model.mjs";
import { canDownload } from "./ics.mjs";
import { stateHash, slug, townsHash, townHash, meetHash, programHash, posterHash, paradeHash, dayHash, cardHash, pageUrl, spotUrl, correctionsLink, fixHash, regionHash, savedHash } from "./links.mjs";
import { regionGroups, regionPath, regionSpan, stateBySlug } from "./regions.mjs";
import { listDate, sizeText, bytesToFetch, regionPacks } from "./offline.mjs";
import { qrSvg } from "./qr.mjs";
import { statusParts } from "./status.mjs";
import { SHOW_AGE_AFTER_DAYS } from "./stale.mjs";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
const OSM_CREDIT = `Map data: &copy; <a href="${OSM_COPYRIGHT}" rel="noopener">OpenStreetMap</a> contributors`;
// The two web fonts, credited to their projects; each specimen page names the designers.
const TYPE_CREDIT = `Type: <a href="https://fonts.google.com/specimen/Hepta+Slab" rel="noopener">Hepta Slab</a> by the Hepta Slab Project Authors and <a href="https://fonts.google.com/specimen/Archivo" rel="noopener">Archivo</a> by the Archivo Project Authors, under the <a href="https://openfontlicense.org/" rel="noopener">SIL Open Font License</a>`;

export const link = (l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.name)}</a>`;
const paradeLink = (r) => `<a href="${esc(paradeHash(r.id))}">${esc(r.name)}</a>`;
export const timeWithUsual = (r) => `${esc(r.timeText)}${r.timeIsUsual ? " (usual time)" : ""}`;
export const badge = (r) => `<span class="status status-${esc(r.status)}">${esc(r.statusLabel)}</span>`;
const FAT_TAG = `<span class="ft-tag">Fat Tuesday</span>`;

// The time as a short column. Only a time published for the season is set in the heavy type
// (strong); a time that is not published is plain, with words that say what it is: "2:00 pm" over
// "usual time", or "Time not published" over "historically 1:00 pm".
function timeCell(r) {
  const revised = statusOf(r)?.word || r.stateWord;
  if (revised) return `<span class="t-none">${esc(revised)}</span>${r.time && !r.timeIsUsual ? ` <s>${esc(r.timeText)}</s>` : ""}`;
  if (r.state==="moved") return "Moved · " + timeWithUsual(r);
  if (typeof r.time !== "string") {
    return r.historicTimeText
      ? `<small>Time not published</small><span class="t-plain">historically ${esc(r.historicTimeText)}</span>`
      : `<span class="t-none">Time not published</span>`;
  }
  return r.timeIsUsual ? `<span class="t-plain">${esc(r.timeText)}</span> <small>usual time</small>` : `<strong>${esc(r.timeText)}</strong>`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const atNoon = (iso) => new Date(`${iso}T12:00:00Z`);

// A date set large: the weekday in full, then "Feb 6" as the big line. Decoration for sighted
// readers; the same date is always in words nearby for screen readers.
export function bigDate(iso, { lead = "", year = false } = {}) {
  const d = atNoon(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = WEEKDAYS[d.getUTCDay()];
  return `<span class="big-date" aria-hidden="true"><span class="dow">${esc(lead ? `${lead}, ${day}` : day)}</span><span class="md">${esc(`${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`)}</span>${year ? `<span class="yr">${esc(d.getUTCFullYear())}</span>` : ""}</span>`;
}

export const BEADS = `<div class="beads" aria-hidden="true"></div>`;
export const backLink = (href, label) => `<p class="back"><a href="${esc(href)}">${esc(label)}</a></p>`;
const eventBack = backLink("#/", "Back to all events");
const eventNote = "Check the source on the day of the event.";
const posterLabel = row => row?.event ? "Event poster" : "Parade poster";
export const BACK = backLink("#/", "Back to all parades");

// The purple band each screen opens with: an optional way back, the screen's one h1, and what
// follows it. `beads` false leaves off the strand (the parade page pulls its date card up instead).
export function band(title, { back = "", sub = "", cls = "", beads = true } = {}) {
  return `<div class="band${cls ? ` ${cls}` : ""}">
${back.startsWith("#")?backLink(back,"Back"):back}<h1>${esc(title)}</h1>${sub ? `\n${sub}` : ""}
</div>${beads ? `\n${BEADS}` : ""}`;
}

function filterForm({ cities, tags, filters, open, scoped=false, noun="parade" }) {
  const f = filters ?? {};
  const chosen = new Set(f.tags ?? []);
  const on = (!scoped && f.city ? 1 : 0) + chosen.size + (f.showPast ? 1 : 0);
  const options = [`<option value="">All cities</option>`]
    .concat(cities.map((c) => `<option value="${esc(c)}"${f.city === c ? " selected" : ""}>${esc(c)}</option>`));
  const boxes = tags.map((t) =>
    `<label class="chip"><input type="checkbox" name="tag" value="${esc(t)}"${chosen.has(t) ? " checked" : ""}> ${esc(TAG_LABELS[t] ?? t)}</label>`);
  return `<details class="filter-box"${open ? " open" : ""}>
<summary>Filter${on > 0 ? ` <span class="on">${on} on</span>` : ""}</summary>
<form class="filters" data-form="filters">
<label class="chip city"><span class="sr">City</span><select name="city">
${options.join("\n")}
</select></label>
${boxes.join("\n")}
<label class="chip"><input type="checkbox" name="past" value="1"${f.showPast ? " checked" : ""}> Show past ${noun}s</label>
</form>
${scoped ? find(noun==="event"?"Event name":"Parade name",false) : ""}</details>`;
}

// "Moved from Fri, Feb 5" or "Was set for Fri, Feb 5", under the name.
const stateLine = (r) => (r.stateLine ? `<span class="sub state-line">${esc(r.stateLine)}</span>` : "");

// The same-day status from the backend, when the page has one for this row (lib/status.mjs). The key lets
// the page write a newer age over the words without drawing the screen again.
const statusOf = (r) => (r.liveStatus ? statusParts(r.liveStatus, r.now) : null);
const statusAge = (r, p) => `<span data-status-age="${esc(r.key)}">${esc(p.age)}</span>`;
const statusFrom = (r, p, age = statusAge(r, p)) => `From ${p.sourceUrl ? `<a href="${esc(p.sourceUrl)}" rel="noopener">${esc(p.source)}</a>` : esc(p.source)}, ${age}.`;

// At the top of the parade page: the status in the source's own words. The dated
// record below it is left as it is. Its age is unkeyed: the live read redraws it, not the list's write.
export function statusBanner(r) {
  const p = statusOf(r);
  return p ? `<p class="warn" data-status-banner>${esc(p.word)}.${p.note ? ` &quot;${esc(p.note)}&quot;` : ""} ${statusFrom(r, p, esc(p.age))}</p>` : "";
}

// A changed page is a reason to look, never news: the words say what the page did, not the parade.
const watchMonthDay = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const watchTail = (n) => (n.words === "cancel" ? " and now mentions a cancellation or a new date. Check it before you go." : ". Check it before you go.");
const watchText = (n) => `Its source page changed on ${watchMonthDay(n.changed)}${watchTail(n)}`;
// The row has room for one line, and a cancellation mention is the one not to miss.
const watchFirst = (notes) => [...notes].sort((a, b) => (a.words !== b.words ? (a.words === "cancel" ? -1 : 1) : a.changed > b.changed ? -1 : a.changed < b.changed ? 1 : 0))[0];
const watchRowLine = (r) => (r.watch?.length ? `<span class="sub state-line watch-line">${esc(watchText(watchFirst(r.watch)))}</span>` : "");
const watchPageLines = (row) => (row.watch ?? []).map((n) => `<p class="warn" data-watch>Its <a href="${esc(n.url)}" rel="noopener">source page</a> changed on ${esc(watchMonthDay(n.changed))}${esc(watchTail(n))}</p>`);

function listItem(r, region, routes) {
  const live = statusOf(r);
  const feature = routes?.[r.routeGroup];
  const year = feature?.properties?.year;
  const prior = year && String(year)!==String(r.season);
  const summary = `${timing(r)}<span class="name">${esc(r.name)}</span>
    ${!region?.town ? `<span class="town">${esc(r.city)}</span>` : ""}${evidence(r)}${stateLine(r)}${watchRowLine(r)}
    ${r.rollsBehind ? `<span class="behind">Rolls behind ${esc(r.rollsBehind.name)}</span>` : ""}
    ${live ? `<span class="live-status">From ${esc(live.source)}, ${statusAge(r,live)}.</span>` : ""}`;
  return `<li><article class="pass"><details><summary>
  <span class="stub">${crown}${esc([region?.state,r.season].filter(Boolean).join(" · "))}</span>
  <span class="admit">${summary}</span></summary>
  <div class="inside">${esc(r.statusMeaning)} ${r.sourceLinks?.[0] ? link(r.sourceLinks[0]) : ""}
  ${action(esc(paradeHash(r.id)), "Details, sharing and calendar")}</div></details>
  ${prior ? `<p class="route-year">${esc(year)} route. Unconfirmed for ${esc(r.season)}.</p>` : ""}
  ${routeActions(r,year,routes ? !!feature : !!r.routeGroup)}</article></li>`;
}

// Cancelled and postponed parades of a day, in their own group.
function offGroup(day,region,routes) {
  const off = day.off ?? [];
  if (off.length === 0) return [];
  return [`<h2>Canceled or postponed</h2>`, `<ol class="parades">`, ...off.map(r=>listItem(r,region,routes)), `</ol>`];
}

const SEE_DAY = "See the day";

// Rows come in date order; each date gets a heading with how far off it is, and a link to its day
// page when two or more of the shown rows fall on it.
function listGroups(rows, plain = false, region, routes) {
  const groups = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && last.date === r.date) last.rows.push(r);
    else groups.push({ date: r.date, first: r, rows: [r] });
  }
  return groups.map((g) => {
    const more = g.rows.length >= 2 ? `<a class="see-day" href="${esc(dayHash(g.date))}">${SEE_DAY}</a>` : "";
    return `<section class="day-group" data-date="${esc(g.date)}">
<div class="date-row"><h2>${esc(g.first.shortDateText)}</h2>${plain ? "" : `<span class="away">${esc(g.first.whenText)}</span>`}${g.first.isFatTuesday ? FAT_TAG : ""}${more}</div>
<ol class="parades">
${g.rows.map(r=>listItem(r,region,routes)).join("\n")}
</ol>
</section>`;
  }).join("\n");
}

// The next parade still to come in the shown rows, counted down. The count always sits beside the
// date and its label.
function nextCard(r) {
  const count = r.daysAway === 0
    ? `<p class="count" aria-hidden="true"><strong class="word">Today</strong><span>the next parade rolls</span></p>`
    : `<p class="count" aria-hidden="true"><strong>${esc(r.daysAway)}</strong><span>${r.daysAway === 1 ? "day" : "days"} to the next parade</span></p>`;
  return `${count}
<a class="next" href="${esc(paradeHash(r.id))}">
<span class="next-top"><span class="sr">Next parade, ${esc(r.whenText)}: </span><b>${esc(r.shortDateText)}</b>${r.isFatTuesday ? ` ${FAT_TAG}` : ""}</span>
<span class="next-row"><span class="when">${timeCell(r)}</span><span class="what"><span class="name">${esc(r.name)}</span><span class="city">${esc(r.city)}</span></span></span>
<span class="next-foot">${changeWord(r)?"":badge(r)}<span class="go">See the parade</span></span>
</a>`;
}

// The season as a calendar of numerals, Sunday to Saturday: each day with parades is a link to its
// day page, shaded by how many there are; Fat Tuesday is ringed. Days already gone are faded.
function seasonCalendar(rows) {
  const all = rows.filter((r) => r.rolling !== false);
  if (all.length === 0) return "";
  const counts = {};
  const fat = all.find((r) => r.isFatTuesday)?.date ?? null;
  for (const r of all) counts[r.date] = (counts[r.date] ?? 0) + 1;
  const dates = Object.keys(counts).sort();
  const first = atNoon(dates[0]);
  const last = atNoon(dates.at(-1));
  const start = new Date(first.getTime() - first.getUTCDay() * 864e5);
  const end = new Date(last.getTime() + (6 - last.getUTCDay()) * 864e5);
  const gone = new Set(all.filter((r) => r.daysAway < 0).map((r) => r.date));
  const cells = [];
  for (let d = start; d <= end; d = new Date(d.getTime() + 864e5)) {
    const iso = d.toISOString().slice(0, 10);
    const n = counts[iso] ?? 0;
    const month = d.getUTCDate() === 1 || d.getTime() === start.getTime() ? `<small>${MONTHS[d.getUTCMonth()]}</small>` : "";
    const shade = iso === fat ? "fat" : n >= 4 ? "hi" : n >= 2 ? "mid" : n === 1 ? "lo" : "";
    if (n === 0) { cells.push(`<span class="d${iso < dates[0] || iso > dates.at(-1) ? " out" : ""}" aria-hidden="true">${month}<b>${d.getUTCDate()}</b></span>`); continue; }
    // A day with one parade links to that parade; a day with more, to its day page.
    const only = n === 1 ? all.find((r) => r.date === iso) : null;
    const label = `${WEEKDAYS[d.getUTCDay()].slice(0, 3)}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}: ${only ? only.name : `${n} parades`}${iso === fat ? ", Fat Tuesday" : ""}`;
    cells.push(`<a class="d ${shade}${gone.has(iso) ? " gone" : ""}" href="${esc(only ? paradeHash(only.id) : dayHash(iso))}" aria-label="${esc(label)}">${month}<b>${d.getUTCDate()}</b></a>`);
  }
  const head = WEEKDAYS.map((w) => `<span class="dow" aria-hidden="true">${w.slice(0, 2)}</span>`).join("");
  return `<section class="season-cal" aria-labelledby="season-h">
<h2 id="season-h">The season</h2>
<div class="cal-grid">${head}${cells.join("")}</div>
<p class="cal-key" aria-hidden="true"><span><i class="k1"></i>1 ${rows.some(r => r.event) ? "event" : "parade"}</span><span><i class="k2"></i>2 or 3</span><span><i class="k3"></i>4 or more</span>${fat ? `<span><i class="k4"></i>Fat Tuesday</span>` : ""}</p>
</section>`;
}

// How a time is set, said once near the top of the list and on the about page.
const TIME_KEY = `<div class="time-key" role="note">
<p><span class="when"><strong>2:00 pm</strong></span><span>Heavy type: a time published for this season.</span></p>
<p><span class="when"><span class="t-plain">2:00 pm</span><small>usual time</small></span><span>Plain type: not published yet. The words under it say where the time comes from.</span></p>
</div>`;

const FIRST_TIME_LINK = "First time at a parade? What to bring, what the words mean, and the rules each city posts.";
const FIRST_TIME_TILE = `<a class="tile-link first-time" href="#/first-time"><strong>First parade?</strong><span class="sr"> What to bring, the words you will hear, the rules.</span></a>`;

// The series not rolling this season, at the foot of the list, each linking to its page.
function notRollingBlock(entries, year) {
  if (entries.length === 0) return "";
  return `<div class="foot not-rolling">
<h2>${esc(`Not rolling in ${year}`)}</h2>
<ul>${entries.map((r) => `<li>${paradeLink(r)} <span class="city">${esc(r.city)}</span></li>`).join("")}</ul>
</div>
`;
}

// `all` is the whole season, for the header's summary; `rows` the ones the filters let through.
// `notRolling` the series not held or retired this season.
// `regionLine` is the link-reached line (linkRegionLine), under the band.
// `plain` is the page written at build, read at any date: no countdown, no "In 3 days", no filters or calendar.
function featureLinks(entries) {
  const items = entries.filter(([href]) => href).map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`);
  return items.length ? `<ul class="rows">${items.join("")}</ul>` : "";
}

export function listView({ region, routes, links = {}, rows, cities, tags, filters, year, config, all = rows, filtersOpen = false, title = "Every parade", otherRegions = false, notRolling = [], regionLine = "", stale = "", plain = false }) {
  const mixed = all.some(r => r.event);
  const noun = mixed ? "event" : "parade";
  const glance = seasonGlance(all, year);
  const extras = featureLinks([[links.block,"Your block's season"],[links.print,"Print a season sheet"],[links.display,"Show on a TV"],[links.changes,"What changed this season"]]);
  const next = nextParade(rows);
  const hero = [next && !plain ? nextCard(next) : "", glance ? `<p class="sub">${esc(glance.summaryText)}</p>` : ""].filter(Boolean).join("\n");
  const body = rows.length === 0
    ? `<div class="empty"><p>No ${noun}s match these filters.</p><button type="button" data-action="clear-filters">Clear filters</button></div>`
    : listGroups(rows, plain, region && {...region,town:filters?.city}, routes);
  if (region && !plain) {
    const city=filters?.city;
    const place=city || region.name;
    const path=regionPath(region);
    const dates=[...new Set(rows.map(r=>r.date))];
    const active=dates.length===1?dates[0]:"";
    return `<section class="list schedule">
      <div class="place-sign">${brassStreet()}<a href="${esc(townsHash(path))}"><small>${esc(city?region.name:region.state)} · ${esc(year)}</small><h1>${esc(place)}</h1><span>Change place</span></a></div>
      ${regionLine}
      <div class="dates"><button data-action="prev-date" aria-label="Previous ${noun} date">‹</button>
      <label><span class="sr">Show a date</span><select data-date><option value="">All dates</option>${dates.map(d=>`<option value="${esc(d)}"${active===d?" selected":""}>${esc(formatDate(d))}</option>`).join("")}</select></label>
      <button data-action="next-date" aria-label="Next ${noun} date">›</button></div>
      <div class="scope"><strong data-count${mixed?'="event"':""}>${rows.length} ${noun}${rows.length===1?"":"s"}</strong>
      ${city?action(esc(regionHash(path)),"All in "+region.shortName):""}</div>
      <div class="tools">${filterForm({cities,tags,filters,open:filtersOpen,scoped:true,noun})}
      <a class="go" data-day-link hidden>See the day</a><details><summary>Calendar</summary>${seasonCalendar(all)}<div class="date-links">${dates.map(d=>action(esc(dayHash(d)),formatDate(d))).join("")}</div></details>
      ${rows.some(r=>routes?.[r.routeGroup])?action("#/streets","Find my street"):""}</div>
      ${matchStatus}<button data-action="clear-name" hidden>Clear search</button>
      ${body}${stale?`<p class="note">${esc(stale)}</p>`:""}
      ${notRollingBlock(notRolling,year)}
      <div class="inset">${action(esc(stateHash(path.split("/")[0])),"Save maps for no signal","primary")}
      ${FIRST_TIME_TILE}${action("#/bingo","Throw bingo")}
      <details><summary>Season at a glance</summary>${hero}${TIME_KEY}</details></div>
      <div class="foot">${extras}
      <p>Check each ${noun}'s source on the day.</p><a href="#/about">About Mambo</a></div>
    </section>`;
  }
  return `<section class="list">
${band(`${title}, ${year}`, { sub: hero, cls: "hero" })}
${regionLine ? `${regionLine}\n` : ""}${stale ? `<p class="note">${esc(stale)}</p>\n` : ""}${plain ? "" : `<div class="list-tools">
${filterForm({ cities, tags, filters, open: filtersOpen })}
${FIRST_TIME_TILE}
</div>
${seasonCalendar(all)}
`}${rows.length > 0 ? TIME_KEY : ""}
${body}
${notRollingBlock(notRolling, year)}<div class="foot">${extras}
<p>${esc("Parades get moved and rained out: check each parade's source on the day.")}</p>
<p><a href="#/about">About, and what Confirmed and Expected mean</a></p>
${otherRegions ? `<p><a href="#/regions">Parades in other places</a></p>` : ""}
</div>
</section>`;
}

// The picker, a step at a time: the states (data/regions.json), then with `state` (a state's slug, from #/s/<slug>) its
// regions with parades, how many, and when they run. With no states listed, every region is on the one screen.
// `saved` is the pack ids this phone holds; a region whose data is among them says so. With the build's `packs` and
// `needs`, each region also offers "Save for no signal" (its list, its route maps and the map code), with the size.
export function regionsView({ year, regions, states = [], state = null, current = null, config, saved = [], saving = [], progress = null, packs = {}, needs = {}, built = null, timeZone = "UTC", suggest = null }) {
  const kept = (r) => (saved.includes(`region:${r.id}`) ? ", saved on this phone" : "");
  const keep = (r) => {
    const ids = regionPacks({ needs, packs, id: r.id });
    if (ids.length === 0) return "";
    const missing = ids.filter((id) => !saved.includes(id));
    if (ids.some((id) => saving.includes(id))) {
      const left = progress && ids.includes(progress.pack) && Number(progress.bytesLeft) > 0 ? ` About ${sizeText(progress.bytesLeft)} left.` : "";
      return `<p class="sub region-keep" role="status">Saving for no signal.${left}</p>`;
    }
    if (missing.length === 0) return `<p class="sub region-keep">${esc(`All saved on this phone, ${sizeText(bytesToFetch(ids, packs) )}${listDate(built, timeZone) ? `, list from ${listDate(built, timeZone)}` : ""}.`)}</p>`;
    const size = sizeText(bytesToFetch(missing, packs, saved));
    const label = saved.includes(`region:${r.id}`) ? `Save the maps for no signal, ${size}` : `Save for no signal, ${size}`;
    const someMaps = ids.some(id => id.startsWith("map:") && saved.includes(id));
    const state = !saved.includes(`region:${r.id}`) ? "Not saved on this phone."
      : someMaps ? "The list is saved. Not all maps are saved." : "The list is saved. The route maps are not.";
    return `<p class="sub region-keep">${esc(state)}</p>\n<div class="actions"><button type="button" aria-label="${esc(label)}, ${esc(r.name)}" data-action="save-packs" data-region="${esc(r.id)}" data-packs="${esc(missing.join(" "))}">${esc(label)}</button></div>`;
  };
  // "Suggest my place": asks for the position only when tapped, then offers a place (never switches by itself).
  const guess = !regions.some((r) => Array.isArray(r.box)) ? "" : `<div class="suggest" data-suggest>
<div class="actions"><button type="button" aria-description="Asks for your position when tapped. It stays on this phone and works with no signal." data-action="suggest-region">Suggest my place</button></div>${suggest ? `
<p role="status" data-suggest-text>${esc(suggest.text)}</p>${suggest.kind === "offer" ? `
<div class="actions"><button type="button" data-action="suggest-yes" data-path="${esc(suggest.path)}">${esc(`Yes, show ${suggest.name}`)}</button><button type="button" data-action="suggest-no">No</button></div>` : ""}` : ""}
</div>
`;
  const only = stateBySlug(states, state);
  const groups = regionGroups(only ? [only] : states, regions).filter((g) => !only || g.state === only);
  if (groups.some(g=>g.state) && !only) return `<section class="guide-page states">
      <div class="bill" role="img" aria-label="${esc(config.name)}">${showpiece()}${necklace()}</div>
      ${stage(1,"State","Where are you watching?")}
      ${groups.filter(g=>g.state).map(({state:s})=>`<a class="choice" href="${esc(stateHash(s.slug))}">${seal(s.id)}${esc(s.name)}</a>`).join("")}
      <a class="meet-tile flag-icon" href="#/meet"><span>Meeting sign<small>Help your group spot you.</small></span></a>
      <svg class="porches" aria-hidden="true" viewBox="0 0 370 78">${porch(-20,3)}${porch(390,3,-1)}${festoon(44,2,282,0)}<path d="M0 72H370" stroke="currentColor" stroke-width="3"/></svg>
      <div class="return">${guess}<details><summary>How it works</summary><p>Pick a state, region and town for parade times and routes. Save maps before you lose your signal. You can make a meeting sign or save your car without picking a town.</p></details></div></section>`;
  return `<section class="guide-page">${only?goBack("#/regions","All states"):""}
      ${placeHead(only?.id,["Mardi Gras",year].filter(Boolean).join(" "),only?.name??config.name,1)}
      ${only?"":guess}${stage(2,"Region","Choose a region")}${find("Find a region or town")}
      ${groups.flatMap(g=>g.regions).map(r=>`<div class="division" data-match="${esc(r.name)}"><a class="region-pick choice" href="${esc(townsHash(regionPath(r)))}"${current===r.id?' aria-current="true"':""}>
      <span>${esc(r.name)}<small data-towns="${esc(r.towns ?? "")}">${esc(townExamples(r.towns ?? "", Boolean))}</small><small>${esc(r.count)} ${r.count===1?"parade":"parades"}${regionSpan(r)?` · ${esc(regionSpan(r))}`:""}${kept(r)}</small></span></a>${keep(r)}</div>`).join("")}
      <p class="inset">Choose a region to save its schedule on this phone. Save maps separately for no signal.</p></section>`;
}

const DAY_LAST = "Times are roll times, when the first float leaves. Parades get moved and rained out. Check each parade's source on the day.";

// One stop on the day's timeline. The space above it grows with the time since the last roll
// time, capped, so the order and the gaps read at a glance. A stop is a point: how long a parade
// takes to pass is not known.
function stripItem(r, gap) {
  return `<li${gap > 0 ? ` style="margin-top:${gap}px"` : ""}>
<span class="roll">${timeCell(r)}</span>
<span class="what">${paradeLink(r)}<span class="sub"><span class="city">${esc(r.city)}</span>${changeWord(r) ? "" : badge(r)}</span>${evidence(r)}${stateLine(r)}${statusBanner(r)}</span>
</li>`;
}

const PAIR_NOTE = "Only the roll times are known. How long each parade takes to pass is not.";

function pairSelect(name, label, day, chosen) {
  const options = [...day.timed, ...day.untimed]
    .map((r) => `<option value="${esc(r.id)}"${r.id === chosen ? " selected" : ""}>${esc(r.timeText)}, ${esc(r.name)}</option>`);
  return `<label>${esc(label)} <select name="${esc(name)}">
${options.join("\n")}
</select></label>`;
}

function pairSide(p) {
  return `<li><span class="roll">${esc(p.timeText)}${p.timeIsUsual ? " <small>usual time</small>" : ""}</span> <a href="${esc(paradeHash(p.id))}">${esc(p.name)}</a> <span class="city">${esc(p.town)}</span> <span class="status">${esc(p.statusLabel)}</span></li>`;
}

// The double-header check. Shown only on a busy day. `pair` is the two chosen ids, `result` comes
// from doubleHeader.
export function pairBlock({ day, pair, result }) {
  if (!day.busy || !pair || !result) return "";
  const out = [`<section class="pair">`, `<h2>Two ${day.mixed ? "events" : "parades"} in one day</h2>`,
    `<form class="pair-form" data-form="pair">`, pairSelect("a", "First", day, pair[0]), pairSelect("b", "Second", day, pair[1]), `</form>`,
    `<ol class="pair-result">`, pairSide(result.first), pairSide(result.second), `</ol>`];
  if (result.gapText) out.push(`<p>${esc(result.gapText)}</p>`);
  // a gap worked out from two usual times is only as good as those times
  if (result.gapText && result.first.timeIsUsual && result.second.timeIsUsual) out.push(`<p class="note">Both are usual times, not published for ${esc(day.date.slice(0, 4))}.</p>`);
  if (result.sameTown) out.push(`<p>Both are in ${esc(result.first.town)}.</p>`);
  else if (result.driveText) out.push(`<p>${esc(result.driveText)}</p>`);
  out.push(`<p class="note">${day.mixed ? "Allow time for each event and the trip between them." : esc(PAIR_NOTE)}</p>`, `</section>`);
  return out.join("\n");
}

// A day's heading: the date in words for everyone, set large for the eye.
function dayBand(day, { back = day.mixed ? eventBack : BACK, lead = "", sub = "" } = {}) {
  return `<div class="band day-band">
${back}<h1><span class="sr">${esc(lead ? `${lead}, ${day.dateText}` : day.dateText)}</span>${bigDate(day.date, { lead })}</h1>${sub ? `\n${sub}` : ""}
</div>
${BEADS}`;
}

// The day's parades with a time, as a timeline (the space between stops grows with the time between
// roll times), then the ones with no published time.
function dayLists(day) {
  const out = [];
  if (day.timed.length > 0) {
    const minutes = (day.axis.endHour - day.axis.startHour) * 60;
    out.push(`<ol class="day-strip">`, ...day.timed.map((r, i) =>
      stripItem(r, i === 0 ? 0 : Math.min(Math.round((r.position - day.timed[i - 1].position) * minutes * 0.4), 64))), `</ol>`);
  }
  if (day.untimed.length > 0) {
    out.push(`<p class="untimed-head">Time not published:</p>`, `<ul class="day-untimed">`, ...day.untimed.map((r) => stripItem(r, 0)), `</ul>`);
  }
  return out;
}

// `ready` is the ready strip (readyStripView), under the summary line.
export function dayView({ day, config, pairBlock = "", ready = "" }) {
  if (day.count === 0) {
    return [`<section class="day">`, band(day.dateText, { back: BACK }), `<p>No parades on this day.</p>`, ...offGroup(day), `</section>`].join("\n");
  }
  const out = [`<section class="day">`, dayBand(day, { sub: `<p class="sub day-summary">${esc(day.summaryText)}</p>` }), ...(ready ? [ready] : []), ...dayLists(day), ...offGroup(day)];
  if (pairBlock) out.push(pairBlock);
  out.push(action(esc(programHash(day.date)), "Print the day program"));
  out.push(`<p class="warn">${day.mixed ? eventNote : esc(DAY_LAST)}</p>`, `</section>`);
  return out.join("\n");
}

const todayTools = (block) => `<ul class="rows today-tools">${block ? `<li><a href="${esc(block)}">Your block's season</a></li>` : ""}
<li><a class="go-bingo" href="#/bingo">Throw bingo<small>For the wait.</small></a></li>
<li><a class="go-parked" href="#/parked">Where I parked<small>For the walk back.</small></a></li>
</ul>`;

// Today: the day's parades, the ones still to roll first, with the tools for the wait. `day` is
// today's dayInfo; `nowMinutes` the time of day where the parades are; `next` the next parade
// still to come when today has none. It never says a parade is rolling: only when it is set to.
// `ready` is the ready strip, under the band when today has parades.
export function todayView({ region, routes, block, day, nowMinutes, next = null, ready = "" }) {
  if (day.count === 0) {
    const out = [`<section class="today">`, band("Today", {}), `<div class="empty">`, `<p><strong>No parades today.</strong></p>`];
    if (next) out.push(`<p>${esc(`The next is ${next.shortDateText}, ${next.whenText.toLowerCase()}.`)}</p>`, `<p><a href="${esc(dayHash(next.date))}">See that day</a></p>`);
    else out.push(`<p>No more parades this season.</p>`);
    out.push(`</div>`, ...offGroup(day,region,routes), todayTools(block), `</section>`);
    return out.join("\n");
  }
  const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const earlier = day.timed.filter((r) => minutesOf(r.time) < nowMinutes);
  const later = day.timed.filter((r) => minutesOf(r.time) >= nowMinutes);
  const fat = day.timed.concat(day.untimed).some((r) => r.isFatTuesday);
  const out = [`<section class="today">`, dayBand(day, { back: "", lead: "Today", sub: `<p class="sub day-summary">${fat ? `${FAT_TAG} ` : ""}${esc(day.summaryText)}</p>` }), ...(ready ? [ready] : [])];
  if (later.length > 0) out.push(`<h2>${day.mixed ? "Coming up today" : "Still to roll today"}</h2>`, `<ol class="parades">`, ...later.map(r=>listItem(r,region,routes)), `</ol>`);
  if (day.untimed.length > 0) out.push(`<h2>Time not published</h2>`, `<ol class="parades">`, ...day.untimed.map(r=>listItem(r,region,routes)), `</ol>`);
  if (earlier.length > 0) out.push(`<h2>Set for earlier today</h2>`, `<ol class="parades earlier">`, ...earlier.map(r=>listItem(r,region,routes)), `</ol>`);
  out.push(...offGroup(day,region,routes));
  out.push(`<p class="note">Times are roll times, when the first float leaves. Where a parade is now shows on its page, from what people there saw.</p>`,
    todayTools(block), `<p class="warn">${esc("Parades get moved and rained out. Check each parade's source on the day.")}</p>`, `</section>`);
  return out.join("\n");
}

export function sourcesBlock(links, checkedText, label = "Sources") {
  const parts = [];
  if (links.length > 0) parts.push(`<p>${esc(label)}: ${links.map(link).join(", ")}</p>`);
  if (checkedText) parts.push(`<p>Checked ${esc(checkedText)}.</p>`);
  return parts.join("\n");
}

// A folded block whose label stays in sight while it is closed: the heading and, under it, the
// word that says what kind of information it is (an estimate, or unchecked map data).
const fold = (cls, heading, label, body) => `<details class="more ${cls}">
<summary><span><h3>${esc(heading)}</h3><small>${esc(label)}</small></span></summary>
<div class="body">
${body}
</div>
</details>`;

function routeBlock(info, mapLegend) {
  const out = [`<section class="route">`, `<h2>${esc(info.heading)}</h2>`];
  if (info.lengthText) out.push(`<p class="fact">${esc(info.lengthText)}</p>`);
  out.push(`<div class="route-lines">`, ...info.lines.map((line) => `<p>${esc(line)}</p>`), `</div>`);
  if (info.legs.length > 0) {
    out.push(`<ol class="legs">`, ...info.legs.map((l) => `<li>${esc(l.text)}${l.span ? ` <span class="leg-span">(${esc(l.span)})</span>` : ""}</li>`), `</ol>`);
  }
  if (info.along && mapLegend !== null) {
    out.push(`<p class="note">${esc(info.along.first)}</p>`,
      `<p class="how-far"><button type="button" data-action="how-far">How far along am I?</button></p>`,
      `<p class="along-note" data-along-note role="status"></p>`);
  }
  if (info.boxedIn) {
    out.push(fold("boxed", "Boxed in while it runs", "An estimate", [
      `<p data-boxed-text data-no-map="${esc(info.boxedIn.textNoMap ?? info.boxedIn.text)}">${esc(info.boxedIn.text)}</p>`,
      `<p class="map-legend">${esc(info.boxedIn.note)}</p>`].join("\n")));
  }
  if (info.sun) {
    out.push(fold("sun", info.sun.heading, "An estimate, if the sun is out", [
      ...info.sun.lines.map((l) => `<p>${esc(l)}</p>`),
      `<ul class="sun-legs">`, ...info.sun.legs.map((l) => `<li>${esc(l.label)}: ${esc(l.text)}</li>`), `</ul>`,
      `<p class="map-legend">${esc(info.sun.note)}</p>`].join("\n")));
  }
  if (info.wait) {
    const w = info.wait;
    out.push(fold("wait", w.heading, "An estimate", [...w.lines.map((l) => `<p>${esc(l)}</p>`),
      ...(w.mapText ? [`<p class="map-legend" data-wait-map>${esc(w.mapText)}</p>`] : [])].join("\n")));
  }
  if (info.sitDown) {
    const s = info.sitDown;
    out.push(fold("sit", s.heading, "From open map data, not checked", [
      `<p>${esc(s.first)}</p>`, `<ul class="sit-down">`, ...s.items.map((t) => `<li>${esc(t)}</li>`), `</ul>`,
      `<p class="map-legend" data-sit-text data-no-map="${esc(s.lastNoMap ?? s.last)}">${esc(s.last)}</p>`].join("\n")));
  }
  if (info.kind === "line") out.push(`<p class="credit">${OSM_CREDIT}</p>`);
  out.push(`</section>`);
  return out.join("\n");
}

const PARKING_FIRST = "Only what a city, the transit authority or an organizer has published. This page does not know where there are free spaces.";
const PARKING_EMPTY = "No city, transit or organizer page has published closure, bus or towing details for this parade yet.";
const PARKING_RINGS = "Choose Walking on the map to see about 5, 10 and 15 minutes on foot from the route, in a straight line. An estimate.";
const CLOSURES_LAYER = "On the map, under Closures.";
const CLOSURE_UNREVIEWED = "The red lines were placed from the city's words and the street map. Not yet checked by someone who knows the area.";
const PARKING_LAST = "Closures and rules change. Check the source on the day.";

// One notice. What season it is from (and whether it is only reported) leads, as its own line,
// so a big closure time is never read without it.
export function noticeItem(it, kind, seasonYear, drawn = false) {
  const label = [];
  if (it.reported) label.push("Reported:");
  if (it.lastSeasonYear !== null) label.push(`From the ${it.lastSeasonYear} season:`);
  const out = [`<div class="notice-item">`];
  if (label.length > 0) out.push(`<p class="season">${esc(label.join(" "))}</p>`);
  if (kind === "closure" && it.timeText) out.push(`<p class="big">${esc(`Streets close at ${it.timeText}.`)}</p>`);
  const mark = drawn && it.drawn ? ` <span data-closure-drawn>${esc(CLOSURES_LAYER)}</span>` : "";
  out.push(`<p>${esc(it.lastSeasonYear !== null ? `${it.text} Not yet published for ${seasonYear}.` : it.text)}${mark}</p>`,
    `<div class="src">`, sourcesBlock(it.sourceLinks, it.checkedText), `</div>`, `</div>`);
  return out.join("\n");
}

const RULES_FIRST = "What the city or organizer posts for people watching this parade.";
const RULES_LAST = "Rules change. Check the source on the day, and follow what officers and signs say.";

// Lines that share their sources, checked date and season are shown as one list with the source
// given once; otherwise each line carries its own.
export function noticeList(items, kind, seasonYear) {
  const key = (it) => JSON.stringify([it.sourceLinks, it.checkedText, it.lastSeasonYear, it.reported]);
  if (items.length < 2 || !items.every((it) => key(it) === key(items[0]))) return items.map((it) => noticeItem(it, kind, seasonYear)).join("\n");
  const first = items[0];
  const lead = [first.reported ? "Reported." : "", first.lastSeasonYear !== null ? `From the ${first.lastSeasonYear} season, not yet published for ${seasonYear}:` : ""].filter(Boolean).join(" ");
  return `<div class="notice-item">
${lead ? `<p class="season">${esc(lead)}</p>` : ""}
<ul>${items.map((it) => `<li>${esc(it.text)}</li>`).join("")}</ul>
<div class="src">
${sourcesBlock(first.sourceLinks, first.checkedText)}
</div>
</div>`;
}

// A card per kind of notice: closures, bus, towing, rules, help. The kind picks its icon.
const noticeCard = (kind, heading, body) => `<div class="ncard ncard-${esc(kind)}">
<h3>${esc(heading)}</h3>
${body}
</div>`;

// Posted rules and help lines on a parade page, then a link to the first-timer card.
function rulesBlock(rules, seasonYear) {
  if (!rules || rules.empty) return `<section class="rules">\n${FIRST_TIME_TILE}\n</section>`;
  const out = [`<section class="rules">`, `<h2>Rules and help on the route</h2>`, `<p class="lead">${esc(RULES_FIRST)}</p>`];
  for (const g of rules.groups) out.push(noticeCard(g.kind, g.heading, noticeList(g.items, g.kind, seasonYear)));
  out.push(`<p class="warn">${esc(RULES_LAST)}</p>`, FIRST_TIME_TILE, `</section>`);
  return out.join("\n");
}

const BRING = [
  "Water and something to eat.",
  "Sunscreen, or a jacket: it can turn cold after dark.",
  "A bag for the throws you catch.",
  "Folding chairs if you will wait a while.",
  "Some cash for food stands.",
  "A charged phone. This page works with no signal once it has loaded.",
  "A meeting spot your group agrees on, in case you get split up.",
];

const WORDS = [
  ["Krewe", "The club that puts on a parade."],
  ["Float", "A decorated trailer the riders stand on."],
  ["Throws", "What riders toss to the crowd: beads, cups, doubloons, Moon Pies, toys."],
  ["Doubloon", "A big metal or plastic coin stamped with the krewe's emblem."],
  ["Rolls", "A parade rolls when it starts. The roll time is when the first float leaves."],
  ["Fat Tuesday", "Mardi Gras day itself, the last day before Lent. The season builds up to it."],
  ["King cake", "A ring-shaped cake eaten through the season, often with a small baby figure baked inside."],
];

export function firstTimerView({ posted, year }) {
  const out = [
    `<section class="first-timer">`,
    band("First time at a parade?", { back: BACK, sub: `<p class="sub">The list of things to bring is common sense, not a rule from any city. The rules further down are what each city posts, with its source.</p>` }),
    `<h2>What to bring</h2>`,
    `<ul class="bring">${BRING.map((b) => `<li><label><input type="checkbox" data-bring> ${esc(b)}</label></li>`).join("")}</ul>`,
    `<h2>Words you will hear</h2>`,
    `<dl class="words">${WORDS.map(([w, m]) => `<div><dt>${esc(w)}</dt><dd>${esc(m)}</dd></div>`).join("")}</dl>`,
    `<h2>What each city posts</h2>`,
  ];
  for (const c of posted.cities) {
    out.push(`<div class="ncard ncard-rule posted-city">`, `<h3>${esc(c.city)}</h3>`, noticeList(c.items, "rule", year), `</div>`);
  }
  if (posted.cities.length === 0) out.push(`<p>No city has posted rules for parade-goers that this page has found.</p>`);
  if (posted.without.length > 0) {
    out.push(`<p class="note">Nothing posted for parade-goers that this page has found: ${esc(posted.without.join(", "))}. That does not mean anything goes: follow what officers and signs say.</p>`);
  }
  out.push(
    `<p class="warn">Rules change from year to year. Check each parade's source on the day.</p>`,
    `<ul class="rows"><li><a class="go-bingo" href="#/bingo"><span>Throw bingo<small>For the wait.</small></span></a></li><li><a class="go-parked" href="#/parked"><span>Where I parked<small>For the walk back.</small></span></a></li></ul>`,
    `</section>`,
  );
  return out.join("\n");
}

function lotsBlock(lots) {
  const row = (r) => `<li>${esc([`${r.name}, ${r.distanceText}`, r.feeText, r.boxedText].filter(Boolean).join(". "))}.</li>`;
  return [`<h3>Parking lots near the route</h3>`,
    ...(lots.rows.length ? [`<ul class="lots">`, ...lots.rows.map(row), `</ul>`] : []),
    lots.moreText ? `<p>${esc(lots.moreText)}</p>` : "",
    `<p class="note">${esc(lots.note)}</p>`].filter(Boolean).join("\n");
}

function parkingBlock(parking, hasRings, seasonYear, lots = null, live = "") {
  const drawn = hasRings && parking.closures != null;
  const out = [`<section class="parking">`, `<h2>Parking and getting there</h2>`, `<p class="lead">${esc(PARKING_FIRST)}</p>`];
  for (const g of parking.groups) {
    out.push(noticeCard(g.kind, g.heading, g.items.map((it) => noticeItem(it, g.kind, seasonYear, drawn)).join("\n")));
  }
  if (parking.empty) out.push(`<p>${esc(PARKING_EMPTY)}</p>`);
  if (lots) out.push(lotsBlock(lots));
  if (hasRings) out.push(`<p class="note" data-rings-note>${esc(PARKING_RINGS)}</p>`);
  if (drawn && parking.closures.unreviewed) out.push(`<p class="note" data-closure-drawn>${esc(CLOSURE_UNREVIEWED)}</p>`);
  if (live) out.push(live);
  out.push(`<p class="warn">${esc(PARKING_LAST)}</p>`, `</section>`);
  return out.join("\n");
}

// The time on the date card: a published time large, anything else in plain words.
function ticketTime(row) {
  // A cancelled or postponed run reads its state where the time sits, as the list does.
  if (changeWord(row)) return timeCell(row);
  if (typeof row.time !== "string") {
    return `<strong class="no-time">Time not published</strong>${row.historicTimeText ? `<span class="usual">historically ${esc(row.historicTimeText)}</span>` : ""}`;
  }
  return row.timeIsUsual ? `<span class="t-plain">${esc(row.timeText)}</span><span class="usual">usual time</span>` : `<strong class="time">${esc(row.timeText)}</strong>`;
}

// A row with no date (a series not rolling this season) has only its Status row and sources.
function dateCard(row, weather) {
  const out = [`<div class="ticket date">`];
  if (typeof row.date === "string") {
    out.push(`<div class="top">`, bigDate(row.date, { year: true }),
      // A page written at build gives no relative time: an empty `whenText` leaves the line out.
      ...(row.whenText === "" && row.rolling !== false && !row.isFatTuesday ? [] : [`<p class="rel">${esc(row.rolling === false ? row.stateLine ?? row.stateWord : row.whenText)}${row.isFatTuesday ? ` ${FAT_TAG}` : ""}</p>`]), `</div>`,
      `<div class="fact-row"><p class="fact-name">Time</p><p class="ticket-when"><span class="sr">${esc(row.dateText)}, </span>${ticketTime(row)}</p></div>`,
      `<div class="fact-row"><p class="fact-name">Label</p><p class="status-line">${changeWord(row) ? "" : badge(row)} <span>${esc(row.statusMeaning)}</span></p></div>`);
    if (weather) out.push(`<div class="fact-row" data-weather hidden></div>`);
  }
  if (row.stateText) out.push(`<div class="fact-row"><p class="fact-name">Status</p><p class="state-text">${esc(row.stateText)}</p></div>`);
  // A slot-worked expected row's note only repeats the label's meaning, so it is not shown twice.
  if (row.note && (row.status !== "expected" || row.reported)) out.push(`<p class="note">${esc(row.note)}</p>`);
  out.push(`<div class="sources">`);
  if (row.status === "expected" && row.sourceLinks.length === 0) {
    out.push(`<p>No source has published this date yet.</p>`);
    const ls = row.lastSeason;
    if (ls) {
      out.push(`<p>Last season (${esc(ls.year)}): ${esc(ls.dateText)}, ${esc(ls.timeText)}, ${esc(ls.statusLabel)}.</p>`);
      out.push(sourcesBlock(ls.sourceLinks, ls.checkedText, "Last season's sources"));
    }
  } else {
    const checked = row.whenText !== "" && row.checkedDays > SHOW_AGE_AFTER_DAYS
      ? `${row.checkedDays} days ago (${row.checkedText})` : row.checkedText;
    out.push(sourcesBlock(row.sourceLinks, checked));
  }
  out.push(`</div>`, `</div>`);
  return out.join("\n");
}

// `ready` is the ready strip, directly under the date card.
export function paradeView({ weather, row, routeInfo, config, spot, mapLegend, parking, rules, hasRings, dayOthers = 0, sightings = "", parkLive = "", krewe = null, places = null, ready = "", reports = false }) {
  const where = [`<span>${esc(row.city)}</span>`, ...row.tags.map((t) => `<span class="tag">${esc(TAG_LABELS[t] ?? t)}</span>`)];
  const sub = [`<p class="where">${where.join(" ")}</p>`];
  // The organiser is left out when the parade's name already says it.
  if (row.organiser && !String(row.name).includes(row.organiser)) sub.push(`<p class="organiser">${esc(row.organiser)}</p>`);

  const out = [`<article class="parade">`, goBack("#/", row.event ? "Back to all events" : "Back to all parades"),
    heading(row.name, [row.city,row.dateText].filter(Boolean).join(" · ")),
    row.date ? fare(row) : "", routeInfo.kind === "line" ? routeActions(row,routeInfo.year,true) : action(esc(paradeHash(row.id))+"/parking","Parking","park-icon"),
    `<nav class="jump" aria-label="On this page">
    ${rules&&!rules.empty?'<button data-action="jump" data-to="rules">Rules and help</button>':""}
    ${spot && routeInfo.kind === "line" && mapLegend ? '<button data-action="show-spot">Shared spot</button>' : '<button data-action="jump" data-to="spot">Your spot</button>'}</nav>`,
    ...(ready?[ready]:[]),...watchPageLines(row)];

  if (sightings && routeInfo.kind==="line" && mapLegend) out.push(`<button class="see-crowd" data-action="jump" data-to="sightings">Where is the parade?</button>`);
  if (spot && Number.isFinite(spot.lat) && Number.isFinite(spot.lon)) {
    const onMap = routeInfo.kind === "line" && mapLegend ? " It is the star on the map, if it lies inside the map." : "";
    out.push(`<p class="spot">Someone shared a spot with you: ${esc(spot.lat.toFixed(4))}, ${esc(spot.lon.toFixed(4))}.${onMap}</p>`);
  }
  out.push(`<div class="actions">`,
    ...(canDownload(row) && !statusOf(row) ? [`<button type="button" data-action="calendar">Add to calendar</button>`] : []),
    `<button type="button" data-action="share">Share this ${row.event ? "event" : "parade"}</button>`,
    `</div>`);
  if (dayOthers > 0 && typeof row.date === "string") {
    out.push(`<p class="also-day">Also this day: ${esc(dayOthers)} other ${row.event ? "event" : "parade"}${dayOthers === 1 ? "" : "s"}. <a href="${esc(dayHash(row.date))}">${SEE_DAY}</a>.</p>`);
  }
  if (row.date) out.push(action(esc(posterHash(row.id)), posterLabel(row),"print-link"));
  if (routeInfo.kind==="line" && mapLegend) out.push(mapHost("sight",row),
    `<p class="map-legend"><a href="${esc(paradeHash(row.id))}/map">Map layers</a>.</p>`);
  if (sightings) out.push(sightings);
  if (row.rollsBehind) out.push(`<p class="order">Rolls behind ${paradeLink(row.rollsBehind)}</p>`);
  if (row.followedBy.length > 0) out.push(`<p class="order">Followed by ${row.followedBy.map(paradeLink).join(", ")}</p>`);
  out.push(...sub, dateCard(row,weather),`<p class="warn">${row.event ? eventNote : "Parades get moved and rained out. Check the source on the day."}</p>`);
  if (!row.event || routeInfo.kind === "line" || row.routeNote) out.push(routeBlock(routeInfo, mapLegend));
  if (parking) out.push(parkingBlock(parking, hasRings === true, parking.year ?? String(row.date).slice(0, 4), routeInfo.lots ?? null, parkLive));
  out.push(rulesBlock(rules, rules?.year ?? String(row.date).slice(0, 4)));
  if (krewe) out.push(kreweBlock(krewe));
  if (places) out.push(placesBlock(places));
  out.push(`<section class="spot-tools">`, `<h2>Your spot</h2>`, `<ul class="rows">`,
    `<li><button type="button" data-action="share-spot">Share my spot<small>Anyone with the link can see this spot.</small></button></li>`);
  // A series not rolling this season (date null) has no sign or card; their screens open only this season's rows.
  // A cancelled or postponed run has no sign either: it would print a date that will not roll.
  if (routeInfo.kind === "line" && row.date !== null) {
    if (row.rolling !== false && !statusOf(row)) out.push(`<li><button type="button" data-action="make-sign">Window sign for this spot<small>A printable sign for a door on the route. No guessed time.</small></button></li>`);
    out.push(`<li><a class="card-link" href="${esc(cardHash(row.id))}">Route card for your own site<small>${esc(CARD_LINK)}</small></a></li>`);
  }
  out.push(`</ul>`, `</section>`);
  // The report form waits behind its flag until there is an inbox (developer, 12-17-26).
  const fix = reports ? correctionsLink(config?.live, row) : null;
  if (fix) {
    out.push(`<div class="foot">`, `<p><a href="${esc(fix)}">Something wrong?</a></p>`,
      `<p><a href="${esc(fixHash(row.id, "krewe-card"))}">Is this your krewe? Send its card</a></p>`,
      `<p><a href="${esc(fixHash(row.id, "open-place"))}">Open on the route? Add your business</a></p>`, `</div>`);
  }
  out.push(`</article>`);
  return out.join("\n");
}

// The krewe's own card, labeled as theirs, with its source and checked date.
function kreweBlock(k) {
  const lead = k.lastSeasonYear !== null ? `From the krewe, for the ${k.lastSeasonYear} season:` : "From the krewe:";
  return [`<section class="krewe">`, `<h2>The krewe</h2>`, `<div class="ncard ncard-krewe">`, `<p class="season">${esc(lead)}</p>`,
    `<dl>${k.lines.map(([t, v]) => `<dt>${esc(t)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`,
    `<div class="src">`, sourcesBlock(k.sourceLinks, k.checkedText), `</div>`, `</div>`, `</section>`].join("\n");
}

// Businesses that said they are open during the parade, this season only.
function placesBlock({ year, items }) {
  const out = [`<section class="places">`, `<h2>Open during the parade</h2>`,
    `<p class="lead">${esc(`Each business sent this in for ${year}. Hours change on the day: check with them.`)}</p>`, `<ul class="place-list">`];
  for (const p of items) {
    out.push(`<li><strong>${esc(p.name)}</strong> ${esc(p.where)}.<br>${esc(p.offers)}.${p.hours ? ` ${esc(p.hours)}.` : ""}`,
      `<div class="src">${sourcesBlock(p.sourceLinks, p.checkedText)}</div></li>`);
  }
  out.push(`</ul>`, `</section>`);
  return out.join("\n");
}

const CARD_LINK = "Run a krewe, city or business site? Put this route on it.";
const CARD_ABOUT = "A picture of this route for a krewe's, city's or business's own site. It links back here, where the dates, closures and parking are kept. It shows no date, so it does not go out of date between seasons.";
const CARD_NO_ORIGIN = "The code to copy appears here once this page has its public address.";

// The page address as it is read aloud or printed: host and path, no scheme.
export const addressInWords = (config, id) => `${new URL(config.origin).host}/p/${id}`;

// The code another site pastes in: the card as an image, linking to the parade's page. Null until
// the page has its public address.
export function cardSnippet(config, row) {
  if (!config?.origin) return null;
  const base = config.origin.replace(/\/+$/, "");
  const alt = `Route of ${row.name}, ${row.city}. Dates, closures and parking on ${config.name}.`;
  return `<a href="${esc(pageUrl(config, row.id))}"><img src="${esc(`${base}/card/${row.id}.svg`)}" alt="${esc(alt)}" width="600" height="400" style="max-width:100%;height:auto"></a>`;
}

export function cardView({ row, config }) {
  const snippet = cardSnippet(config, row);
  const out = [`<section class="card-page">`, band(`Route card: ${row.name}`, { back: backLink(paradeHash(row.id), `Back to ${row.name}`) }),
    `<p class="lead">${esc(CARD_ABOUT)}</p>`,
    mapHost("card",row), `<p class="card-frame print-only"><img class="route-card" src="card/${esc(row.id)}.svg" alt="${esc(`Route of ${row.name}, ${row.city}`)}" width="600" height="400"></p>`];
  if (snippet) {
    out.push(`<h2>Code to copy</h2>`, `<p>Paste this into your site's HTML.</p>`,
      `<textarea class="card-code" readonly rows="5" aria-label="Code to copy">${esc(snippet)}</textarea>`,
      `<div class="actions"><button type="button" data-action="copy-card">Copy the code</button></div>`);
  } else {
    out.push(`<p class="note">${esc(CARD_NO_ORIGIN)}</p>`);
  }
  out.push(`</section>`);
  return out.join("\n");
}

// The build stamp is a moment in UTC; shown as the date where the parades are (`timeZone`), so it
// does not read as tomorrow on the evening it was built.
function builtText(built, timeZone) {
  const text = String(built ?? "");
  if (/^\d{4}-\d{2}-\d{2}T/.test(text) && timeZone) {
    try {
      const local = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(text));
      if (/^\d{4}-\d{2}-\d{2}$/.test(local)) return formatDate(local);
    } catch { /* an unknown zone: fall through to the date as written */ }
  }
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? formatDate(text.slice(0, 10)) : text;
}

// `about` is the edition's about block (maker, source, promise, tip), `regionCounts` the build's per-region
// counts (facts.json byRegion), `subscribe` the season calendar's address, given only when its flag is on.
export function aboutView({ links = {}, config, build, counts, year = null, region = null, regions = [], states = [], offlineUi = false, privacy = "", about = null, regionCounts = null, subscribe = null }) {
  const meanings = ["confirmed", "expected"]
    .map((k) => `<li><span class="status status-${k}">${esc(STATUS[k].label)}</span> <span>${esc(STATUS[k].meaning)}</span></li>`);
  const share = counts.total > 0 ? Math.round((counts.confirmed / counts.total) * 100) : 0;
  // One line per region when the build's facts are there; the single line otherwise.
  const parades = (n) => `${n} parade${n === 1 ? "" : "s"}`;
  const countLines = regionCounts?.length
    ? regionCounts.map((r) => `<p>${esc(`${r.name}: ${parades(r.total)}, ${r.confirmed} confirmed, ${r.expected} expected`)}</p>`).join("\n")
    : `<p>${esc(`${counts.total} parades${region ? ` in ${region.name}` : ""}: ${counts.confirmed} confirmed, ${counts.expected} expected`)}</p>`;
  const link = (l) => `<p><a href="${esc(l.url)}">${esc(l.text)}</a></p>\n`;
  const aboutLines = about ? `<p>${esc(about.promise)}</p>\n${link(about.maker)}${link(about.source)}${about.tip ? link(about.tip) : ""}` : "";
  const feedLine = about ? link({ url: about.source.url.replace(/\/+$/, "") + "/blob/main/docs/feed.md", text: "Data for other sites and programs" }) : "";
  const subscribeLine = subscribe ? `<p><a href="${esc(subscribe)}">Subscribe to this season's calendar</a></p>\n` : "";
  return `<section class="about">
${band(`About ${config.name}`, { back: BACK, sub: `<p class="sub">${esc(config.tagline)}</p>` })}
<h2>What the labels mean</h2>
<ul class="meanings">
${meanings.join("\n")}
</ul>
${year ? `<p>${esc(`${year} season. Dates marked Expected are not yet confirmed on the organizer's or the city's page.`)}</p>\n` : ""}<h2>This season so far</h2>
<div class="count-bar" aria-hidden="true"><span style="width:${share}%"></span></div>
${countLines}
${links.changes || links.embed ? "<h2>For news sites</h2>" + featureLinks([[links.changes, "What changed this season"], [links.embed, "Weekend block"]]) : ""}${links.near ? "<h2>Near here</h2>" + featureLinks([[links.near, "Make a link for your guests"]]) : ""}<h2>About this page</h2>
${aboutLines}${feedLine}${subscribeLine}${regions.length > 1 ? `<p>Places on this page:</p>
${regionGroups(states, regions).map((g) => `${g.state ? `<p>${esc(g.state.name)}</p>\n` : ""}<ul>${g.regions.map((r) => `<li>${esc(r.name)}</li>`).join("")}</ul>`).join("\n")}
<p><a href="#/regions">Switch place</a></p>
` : ""}<p>This page is not run by any krewe, city or carnival association.</p>
${privacy ? `<p>${esc(privacy)}</p>\n` : ""}${offlineUi ? `<p>Works with no signal for what this phone has saved. <a href="${esc(savedHash())}">See what is saved</a></p>` : "<p>Works with no signal once it has loaded once.</p>"}
<p>Data built ${esc(builtText(build.built, config.timeZone))}</p>
<p class="credit">${OSM_CREDIT}</p>
<p class="credit">${TYPE_CREDIT}</p>
</section>`;
}

export function notFoundView() {
  return `<section class="not-found">
${band("That parade is not on the list.", { back: BACK })}
<p>It may have been renamed or taken off this season's list. <a href="#/">Back to all parades</a></p>
</section>`;
}

export function pageTitle(route, row, config, region = null) {
  if (route?.view === "list" && region?.title) return `${region.title} | ${config.name}`;
  const label = {meet:"Meeting sign", route:"Route", parking:"Parking", layers:"Map layers", streets:"Find my street", towns:"Pick a town", poster:posterLabel(row), program:"Day program", near:"Near here", block:"My block", fix:"Report a change"}[route?.view];
  if (label) return [label,row?.name,config.name].filter(Boolean).join(" | ");
  if (route?.view === "about") return `About | ${config.name}`;
  if (route?.view === "regions") return `Pick a place | ${config.name}`;
  if (route?.view === "parade" && row) return `${row.name} | ${config.name}`;
  if (route?.view === "day" && route.date) return `${formatDate(route.date)} | ${config.name}`;
  if (route?.view === "bingo") return `Throw bingo | ${config.name}`;
  if (route?.view === "first-time") return `First time at a parade | ${config.name}`;
  if (route?.view === "parked") return `Where I parked | ${config.name}`;
  if (route?.view === "today") return `Today | ${config.name}`;
  if (route?.view === "admin") return `Admin | ${config.name}`;
  if (route?.view === "saved") return `Saved on this phone | ${config.name}`;
  if (route?.view === "card" && row) return `Route card: ${row.name} | ${config.name}`;
  if (route?.view === "sign" && row) return `Window sign: ${row.name} | ${config.name}`;
  return config.name;
}

export function installHintView(kind) {
  if (kind !== "ios") return "";
  return `<div class="notice" role="note">
<p>On an iPhone, add this page to your Home Screen (Share, then Add to Home Screen). Otherwise the phone may clear the saved copy after a week without use.</p>
<button type="button" data-action="dismiss-hint">Dismiss</button>
</div>`;
}

// A line above every screen of a preview build. `on` is the page's flag check (lib/flags.mjs makeOn).
export function previewNote({ on, build }) {
  if (!on("preview-note")) return "";
  const pr = build?.preview?.pr;
  return `<div class="notice" role="note">
<p>Preview of a proposed change, not the live page.${pr ? ` Pull request ${esc(pr)}.` : ""}</p>
</div>`;
}

// The same, but a flag lookup that throws must not blank the page: the bar is skipped with one warning.
export function previewNoteSafe({ on, build, warn = console.warn }) {
  try { return previewNote({ on, build }); } catch (err) { warn(`preview note skipped: ${err.message}`); return ""; }
}

// Shown only when a complete newer copy is waiting on this phone; `built` is that copy's build time.
export function updateBarView({ built, timeZone = "UTC" } = {}) {
  const day = listDate(built, timeZone);
  return `<div class="notice" role="note">
<p>${esc(day ? `A newer parade list (from ${day}) is ready.` : "A newer parade list is ready.")}</p>
<button type="button" data-action="reload">Switch now</button>
</div>`;
}

// Show why the region matched, even when that town falls beyond the first three examples.
export function townExamples(towns, matches) {
  const names = towns.split("|").filter(matches);
  return names.slice(0, 3).join(", ") + (names.length > 3 ? " + " + (names.length - 3) + " more" : "");
}

// "Save for no signal", on a list, a parade or a route reached by a link: one slot, the same size in every state, so
// nothing moves under a thumb. The first tap and a retry are the same button. `place` is the region's short name,
// `size` the cost in words, `map` whether a street map is part of it, `full` whether the phone ran out of space.
export function saveLine({ state, place, size, map, full }) {
  place = place.replace(/^the /, "");
  const saved = `${place} guide saved`, unsaved = "Routes work. Street map not saved.";
  const [title, detail, act] = {
    offer: ["Save for no signal", map ? `${place} guide and this parade's street map.` : `${place} times and routes.`, `About ${size}`],
    guide: [`Saving the ${place} guide...`, "You can keep reading."],
    streets: [saved, "Saving this parade's street map..."],
    saved: [map ? "Guide and street map saved" : saved, "Open this link here, even with no signal."],
    "guide-saved": [saved, unsaved, "Save map"],
    "guide-only": [saved, full ? "No room for the street map." : unsaved, "Try again"],
    failed: ["Save stopped", "Keep reading. Try again with a signal.", "Try again"],
    full: ["Phone storage full", "Free up space first.", "Try again"],
    unknown: ["Could not check the save", "Keep this page open.", "Try again"],
    cannot: ["This browser cannot save", "Open the link in your usual browser."],
  }[state];
  const body = `<strong>${esc(title)}</strong>${act ? `<b>${esc(act)}</b>` : ""}<small>${esc(detail)}</small>`;
  return `<div class="keep" data-save-link data-state="${state}" role="status">${act ? `<button type="button" data-action="save-link">${body}</button>` : `<p tabindex="-1">${body}</p>`}</div>`;
}

// A list reached by a link: the save (saveLine), and the way back to the person's own region.
export function linkRegionLine({ save = "", region, home = null }) {
  return save + (home && home.id !== region.id ? `\n<p class="keep-home"><a href="${esc(regionHash(regionPath(home)))}">${esc(`Back to ${home.shortName ?? home.name}`)}</a></p>` : "");
}

// A region's data could not be read: no signal, and this phone has not saved that place.
export const regionFailedView = () => `<p>This place is not saved on this phone. Check your connection.</p>
<div class="actions"><button type="button" class="primary" data-action="retry">Try again</button></div>`;

const SIGN_NO_ORIGIN = "The code to scan appears here once this page has its public address.";

// A printable sign for one door on the route: the parade, its date with label and source, the
// roll time, how far along the route the door is, and a code that opens the page at that spot.
// `door` comes from doorText (lib/along.mjs); no clock time is guessed for the door.
export function signView({ display, row, config, spot, door }) {
  const back = `<p class="back no-print"><a href="${esc(paradeHash(row.id))}">Back to ${esc(row.name)}</a></p>`;
  const out = [`<section class="sign">`, `<div class="band no-print">`, back, `</div>`, `<div class="beads no-print" aria-hidden="true"></div>`,
    `<div class="sign-sheet">`, `<h1>${esc(row.name)}</h1>`,
    `<p class="sign-when">${esc(row.dateText)}, ${timeWithUsual(row)}</p>`,
    `<p class="status-line">${badge(row)} <span>${esc(row.statusMeaning)}</span></p>`];
  if (door === null) {
    out.push(`<p class="warn">This spot is too far from the route to make a sign for it. Stand by the route and try again.</p>`, `</div>`, `</section>`);
    return out.join("\n");
  }
  out.push(`<p class="sign-door">${esc(door)}</p>`);
  if (row.sourceLinks.length > 0 || row.checkedText) {
    const names = row.sourceLinks.map((l) => l.name).join("; ");
    out.push(`<p class="sign-source">${esc([names ? `Source: ${names}.` : "", row.checkedText ? `Checked ${row.checkedText}.` : ""].filter(Boolean).join(" "))}</p>`);
  }
  out.push(`<p class="warn">Parades get moved and rained out. Check on the day.</p>`);
  const target = config?.origin ? spotUrl(config, row.id, spot.lat, spot.lon) : null;
  if (target) {
    out.push(`<div class="sign-code">${qrSvg(target, { size: 180, label: `Code that opens ${config.name} at this spot` })}<p>Scan for the route, closures and parking: ${esc(config.name)}.</p><p>${esc(addressInWords(config, row.id))}</p></div>`);
  } else {
    out.push(`<p class="sign-code-slot no-print">${esc(SIGN_NO_ORIGIN)}</p>`);
  }
  out.push(`<p class="sign-foot">${esc(config.name)}</p>`, `</div>`,
    ...(display ? [`<p class="no-print"><a href="${esc(display)}">Show this region on a TV</a></p>`] : []),
    `<div class="actions no-print"><button type="button" data-action="print">Print this sign</button></div>`,
    `<p class="note no-print">Made from where your phone was. It never left your phone.</p>`, `</section>`);
  return out.join("\n");
}

// Shared street tools. Only the route model can establish a pass or meeting corner.
const goBack = (target = "#/", text = "Back") =>
  `<a class="back-link" data-action="back" href="${esc(target)}">← ${esc(text)}</a>`;
const heading = (title, sub) =>
  `<div class="marquee">${streetArt}<small>${esc(sub)}</small><h1>${esc(title)}</h1></div>`;
const mapHost = (kind, row, n) => `<section class="map-host" data-map-host="${kind}" data-parade="${esc(row.id)}"${n ? ` data-step="${esc(n)}"` : ""}${["card", "poster"].includes(kind) ? ' data-print="clean"' : ""}></section>`;
const routeHref = (r,n) => esc(paradeHash(r.id) + "/route" + (n ? "/" + n : ""));
const action = (href,label,cls="",name) => `<a class="go ${cls}" href="${href}"${name ? ` aria-label="${esc(label+" for "+name)}"` : ""}>${esc(label)}</a>`;
const routeActions = (r, year, mapped = !!r.routeGroup) => `<div class="duet">
${mapped ? action(routeHref(r), year && String(year) !== String(r.season) ? year + " route" : "Route", "primary line-icon",r.name) : action(esc(paradeHash(r.id)), "Schedule only","",r.name)}
${action(esc(paradeHash(r.id)) + "/parking","Parking","park-icon",r.name)}</div>`;
const changeWord = r => statusOf(r)?.word || r.stateWord || r.state==="moved";
const evidence = r => {
  const primary = r.sourceLinks?.[0];
  const prior = !primary && r.lastSeason;
  const source = primary || prior?.sourceLinks?.[0];
  const checked = primary ? r.checkedText : prior?.checkedText;
  return `<span class="evidence">${!primary ? (prior ? esc(prior.year) + " source · " : "No published date") : ""}${esc(source?.name)}${checked ? " · Checked " + esc(checked) : ""}</span>`;
};
const timing = r => `<span class="timing"><span>${timeCell(r)}</span>${changeWord(r) ? "" : badge(r)}</span>`;
const fare = r => `<div class="fare">${timing(r)}${evidence(r)}${stateLine(r)}${statusBanner(r)}</div>`;
const matchStatus = `<p class="matching" role="status"></p>`;
const find = (label,status=true) => `<label class="find"><span class="sr">${esc(label)}</span><input type="search" data-find placeholder="${esc(label)}" autocomplete="off"></label>${status?matchStatus:""}`;
const passText = (s, step) => !s.trusted ? "" : s.twice && step.n === s.twice.first ? " · First pass" : s.twice && step.n === s.twice.last ? " · Later pass" : "";
const stepLink = (row,s,step,hit=false) => `<a class="choice" ${hit?"":'data-action="step"'} href="${routeHref(row,step.n)}"><b>${step.n}</b><span>${esc(hit ? "To " + step.to : step.street)}<small>${esc((hit ? step.street : "to " + step.to) + passText(s,step))}</small></span></a>`;
const caveat = (r,s) => !s?.year ? "" : `<p class="route-year">${esc(s.year)} route. ${!s.current ? `Unconfirmed for ${esc(r.season)}. ` : ""}${!s.reviewed ? "Not yet reviewed. " : ""}${!s.directionKnown ? "Direction unknown." : ""}</p>`;

export function streetsView({ region, streets }) {
  return `<section class="guide-page">${goBack()}${heading("Find my street",region?.name ?? region)}
  <div class="inset"><p>Which street are you on?</p>${find("Street name")}</div>
  ${streets.map(s=>`<a class="choice" data-match href="#/streets/${esc(s.slug)}"><span>${esc(s.name)}<small>${esc(s.parades)} ${s.parades===1?"parade":"parades"}${s.prior ? " · " + esc(s.prior) + " prior year" : ""}</small></span></a>`).join("") || "<p>No street directions available here.</p>"}</section>`;
}
export function streetView({ street, matches }) {
  return `<section class="guide-page">${goBack("#/streets","All streets")}${heading(street?.name ?? street,"Find my street")}
  <p class="inset">Choose the stretch by its cross street.</p>
  ${matches.map(({row,steps,hits})=>`<article class="pass"><h2>${paradeLink(row)}</h2>${fare(row)}${caveat(row,steps)}
  ${mapHost("result",row,steps.directionKnown && hits[0])}${!steps.directionKnown ? action(routeHref(row),"View route") : steps.steps.filter(k=>hits.includes(k.n)).map(k=>stepLink(row,steps,k,true)).join("")}</article>`).join("")}</section>`;
}
export function routeView({ row, info, steps, n, sign, corner, save = "" }) {
  if (!steps) return heading(row.name,row.city)+goBack(paradeHash(row.id))+routeBlock(info,null);
  const list = steps.steps;
  const k = steps.directionKnown && (list.find(x=>x.n===Number(n)) ?? list[0]);
  const neighbor = (d,text) => `<a class="go primary" aria-label="${text} street" ${list[k.n-1+d] ? `data-action="step" href="${routeHref(row,k.n+d)}"` : 'aria-disabled="true"'}>${d<0?"‹":"›"}</a>`;
  const twice = steps.trusted && steps.twice;
  const base = esc(paradeHash(row.id));
  return `<section class="guide-page"><div class="return">${goBack(base)}${action("#/streets","Find my street")}</div>
  ${heading(row.name,row.city+" · "+row.dateText)}${fare(row)}
  ${steps.trusted ? "" : caveat(row,steps)}
  ${info.kind==="line" ? mapHost("route",row,k?.n) : ""}
  ${k ? `<div class="step">${neighbor(-1,"Previous")}<div><small>Street ${k.n} of ${list.length}${passText(steps,k)}</small><strong>${esc(k.street)}</strong>to ${esc(k.to)}</div>${neighbor(1,"Next")}</div>
  ${steps.trusted && k.corner ? action(`${esc(meetHash(row.id,k.n))}`,"Meet at this corner","primary flag-icon") : ""}` : ""}
  ${twice ? `<p class="twice"><strong>It passes twice on part of ${esc(twice.street)}.</strong> First toward ${esc(list[twice.first-1].to)}, then back toward ${esc(list[twice.last-1].to)}. The arrows show route order only.</p>` : ""}
  ${save}
  ${sign ? action("#/meet",corner===k?.n?"Your corner · Show sign":"My meeting sign","flag-icon") : ""}
  <div class="duet">${info.kind==="line" ? action(base+"/map","Map layers") : ""}${action(base+"/parking","Parking","park-icon")}</div>
  ${k ? list.map(x=>stepLink(row,steps,x)).join("") : ""}
  <div class="inset">${routeBlock({...info,legs:k?[]:info.legs},null)}${action(base,"Details, sharing and calendar")}</div></section>`;
}
export function layersView({ row, info, steps }) {
  return `<section class="guide-page">${goBack(routeHref(row))}${heading("Route map",row.name)}
  ${steps?.trusted?"":caveat(row,steps)}${info.kind==="line" ? mapHost("layers",row) : ""}<div class="inset">${routeBlock(info,null)}</div></section>`;
}
export function parkingView({ row, parking, rules, info, steps, parkLive, hasRings=false }) {
  return `<section class="guide-page">${goBack(esc(paradeHash(row.id)))}${heading("Parking",row.city+" · "+row.name)}
  ${steps?.trusted?"":caveat(row,steps)}${info?.kind==="line" ? mapHost("parking",row) : ""}
  <div class="inset">${parking ? parkingBlock(parking,hasRings,parking.year??row.season,info?.lots,parkLive) : esc(PARKING_EMPTY)}
  ${rulesBlock(rules,row.season)}${action("#/parked","My car")}</div></section>`;
}

const seal = id => emblem(["la","ms","al"].indexOf(id?.toLowerCase()));
const stage = (n,what,title) => `<div class="stage"><small>${n} of 3 · ${what}<i aria-hidden="true" style="--step:${n}"></i></small><h${n===1?1:2}>${title}</h${n===1?1:2}></div>`;
const placeHead = (id,sub,title,instrument) => `<div class="marquee place">${seal(id)}<div><small>${esc(sub)}</small><h1>${esc(title)}</h1></div>${charm(instrument)}</div>`;
export function townsView({region, rows, year}) {
  const path=regionPath(region);
  const towns=[...new Set(rows.map(r=>r.city))].sort((a,b)=>a.localeCompare(b));
  return `<section class="guide-page"><div class="return">${goBack(stateHash(path.split("/")[0]),"Regions")}${action("#/regions","All states")}</div>
  ${placeHead(region.state,region.state+" · "+year,region.name,0)}
  ${stage(3,"Town / area","Choose a town or area")}${find("Town or parade")}
  <a class="choice all" href="${esc(regionHash(path))}">All ${towns.length} towns and areas</a>
  ${towns.map(t=>{
    const events=rows.filter(r=>r.city===t);
    return `<a class="choice" data-match="${esc(events.map(r=>r.name).join(" "))}" href="${esc(townHash(path,slug(t)))}">${esc(t)}<small>${events.length} ${events.length===1?"parade":"parades"}</small></a>`;
  }).join("")}</section>`;
}

export function guideView({regionName,links={},size,hasSign,hasCar,sizes=false}) {
  const items = [["#/regions","Change place"],["#/","Parades"],["#/today","Today"],["#/meet",hasSign?"My meeting sign":"Meet up"],["#/parked",hasCar?"Find my car":"My car"],["#/first-time","First parade?"],["#/bingo","Throw bingo"],[links.saved,"Saved on this phone"],[links.block,"My block"],[links.near,"Near here"],[links.embed,"Weekend listings"],[links.print,"Print a season sheet"],[links.display,"Show on a TV"],[links.changes,"What changed"],["#/about","About Mambo"]];
  return `<div class="return"><h2>${esc(sizes?"Text size":regionName||"Mambo guide")}</h2><button data-action="guide-close">Close ×</button></div>
  ${sizes ? `<div class="sizes">${[100,125,150,200].map(n=>`<button data-action="text-size" data-size="${n}" aria-pressed="${n===size}">${n}%</button>`).join("")}</div>` : items.filter(([href])=>href).map(([href,label])=>`<a class="choice" href="${esc(href)}">${label}</a>`).join("")}`;
}

const signButton=(what,label,attrs="")=>`<button type="button" data-action="sign-${what}" ${attrs}>${label}</button>`;
export function signFace(f, full=false, reverse=false) {
  const c=f.corner;
  const name=esc(symbols[f.symbol]+" "+f.number);
  const palette=[["#7426ac","#521487"],["#007a60","#005043"],["#623aa5","#342067"],["#3c296b","#211440"]][f.symbol];
  const place=c ? `${esc(c.street)} &amp; ${esc(c.to)} · ${esc(c.place)}` : "";
  return `<div class="banner-sign">${crown}${name}${crown}</div>
    ${reverse && c ? `<div class="reverse"><b>${esc(c.place)} · Meet at</b>
    <strong>${esc(c.street)}</strong><span>&amp;</span><strong>${esc(c.to)}</strong>
    <em>${esc(f.side)}</em><b>${esc(f.landmark)}</b></div>` :
    `<div class="placard"><svg class="rays" viewBox="0 0 390 300" preserveAspectRatio="none" aria-hidden="true">
    ${burst(full?195:112,150,...palette)}${glitter(42,80,1)}${glitter(343,220,.8)}</svg>${charm(f.symbol)}
    <span aria-hidden="true">${esc(f.number)}</span></div>
    ${!full||!c?`<div class="sign-note">${[esc(f.landmark),esc(f.side),place].filter(Boolean).join(" · ")}</div>`:""}`}
    ${full?`<div class="face-tools">${c?signButton("flip",reverse?"Show symbol":"Show corner"):""}${signButton("close","Close sign","autofocus")}</div>`:""}`;
}
export function meetView({sign, saved=null, undo=false}) {
  const c=sign.corner;
  const unchanged=JSON.stringify(saved)===JSON.stringify(sign);
  const field=(key,label,max,placeholder,extra="")=>`<label>${label}<input name="${key}" autocomplete="off" maxlength="${max}" value="${esc(sign[key])}" placeholder="${placeholder}" ${extra}></label>`;
  return `<section class="guide-page">${goBack(c?routeHref({id:c.parade},c.n):"#/", c?"Back to route":"Back to guide")}
  <div class="inset editor"><h1>Meeting sign</h1>
  <p>Tell your group to look for <b data-look>${symbols[sign.symbol]} ${esc(sign.number)}</b>. Hold up your phone when they get close.</p>
  <div class="beacon">${signFace(sign)}</div>
  ${signButton("show","Show full-screen sign",'class="primary"')}
  <div class="symbols" role="group" aria-label="Choose a symbol">${symbols.map((s,i)=>signButton("pick",charm(i)+s,`data-symbol="${i}" aria-pressed="${sign.symbol===i}"`)).join("")}</div>
  <div class="fields">${field("number","Number",2,"00",'inputmode="numeric" required pattern="[0-9]{1,2}"')}${field("landmark","Landmark (optional)",28,"Blue umbrella")}</div>
  ${c?field("side","Which side of the street? (optional)",24,"Side with the balcony")+`<div class="return">${action(routeHref({id:c.parade},c.n),"See "+c.season+" route")}${signButton("detach","Remove corner")}</div>`:""}
  <div class="saving">${signButton("save",unchanged?"Sign saved":saved?"Replace saved sign":"Save meeting sign",'class="primary"'+(unchanged?" disabled":""))}${saved?signButton("restore","Use saved sign instead",unchanged?"hidden":"")+signButton("clear","Clear saved sign"):""}${undo?signButton("undo","Undo clear"):""}</div>
  <p class="note">Save on this phone to use it without a signal. Agree on a side of the street. Your sign stays separate from your car.</p></div></section>`;
}

const printButton = `<div class="actions no-print"><button type="button" data-action="print">Print</button></div>`;
const printHead = config => `<div class="bill" role="img" aria-label="${esc(config.name)}">${showpiece()}${necklace()}</div>`;
export function posterView({row,info,feature,config}) {
  const size={w:540,h:240};
  const cam=feature && fit(traced(feature).points,size);
  const url=pageUrl(config,row.id);
  const steps=feature && routeSteps(row,feature,row.season);
  return `<section class="guide-page"><div class="return no-print">${goBack(paradeHash(row.id))}${printButton}</div>
    <article class="paper">${printHead(config)}<div class="paper-strip">${esc(row.city)} · ${esc(row.dateText)}</div>
    <h1>${esc(row.name)}</h1>${fare(row)}
    ${feature ? `${mapHost("poster",row)}
      <svg class="print-only chart-svg" viewBox="0 0 540 240" aria-label="Route" role="img">${chartSvg({cam,size,feature,steps})}</svg>
      <p>${esc(info.lines[0])} ${esc(info.lengthText)}. ${esc(row.routeNote)}</p>${caveat(row,steps)}<small>${OSM_CREDIT}</small>` : "<p>Schedule only</p>"}
    <footer>${config.origin ? qrSvg(url,{size:112,label:row.event?"Code for the event page":"Code for the parade page"}) : ""}
    <span>${row.event ? eventNote : "Check the source on parade day."}<br>${esc(url)}</span></footer></article></section>`;
}
export function programView({day,config}) {
  return `<section class="guide-page"><div class="return no-print">${goBack(dayHash(day.date))}${printButton}</div>
    <article class="paper program">${printHead(config)}<h1>${esc(day.dateText)}</h1>
    <p>${esc(day.summaryText)}. ${day.mixed ? eventNote : "Check each source on parade day."}</p>
    ${[...day.timed,...day.untimed,...(day.off??[])].map(r=>`<section><h2>${esc(r.city)} · ${paradeLink(r)}</h2>${fare(r)}</section>`).join("")}
    </article></section>`;
}
