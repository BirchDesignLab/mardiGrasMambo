// Screens as HTML text. Pure: data in, a fragment out. Every value goes through esc().
// Icons are drawn by the stylesheet from each element's class or data-action, so the markup
// stays plain words.
import { STATUS, TAG_LABELS, formatDate, seasonGlance, nextParade } from "./view-model.mjs";
import { canDownload } from "./ics.mjs";
import { paradeHash, dayHash, cardHash, spotHash, absolute, correctionsLink, fixHash, regionHash, savedHash } from "./links.mjs";
import { regionSpan } from "./regions.mjs";
import { listDate, sizeText, STORAGE_KEPT, STORAGE_NOT_KEPT, PARADE_DAY_NOTE } from "./offline.mjs";
import { qrSvg } from "./qr.mjs";
import { lineOf } from "./status.mjs";
import { REPORT_KINDS, SUBMIT_KINDS, SUBMIT_FIELDS, PLACE_OFFERS, LIMITS } from "./report.mjs";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
const OSM_CREDIT = `Map data: &copy; <a href="${OSM_COPYRIGHT}" rel="noopener">OpenStreetMap</a> contributors`;
// The two web fonts, credited to their projects; each specimen page names the designers.
const TYPE_CREDIT = `Type: <a href="https://fonts.google.com/specimen/Hepta+Slab" rel="noopener">Hepta Slab</a> by the Hepta Slab Project Authors and <a href="https://fonts.google.com/specimen/Archivo" rel="noopener">Archivo</a> by the Archivo Project Authors, under the <a href="https://openfontlicense.org/" rel="noopener">SIL Open Font License</a>`;

const link = (l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.name)}</a>`;
const paradeLink = (r) => `<a href="${esc(paradeHash(r.id))}">${esc(r.name)}</a>`;
const timeWithUsual = (r) => `${esc(r.timeText)}${r.timeIsUsual ? " (usual time)" : ""}`;
const badge = (r) => `<span class="status status-${esc(r.status)}">${esc(r.statusLabel)}</span>`;
const FAT_TAG = `<span class="ft-tag">Fat Tuesday</span>`;

// The time as a short column. Only a time published for the season is set in the heavy type
// (strong); a time that is not published is plain, with words that say what it is: "2:00 pm" over
// "usual time", or "Time not published" over "historically 1:00 pm".
function timeCell(r) {
  if (r.stateWord) return `<span class="t-none">${esc(r.stateWord)}</span>`;
  if (typeof r.time !== "string") {
    return r.historicTimeText
      ? `<small>Time not published</small><span class="t-plain">historically ${esc(r.historicTimeText)}</span>`
      : `<span class="t-none">Time not published</span>`;
  }
  return r.timeIsUsual ? `<span class="t-plain">${esc(r.timeText)}</span><small>usual time</small>` : `<strong>${esc(r.timeText)}</strong>`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const atNoon = (iso) => new Date(`${iso}T12:00:00Z`);

// A date set large: the weekday in full, then "Feb 6" as the big line. Decoration for sighted
// readers; the same date is always in words nearby for screen readers.
function bigDate(iso, { lead = "", year = false } = {}) {
  const d = atNoon(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = WEEKDAYS[d.getUTCDay()];
  return `<span class="big-date" aria-hidden="true"><span class="dow">${esc(lead ? `${lead}, ${day}` : day)}</span><span class="md">${esc(`${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`)}</span>${year ? `<span class="yr">${esc(d.getUTCFullYear())}</span>` : ""}</span>`;
}

export const BEADS = `<div class="beads" aria-hidden="true"></div>`;
const backLink = (href, label) => `<p class="back"><a href="${esc(href)}">${esc(label)}</a></p>`;
const BACK = backLink("#/", "Back to all parades");

// The purple band each screen opens with: an optional way back, the screen's one h1, and what
// follows it. `beads` false leaves off the strand (the parade page pulls its date card up instead).
export function band(title, { back = "", sub = "", cls = "", beads = true } = {}) {
  return `<div class="band${cls ? ` ${cls}` : ""}">
${back}<h1>${esc(title)}</h1>${sub ? `\n${sub}` : ""}
</div>${beads ? `\n${BEADS}` : ""}`;
}

function filterForm({ cities, tags, filters, open }) {
  const f = filters ?? {};
  const chosen = new Set(f.tags ?? []);
  const on = (f.city ? 1 : 0) + chosen.size + (f.showPast ? 1 : 0);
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
<label class="chip"><input type="checkbox" name="past" value="1"${f.showPast ? " checked" : ""}> Show past parades</label>
</form>
</details>`;
}

// "Moved from Fri, Feb 5" or "Was set for Fri, Feb 5", under the name.
const stateLine = (r) => (r.stateLine ? `<span class="sub state-line">${esc(r.stateLine)}</span>` : "");

// The same-day status from the backend, when the page has one for this row (lib/status.mjs). The key lets
// the page write a newer age over the words without drawing the screen again.
const liveLine = (r) => {
  const line = lineOf(r);
  return line ? `<span class="sub state-line live-status" data-live-status="${esc(r.key)}">${esc(line.text)}</span>` : "";
};

// The source watcher's notes (data/watch.json) on a row. A page that changed is a reason to look,
// never news: the words say what the page did, not what the parade did.
const watchMonthDay = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const watchTail = (n) => (n.words === "cancel" ? " and now mentions a cancellation or a new date. Check it before you go." : ". Check it before you go.");
const watchText = (n) => `Its source page changed on ${watchMonthDay(n.changed)}${watchTail(n)}`;
// The row has room for one: a mention of a cancellation first, then the newest change.
const watchFirst = (notes) => [...notes].sort((a, b) => (a.words !== b.words ? (a.words === "cancel" ? -1 : 1) : a.changed > b.changed ? -1 : a.changed < b.changed ? 1 : 0))[0];
const watchRowLine = (r) => (r.watch?.length ? `<span class="sub state-line watch-line">${esc(watchText(watchFirst(r.watch)))}</span>` : "");
const watchPageLines = (row) => (row.watch ?? []).map((n) => `<p class="warn" data-watch>Its <a href="${esc(n.url)}" rel="noopener">source page</a> changed on ${esc(watchMonthDay(n.changed))}${esc(watchTail(n))}</p>`);

function listItem(r) {
  const behind = r.rollsBehind ? `<span class="behind">Rolls behind ${esc(r.rollsBehind.name)}</span>` : "";
  return `<li><a href="${esc(paradeHash(r.id))}">
<span class="when">${timeCell(r)}</span>
<span class="what"><span class="name">${esc(r.name)}</span><span class="sub"><span class="city">${esc(r.city)}</span>${badge(r)}</span>${stateLine(r)}${liveLine(r)}${watchRowLine(r)}${behind}</span>
</a></li>`;
}

// Cancelled and postponed parades of a day, in their own group.
function offGroup(day) {
  const off = day.off ?? [];
  if (off.length === 0) return [];
  return [`<h2>Cancelled or postponed</h2>`, `<ol class="parades">`, ...off.map(listItem), `</ol>`];
}

const SEE_DAY = "See the day";

// Rows come in date order; each date gets a heading with how far off it is, and a link to its day
// page when two or more of the shown rows fall on it.
function listGroups(rows) {
  const groups = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && last.date === r.date) last.rows.push(r);
    else groups.push({ date: r.date, first: r, rows: [r] });
  }
  return groups.map((g) => {
    const more = g.rows.length >= 2 ? `<a class="see-day" href="${esc(dayHash(g.date))}">${SEE_DAY}</a>` : "";
    return `<section class="day-group">
<div class="date-row"><h2>${esc(g.first.shortDateText)}</h2><span class="away">${esc(g.first.whenText)}</span>${g.first.isFatTuesday ? FAT_TAG : ""}${more}</div>
<ol class="parades">
${g.rows.map(listItem).join("\n")}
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
<span class="next-foot">${badge(r)}<span class="go">See the parade</span></span>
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
<p class="cal-key" aria-hidden="true"><span><i class="k1"></i>1 parade</span><span><i class="k2"></i>2 or 3</span><span><i class="k3"></i>4 or more</span>${fat ? `<span><i class="k4"></i>Fat Tuesday</span>` : ""}</p>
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
// `regionLine` is the link-reached line (linkRegionLine), under the band; `stale` is the line from lib/stale.mjs.
export function listView({ rows, cities, tags, filters, year, config, all = rows, filtersOpen = false, title = "Every parade on the Coast", otherRegions = false, notRolling = [], regionLine = "", stale = "" }) {
  const glance = seasonGlance(all, year);
  const next = nextParade(rows);
  const hero = [next ? nextCard(next) : "", glance ? `<p class="sub">${esc(glance.summaryText)}</p>` : ""].filter(Boolean).join("\n");
  const body = rows.length === 0
    ? `<div class="empty"><p>No parades match these filters.</p><button type="button" data-action="clear-filters">Clear filters</button></div>`
    : listGroups(rows);
  return `<section class="list">
${band(`${title}, ${year}`, { sub: hero, cls: "hero" })}
${regionLine ? `${regionLine}\n` : ""}${stale ? `<p class="note">${esc(stale)}</p>\n` : ""}<div class="list-tools">
${filterForm({ cities, tags, filters, open: filtersOpen })}
${FIRST_TIME_TILE}
</div>
${seasonCalendar(all)}
${rows.length > 0 ? TIME_KEY : ""}
${body}
${notRollingBlock(notRolling, year)}<div class="foot">
<p>${esc("Parades get moved and rained out: check each parade's source on the day.")}</p>
<p><a href="#/about">About, and what Confirmed and Expected mean</a></p>
${otherRegions ? `<p><a href="#/regions">Parades in other places</a></p>` : ""}
</div>
</section>`;
}

// The region picker: each place with parades, how many, and when they run.
// `saved` is the pack ids this phone holds; a place whose data is among them says so.
export function regionsView({ regions, current = null, config, saved = [] }) {
  const kept = (r) => (saved.includes(`region:${r.id}`) ? ", saved on this phone" : "");
  const item = (r) => `<li><a class="region-pick" href="${esc(regionHash(r.slug))}"${r.id === current ? ' aria-current="true"' : ""}><strong>${esc(r.name)}</strong> <span class="sub">${esc(`${r.count} ${r.count === 1 ? "parade" : "parades"}${regionSpan(r) ? `, ${regionSpan(r)}` : ""}${kept(r)}`)}</span></a></li>`;
  return `<section class="regions">
${band(`Where are you watching?`, { sub: `<p class="sub">${esc(config.name)}: the season's parades, with no signal needed.</p>`, cls: "hero" })}
<ul class="region-list">
${regions.map(item).join("\n")}
</ul>
<p>${esc("The page saves the place you pick, so it works with no signal. You can switch here at any time.")}</p>
</section>`;
}

const DAY_LAST = "Times are roll times, when the first float leaves. Parades get moved and rained out. Check each parade's source on the day.";

// One stop on the day's timeline. The space above it grows with the time since the last roll
// time, capped, so the order and the gaps read at a glance. A stop is a point: how long a parade
// takes to pass is not known.
function stripItem(r, gap) {
  return `<li${gap > 0 ? ` style="margin-top:${gap}px"` : ""}>
<span class="roll">${timeCell(r)}</span>
<span class="what">${paradeLink(r)}<span class="sub"><span class="city">${esc(r.city)}</span>${badge(r)}</span>${stateLine(r)}</span>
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
  const out = [`<section class="pair">`, `<h2>Two parades in one day</h2>`,
    `<form class="pair-form" data-form="pair">`, pairSelect("a", "First", day, pair[0]), pairSelect("b", "Second", day, pair[1]), `</form>`,
    `<ol class="pair-result">`, pairSide(result.first), pairSide(result.second), `</ol>`];
  if (result.gapText) out.push(`<p>${esc(result.gapText)}</p>`);
  // a gap worked out from two usual times is only as good as those times
  if (result.gapText && result.first.timeIsUsual && result.second.timeIsUsual) out.push(`<p class="note">Both are usual times, not published for ${esc(day.date.slice(0, 4))}.</p>`);
  if (result.sameTown) out.push(`<p>Both are in ${esc(result.first.town)}.</p>`);
  else if (result.driveText) out.push(`<p>${esc(result.driveText)}</p>`);
  out.push(`<p class="note">${esc(PAIR_NOTE)}</p>`, `</section>`);
  return out.join("\n");
}

// A day's heading: the date in words for everyone, set large for the eye.
function dayBand(day, { back = BACK, lead = "", sub = "" } = {}) {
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
  out.push(`<p class="warn">${esc(DAY_LAST)}</p>`, `</section>`);
  return out.join("\n");
}

const TODAY_TOOLS = `<ul class="rows today-tools">
<li><a class="go-bingo" href="#/bingo">Throw bingo<small>For the wait.</small></a></li>
<li><a class="go-parked" href="#/parked">Where I parked<small>For the walk back.</small></a></li>
</ul>`;

// Today: the day's parades, the ones still to roll first, with the tools for the wait. `day` is
// today's dayInfo; `nowMinutes` the time of day where the parades are; `next` the next parade
// still to come when today has none. It never says a parade is rolling: only when it is set to.
// `ready` is the ready strip, under the band when today has parades.
export function todayView({ day, nowMinutes, next = null, ready = "" }) {
  if (day.count === 0) {
    const out = [`<section class="today">`, band("Today", {}), `<div class="empty">`, `<p><strong>No parades today.</strong></p>`];
    if (next) out.push(`<p>${esc(`The next is ${next.shortDateText}, ${next.whenText.toLowerCase()}.`)}</p>`, `<p><a href="${esc(dayHash(next.date))}">See that day</a></p>`);
    else out.push(`<p>No more parades this season.</p>`);
    out.push(`</div>`, ...offGroup(day), TODAY_TOOLS, `</section>`);
    return out.join("\n");
  }
  const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const earlier = day.timed.filter((r) => minutesOf(r.time) < nowMinutes);
  const later = day.timed.filter((r) => minutesOf(r.time) >= nowMinutes);
  const fat = day.timed.concat(day.untimed).some((r) => r.isFatTuesday);
  const out = [`<section class="today">`, dayBand(day, { back: "", lead: "Today", sub: `<p class="sub day-summary">${fat ? `${FAT_TAG} ` : ""}${esc(day.summaryText)}</p>` }), ...(ready ? [ready] : [])];
  if (later.length > 0) out.push(`<h2>Still to roll today</h2>`, `<ol class="parades">`, ...later.map(listItem), `</ol>`);
  if (day.untimed.length > 0) out.push(`<h2>Time not published</h2>`, `<ol class="parades">`, ...day.untimed.map(listItem), `</ol>`);
  if (earlier.length > 0) out.push(`<h2>Set for earlier today</h2>`, `<ol class="parades earlier">`, ...earlier.map(listItem), `</ol>`);
  out.push(...offGroup(day));
  out.push(`<p class="note">Times are roll times, when the first float leaves. Where a parade is now shows on its page, from what people there saw.</p>`,
    TODAY_TOOLS, `<p class="warn">${esc("Parades get moved and rained out. Check each parade's source on the day.")}</p>`, `</section>`);
  return out.join("\n");
}

function sourcesBlock(links, checkedText, label = "Sources") {
  const parts = [];
  if (links.length > 0) parts.push(`<p>${esc(label)}: ${links.map(link).join(", ")}</p>`);
  if (checkedText) parts.push(`<p>Checked ${esc(checkedText)}.</p>`);
  return parts.join("\n");
}

// `mapLegend` is given only when the page has a map to show for this route. The block is complete
// without script: if the map cannot load, the glue swaps it for one sentence and the words remain.
export const MAP_RINGS = "Dashed rings: about 5, 10 and 15 minutes on foot from the route, in a straight line. An estimate.";

// The key under the map: a swatch for each thing drawn. Each estimate says so every time.
function mapKey(info) {
  const items = [`<li class="k-start">Start</li>`];
  if (!info.loop) items.push(`<li class="k-end">End</li>`);
  items.push(`<li class="k-route">Route${info.arrows ? ", arrows show the way" : ""}</li>`);
  if (info.boxedIn) items.push(`<li class="k-box" data-boxed-key>Boxed in <strong class="est">(estimate)</strong></li>`);
  if (info.wait) items.push(`<li class="k-wait1" data-wait-map>Shortest wait</li>`, `<li class="k-wait2" data-wait-map>Most time if late <strong class="est">(estimate)</strong></li>`);
  items.push(`<li class="k-ring" data-rings-note>5, 10, 15 min on foot <strong class="est">(estimate)</strong></li>`);
  return `<ul class="key" aria-hidden="true">${items.join("")}</ul>`;
}

function mapBlock(mapLegend, info) {
  return `<div class="map-block" data-map-block>
<div class="map-frame"><div class="map" data-map aria-label="Map of the route"></div>
<button type="button" data-action="locate">Where am I?</button></div>
${mapKey(info)}
<p class="map-legend" data-map-legend>${esc(mapLegend)}</p>
<p class="map-legend" data-rings-note>${esc(MAP_RINGS)}</p>
<p class="map-note" data-map-note role="status">Loading the map.</p>
</div>`;
}

export const MAP_FAILED = "The map could not be loaded. The route in words below is complete.";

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
  if (info.kind === "line" && mapLegend) {
    out.push(mapBlock(mapLegend, { loop: /starts and ends/.test(mapLegend), arrows: /Arrows show/.test(mapLegend), boxedIn: info.boxedIn, wait: Boolean(info.wait?.mapText) }));
  }
  if (info.legs.length > 0) {
    out.push(`<ol class="legs">`, ...info.legs.map((l) => `<li>${esc(l.text)}${l.span ? ` <span class="leg-span">(${esc(l.span)})</span>` : ""}</li>`), `</ol>`);
  }
  if (info.along) {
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

const PARKING_FIRST = "Only what a city, the transit authority or an organiser has published. This page does not know where there are free spaces.";
const PARKING_EMPTY = "No city, transit or organiser page has published closure, bus or towing details for this parade yet.";
const PARKING_RINGS = "The rings on the map are an estimate: about 5, 10 and 15 minutes on foot from the route, measured in a straight line. Real streets take longer.";
const DRAWN_RED = "Drawn on the map in red.";
const CLOSURE_UNREVIEWED = "The red lines were placed from the city's words and the street map. Not yet checked by someone who knows the area.";
const PARKING_LAST = "Closures and rules change. Check the source on the day.";

// One notice. What season it is from (and whether it is only reported) leads, as its own line,
// so a big closure time is never read without it.
function noticeItem(it, kind, seasonYear, drawn = false) {
  const label = [];
  if (it.reported) label.push("Reported:");
  if (it.lastSeasonYear !== null) label.push(`From the ${it.lastSeasonYear} season:`);
  const out = [`<div class="notice-item">`];
  if (label.length > 0) out.push(`<p class="season">${esc(label.join(" "))}</p>`);
  if (kind === "closure" && it.timeText) out.push(`<p class="big">${esc(`Streets close at ${it.timeText}.`)}</p>`);
  const mark = drawn && it.drawn ? ` <span data-closure-drawn>${esc(DRAWN_RED)}</span>` : "";
  out.push(`<p>${esc(it.lastSeasonYear !== null ? `${it.text} Not yet published for ${seasonYear}.` : it.text)}${mark}</p>`,
    `<div class="src">`, sourcesBlock(it.sourceLinks, it.checkedText), `</div>`, `</div>`);
  return out.join("\n");
}

const RULES_FIRST = "What the city or organiser posts for people watching this parade.";
const RULES_LAST = "Rules change. Check the source on the day, and follow what officers and signs say.";

// Lines that share their sources, checked date and season are shown as one list with the source
// given once; otherwise each line carries its own.
function noticeList(items, kind, seasonYear) {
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
    `<ul class="bring">${BRING.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`,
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

// Parking reports from people near the route: the two buttons on the day, the list, and what it is.
// `spots` are ready sentences ({ text }), nearest first. Always labelled as other people, unchecked.
export function parkingLive({ canReport, spots, note = "" }) {
  const out = [`<div class="park-live" data-park-live>`];
  if (canReport) {
    out.push(`<div class="actions">`,
      `<button type="button" data-action="park-report" data-state="full">Full here</button>`,
      `<button type="button" data-action="park-report" data-state="spaces">Spaces here</button>`,
      `</div>`);
  }
  out.push(`<div data-park-list role="status">`, parkingList({ spots, note }), `</div>`, `</div>`);
  return out.join("\n");
}

export function parkingList({ spots, note = "" }) {
  const out = [`<p>Reports from people here in the last 30 minutes:</p>`];
  if (note) out.push(`<p class="warn">${esc(note)}</p>`);
  out.push(spots.length ? `<ul class="rows park-list">${spots.map((s) => `<li>${esc(s.text)}</li>`).join("")}</ul>` : `<p>None yet.</p>`,
    `<p class="note">Not checked, and your own reports show here too. They fade after 30 minutes.</p>`);
  return out.join("\n");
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
  if (row.stateWord) return `<strong class="no-time">${esc(row.stateWord)}</strong>`;
  if (typeof row.time !== "string") {
    return `<strong class="no-time">Time not published</strong>${row.historicTimeText ? `<span class="usual">historically ${esc(row.historicTimeText)}</span>` : ""}`;
  }
  return row.timeIsUsual ? `<span class="t-plain">${esc(row.timeText)}</span><span class="usual">usual time</span>` : `<strong class="time">${esc(row.timeText)}</strong>`;
}

// A row with no date (a series not rolling this season) has only its Status row and sources.
function dateCard(row) {
  const out = [`<div class="ticket date">`];
  if (typeof row.date === "string") {
    out.push(`<div class="top">`, bigDate(row.date, { year: true }),
      `<p class="rel">${esc(row.rolling === false ? row.stateLine ?? row.stateWord : row.whenText)}${row.isFatTuesday ? ` ${FAT_TAG}` : ""}</p>`, `</div>`,
      `<div class="fact-row"><p class="fact-name">Time</p><p class="ticket-when"><span class="sr">${esc(row.dateText)}, </span>${ticketTime(row)}</p></div>`,
      `<div class="fact-row"><p class="fact-name">Label</p><p class="status-line">${badge(row)} <span>${esc(row.statusMeaning)}</span></p></div>`);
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
    out.push(sourcesBlock(row.sourceLinks, row.checkedText));
  }
  out.push(`</div>`, `</div>`);
  return out.join("\n");
}

const LOCAL_NOTE = "Your phone gives a position once, when you tap. It stays on this phone unless you send it by text.";
const SHARED_NOTE = "Your phone gives a position once, when you tap. Only how far along the route you are goes to the sightings service, with no name, and it is deleted within a day.";

// "Where is the parade?": what people saw, each with its age, and on the day the two buttons.
// `items` are ready sentences, newest first; `send` marks your own, which can be sent on.
// `shared` is true when taps also go to the sightings service, and the note says what is sent.
export function sightingsView({ items, canSee, note = "", crowdNote = "", shared = false }) {
  if (!canSee && items.length === 0 && !note && !crowdNote) return "";
  const out = [`<section class="sightings" data-sightings>`, `<h2>Where is the parade?</h2>`];
  if (note) out.push(`<p class="warn">${esc(note)}</p>`);
  if (canSee) {
    out.push(`<div class="actions">`,
      `<button type="button" data-action="see-front">I see the front</button>`,
      `<button type="button" data-action="see-end">I see the end</button>`,
      `</div>`,
      `<p class="note">${shared ? SHARED_NOTE : LOCAL_NOTE} Sightings are readings, not times: how fast a parade moves is not published.</p>`);
  }
  out.push(`<div data-sightings-list role="status">`, sightingsList({ items, canSee, crowdNote }), `</div>`, `</section>`);
  return out.join("\n");
}

export function sightingsList({ items, canSee, crowdNote = "" }) {
  const tail = crowdNote ? `<p class="note">${esc(crowdNote)}</p>` : "";
  if (items.length === 0) return (canSee ? `<p>No sightings yet.</p>` : "") + tail;
  const out = [`<ul class="rows sight-list">`];
  for (const it of items) {
    out.push(`<li>${it.label ? `<strong>${esc(it.label)}</strong> ` : ""}${esc(it.text)}${it.send === true ? ` <button type="button" data-action="send-sighting" data-kind="${esc(it.kind)}">Send it by text</button>` : ""}</li>`);
  }
  out.push(`</ul>`, tail);
  return out.join("\n");
}

// `ready` is the ready strip, directly under the date card.
export function paradeView({ row, routeInfo, config, spot, mapLegend, parking, rules, hasRings, dayOthers = 0, sightings = "", parkLive = "", krewe = null, places = null, ready = "" }) {
  const where = [`<span>${esc(row.city)}</span>`, ...row.tags.map((t) => `<span class="tag">${esc(TAG_LABELS[t] ?? t)}</span>`)];
  const sub = [`<p class="where">${where.join(" ")}</p>`];
  // The organiser is left out when the parade's name already says it.
  if (row.organiser && !String(row.name).includes(row.organiser)) sub.push(`<p class="organiser">${esc(row.organiser)}</p>`);
  const live = lineOf(row);
  const out = [`<article class="parade">`, band(row.name, { back: BACK, sub: sub.join("\n"), cls: "p-hero", beads: false }), dateCard(row),
    ...(ready ? [ready] : []),
    ...(live ? [`<p class="note" data-live-status="${esc(row.key)}">${esc(live.text)}</p>`] : []),
    ...watchPageLines(row),
    `<p class="warn">Parades get moved and rained out. Check the source on the day.</p>`];
  if (spot && Number.isFinite(spot.lat) && Number.isFinite(spot.lon)) {
    const onMap = routeInfo.kind === "line" && mapLegend ? " It is the blue square on the map, if it lies inside the map." : "";
    out.push(`<p class="spot">Someone shared a spot with you: ${esc(spot.lat.toFixed(4))}, ${esc(spot.lon.toFixed(4))}.${onMap}</p>`);
  }
  out.push(`<div class="actions">`,
    ...(canDownload(row) ? [`<button type="button" data-action="calendar">Add to calendar</button>`] : []),
    `<button type="button" data-action="share">Share this parade</button>`,
    `</div>`);
  if (dayOthers > 0 && typeof row.date === "string") {
    out.push(`<p class="also-day">Also this day: ${esc(dayOthers)} other ${dayOthers === 1 ? "parade" : "parades"}. <a href="${esc(dayHash(row.date))}">${SEE_DAY}</a>.</p>`);
  }
  if (sightings) out.push(sightings);
  if (row.rollsBehind) out.push(`<p class="order">Rolls behind ${paradeLink(row.rollsBehind)}</p>`);
  if (row.followedBy.length > 0) out.push(`<p class="order">Followed by ${row.followedBy.map(paradeLink).join(", ")}</p>`);
  const jumps = [["route", "Route"], ...(parking ? [["parking", "Parking"]] : []), ...(rules && !rules.empty ? [["rules", "Rules and help"]] : []), ["spot", "Your spot"]];
  out.push(`<nav class="jump" aria-label="On this page">${jumps.map(([to, label]) => `<button type="button" data-action="jump" data-to="${to}">${label}</button>`).join("")}</nav>`);
  out.push(routeBlock(routeInfo, mapLegend));
  if (parking) out.push(parkingBlock(parking, hasRings === true, parking.year ?? String(row.date).slice(0, 4), routeInfo.lots ?? null, parkLive));
  out.push(rulesBlock(rules, rules?.year ?? String(row.date).slice(0, 4)));
  if (krewe) out.push(kreweBlock(krewe));
  if (places) out.push(placesBlock(places));
  out.push(`<section class="spot-tools">`, `<h2>Your spot</h2>`, `<ul class="rows">`,
    `<li><button type="button" data-action="share-spot">Share my spot<small>Friends open this page at your point on the route.</small></button></li>`);
  // A series not rolling this season (date null) has no sign or card; their screens open only this season's rows.
  // A cancelled or postponed run has no sign either: it would print a date that will not roll.
  if (routeInfo.kind === "line" && row.date !== null) {
    if (row.rolling !== false) out.push(`<li><button type="button" data-action="make-sign">Window sign for this spot<small>A printable sign for a door on the route. No guessed time.</small></button></li>`);
    out.push(`<li><a class="card-link" href="${esc(cardHash(row.id))}">Route card for your own site<small>${esc(CARD_LINK)}</small></a></li>`);
  }
  out.push(`</ul>`, `</section>`);
  const fix = correctionsLink(config, row);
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

// The code another site pastes in: the card as an image, linking to the parade's page. Null until
// the page has its public address.
export function cardSnippet(config, row) {
  if (!config?.origin) return null;
  const base = config.origin.replace(/\/+$/, "");
  const alt = `Route of ${row.name}, ${row.city}. Dates, closures and parking on ${config.name}.`;
  return `<a href="${esc(`${base}/${paradeHash(row.id)}`)}"><img src="${esc(`${base}/card/${row.id}.svg`)}" alt="${esc(alt)}" width="600" height="400" style="max-width:100%;height:auto"></a>`;
}

export function cardView({ row, config }) {
  const snippet = cardSnippet(config, row);
  const out = [`<section class="card-page">`, band(`Route card: ${row.name}`, { back: backLink(paradeHash(row.id), `Back to ${row.name}`) }),
    `<p class="lead">${esc(CARD_ABOUT)}</p>`,
    `<p class="card-frame"><img class="route-card" src="card/${esc(row.id)}.svg" alt="${esc(`Route of ${row.name}, ${row.city}`)}" width="600" height="400"></p>`];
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

export function aboutView({ config, build, counts, year = null, region = null, regions = [], offlineUi = false }) {
  const meanings = ["confirmed", "expected"]
    .map((k) => `<li><span class="status status-${k}">${esc(STATUS[k].label)}</span> <span>${esc(STATUS[k].meaning)}</span></li>`);
  const share = counts.total > 0 ? Math.round((counts.confirmed / counts.total) * 100) : 0;
  return `<section class="about">
${band(`About ${config.name}`, { back: BACK, sub: `<p class="sub">${esc(config.tagline)}</p>` })}
<h2>What the labels mean</h2>
<ul class="meanings">
${meanings.join("\n")}
</ul>
${year ? `<p>${esc(`${year} season. Dates marked Expected are not yet confirmed on the organiser's or the city's page.`)}</p>\n` : ""}<h2>This season so far</h2>
<div class="count-bar" aria-hidden="true"><span style="width:${share}%"></span></div>
<p>${esc(`${counts.total} parades${region ? ` in ${region.name}` : ""}: ${counts.confirmed} confirmed, ${counts.expected} expected`)}</p>
<h2>About this page</h2>
${regions.length > 1 ? `<p>Places on this page:</p>
<ul>${regions.map((r) => `<li>${esc(r.name)}</li>`).join("")}</ul>
<p><a href="#/regions">Switch place</a></p>
` : ""}<p>This page is not run by any krewe, city or carnival association.</p>
<p>Your position never leaves your phone unless you tap to send a sighting or a parking report. A sighting sends only how far along the route you are; a parking report sends a spot rounded to about 100 metres. Neither carries your name, and both are deleted within a day.</p>
${offlineUi ? `<p>Works with no signal for what this phone has saved. <a href="${esc(savedHash())}">See what is saved</a></p>` : "<p>Works with no signal once it has loaded once.</p>"}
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

export function pageTitle(route, row, config) {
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

// The install invite (behind offline-ui), for `kind` from inviteFor: iPhone steps (Apple's), the
// Android install button when the browser gave one, else the menu words (not checked on Samsung
// Internet or Firefox). Each can be dismissed. `name` is the app's short name.
export function inviteView(kind, { name = "Mambo" } = {}) {
  const say = (text, button = "") => `<div class="note" data-invite="${kind}">
<p>${esc(text)}</p>
<div class="actions">${button}<button type="button" data-action="dismiss-invite">Dismiss</button></div>
</div>`;
  if (kind === "ios") return say("Keep it for parade day: tap Share, then Add to Home Screen. If you do not see it, tap Edit Actions.");
  if (kind === "android-prompt") return say("Keep it for parade day.", `<button type="button" data-action="install-app">Install ${esc(name)}</button>`);
  if (kind === "android-menu") return say("Keep it for parade day: open the browser menu, then Install app or Add to Home screen.");
  return "";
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

// The ready check (lib/offline.mjs readiness or dayReadiness): one line, its one action, and a
// detail that opens under it. `open` keeps the detail open across a redraw; `sources` are the
// parade's own sources, named in the reminder on a parade day. The page finds the pieces by their
// data attributes: [data-ready-line] is rewritten in place while a save runs.
export function readyStripView(r, { open = false, sources = [], invite = null } = {}) {
  const a = r.action;
  // The at-risk strip already gives the iPhone steps; they are not said twice. The invite is one
  // block: a second line under the strip right after a save, else a line of the detail.
  const said = a?.kind === "steps";
  const inviteLine = invite?.line && !(said && invite.line === "ios") ? inviteView(invite.line, invite) : "";
  const inviteDetail = !inviteLine && invite?.detail && !(said && invite.detail === "ios") ? inviteView(invite.detail, invite) : "";
  const button = !a || a.kind === "steps" ? ""
    : a.kind === "copy-link" ? `<button type="button" data-action="copy-link">${esc(a.label)}</button>`
      : `<button type="button" data-action="save-packs" data-packs="${esc(a.packs.join(" "))}">${esc(a.label)}</button>`;
  const toggle = `<button type="button" data-action="toggle-ready" aria-expanded="${open ? "true" : "false"}" aria-controls="ready-detail">Details</button>`;
  const parts = r.parts.map((p) => `<li><span aria-hidden="true">${p.ok ? "&#10003;" : "&#10007;"}</span> ${esc(p.label)}<span class="sr">${p.ok ? ", saved" : ", not saved"}</span></li>`);
  const notes = r.notes.map((n) => `<li>${esc(n)}${n === PARADE_DAY_NOTE && sources.length > 0 ? ` ${sources.map(link).join(", ")}` : ""}</li>`);
  return `<div class="notice ready-strip" data-ready data-state="${esc(r.state)}">
<p data-ready-line>${esc(r.line)}</p>
<div class="actions">${button}${toggle}</div>
${a?.kind === "steps" ? `<p class="note" data-ready-steps>${esc(a.text)}</p>\n` : ""}${inviteLine ? `${inviteLine}\n` : ""}<ul id="ready-detail"${open ? "" : " hidden"}>
${[...parts, ...notes, ...(inviteDetail ? [`<li>${inviteDetail}</li>`] : [])].join("\n")}
</ul>
</div>`;
}

// What this phone has saved (savedList), each with Remove. The drawing code has no button: it goes
// with the last map. `estimate` is the browser's storage figure, `persisted` whether the phone
// promised to keep it.
export function savedView(list, { persisted = null, estimate = null, built, timeZone = "UTC" } = {}) {
  const items = list.filter((i) => i.packs.length > 0);
  const code = list.find((i) => i.kind === "code");
  const day = listDate(built, timeZone);
  const out = [`<section class="saved">`, band("Saved on this phone", { back: BACK })];
  if (items.length > 0) {
    out.push(`<ul class="rows">`, ...items.map((i) => `<li><button type="button" data-action="remove-packs" data-packs="${esc(i.packs.join(" "))}">Remove ${esc(i.title)}<small>${esc(i.detail)}</small></button></li>`), `</ul>`);
  } else {
    out.push(`<p>Nothing is saved on this phone yet.</p>`);
  }
  if (code) out.push(`<p class="note">${esc(`${code.title}: ${code.detail}.`)}</p>`);
  if (typeof estimate?.usage === "number") out.push(`<p>${esc(`About ${sizeText(estimate.usage)} in use on this phone.`)}</p>`);
  if (persisted === true) out.push(`<p class="note">${esc(STORAGE_KEPT)}</p>`);
  else if (persisted === false) out.push(`<p class="note">${esc(STORAGE_NOT_KEPT)}</p>`);
  if (day) out.push(`<p class="note">${esc(`List from ${day}.`)}</p>`);
  out.push(`</section>`);
  return out.join("\n");
}

// Shown only when a complete newer copy is waiting on this phone; `built` is that copy's build time.
export function updateBarView({ built, timeZone = "UTC" } = {}) {
  const day = listDate(built, timeZone);
  return `<div class="notice" role="note">
<p>${esc(day ? `A newer parade list (from ${day}) is ready.` : "A newer parade list is ready.")}</p>
<button type="button" data-action="reload">Switch now</button>
</div>`;
}

// A place reached by a link is shown for this visit only: keeping it is a pick, and home is one tap away.
export function linkRegionLine({ region, home = null }) {
  const back = home && home.id !== region.id ? `\n<a href="${esc(regionHash(home.slug))}">${esc(`Back to ${home.shortName ?? home.name}`)}</a>` : "";
  return `<div class="notice" role="note">
<p>${esc(`Viewing ${region.shortName ?? region.name}.`)}</p>
<div class="actions"><button type="button" data-action="keep-region" data-region="${esc(region.id)}">Keep it on this phone</button>${back}</div>
</div>`;
}

// A region's data could not be read: no signal, and this phone has not saved that place.
export const regionFailedView = () => `<p>${esc("This place is not saved on this phone. Get a signal and try again.")}</p>`;

// `w` is what is being sent: "report" for a mistake, "message" for something to be added.
const fixStatus = (status, w) => ({
  sent: w === "report" ? "Thanks. Your report was sent." : "Thanks. It was sent. Someone reads it and checks the link before anything is added.",
  saved: `No signal, or the report service is down. Your ${w} is saved on this phone and will be offered again when you open this page.`,
  busy: `Too many reports just now. Your ${w} is saved on this phone. Try again in a few minutes.`,
  refused: `The ${w} could not be accepted. Check the fields and try again.`,
  check: "The check could not be completed. Try again with a signal.",
  unsaved: `The ${w} could not be saved on this phone.`,
})[status] ?? null;

const fieldError = (errors, name) =>
  errors?.[name] ? `\n<p class="field-error" role="alert">${esc(errors[name])}</p>` : "";

// What each form asks for, beyond the shared warning and link.
const FORMS = {
  fix: { title: "Something wrong?", lead: "Tell us what is wrong with this parade's entry. Someone reads every report before anything is changed.", link: "A link that shows the right answer (optional)", button: "Send report", sent: "the parade, your choice, your words and your link" },
  "krewe-card": { title: "Your krewe's card", lead: "For the krewe that puts on this parade: a short card people can read while they wait. It is added by hand after the link is checked, for this season.", link: "A link to the krewe's own page or post, so it can be checked", button: "Send the card", sent: "the parade, what you typed and your link" },
  "open-place": { title: "Open during the parade?", lead: "For a business on or near the route: say what you offer people on parade day. It is added by hand after the link is checked, for this season only.", link: "A link to the business's own page or map listing, so it can be checked", button: "Send it", sent: "the parade, what you typed and your link" },
};

// The trap sits off screen, not display:none, so a bot that fills every visible-to-markup field
// fills it too. Screen readers and keyboards skip it. `form` is "fix", "krewe-card" or "open-place".
export function fixView({ row, config, draft = {}, errors = {}, status = null, form = "fix" }) {
  const d = draft ?? {};
  const f = FORMS[form] ?? FORMS.fix;
  const out = [
    `<section class="fix">`,
    band(f.title, { back: backLink(paradeHash(row.id), `Back to ${row.name}`), sub: `<p class="sub fix-parade">${esc(row.name)}</p>` }),
    `<p>${esc(f.lead)}</p>`,
    `<p class="warn">Do not put anyone's name, phone number or email here. We ask for no contact details, so we cannot reply.</p>`,
    `<form data-form="fix" novalidate>`,
  ];
  if (form === "fix") {
    // A queued submission reopened here (the bot check needs the form) keeps its own kind.
    const kinds = [...REPORT_KINDS, ...SUBMIT_KINDS.filter((k) => k.id === d.kind)];
    out.push(`<label>What is it about?<select name="kind">`,
      ...kinds.map((k) => `<option value="${esc(k.id)}"${d.kind === k.id ? " selected" : ""}>${esc(k.label)}</option>`),
      `</select></label>${fieldError(errors, "kind")}`,
      `<label>What is wrong?<textarea name="text" maxlength="${LIMITS.text}" rows="5" required>${esc(d.text)}</textarea></label>${fieldError(errors, "text")}`);
  } else {
    for (const fl of SUBMIT_FIELDS[form]) {
      out.push(`<label>${esc(fl.label)}<input name="${esc(fl.name)}" maxlength="${fl.max}" value="${esc(d[fl.name])}"${fl.digits ? ` inputmode="numeric"` : ""} autocomplete="off"${fl.needed ? " required" : ""}></label>${fieldError(errors, fl.name)}`);
    }
    if (form === "open-place") {
      const ticked = Array.isArray(d.offers) ? d.offers : [];
      out.push(`<fieldset class="offers"><legend>What you offer on parade day</legend>`,
        ...PLACE_OFFERS.map((o) => `<label class="tick"><input type="checkbox" name="offers" value="${esc(o.id)}"${ticked.includes(o.id) ? " checked" : ""}> ${esc(o.label)}</label>`),
        `</fieldset>${fieldError(errors, "offers")}`);
    }
    if (errors.text) out.push(fieldError(errors, "text"));
  }
  out.push(`<label>${esc(f.link)}<input name="source" type="url" maxlength="${LIMITS.source}" value="${esc(d.source)}" inputmode="url" autocomplete="off"${form === "fix" ? "" : " required"}></label>${fieldError(errors, "source")}`,
    `<div class="trap" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>`);
  if (config?.turnstileSiteKey) {
    out.push(`<div data-turnstile></div>`, `<p class="check-note">This check comes from Cloudflare and needs a signal.</p>`);
  }
  out.push(`<button type="submit">${esc(f.button)}</button>`, `</form>`);
  const said = status ? fixStatus(status, form === "fix" ? "report" : "message") : null;
  if (said) out.push(`<p role="status">${esc(said)}</p>`);
  out.push(
    `<p class="fix-sent">What is sent: ${esc(f.sent)}. Nothing about you or your phone is added. This page does not keep your network address.</p>`,
    `</section>`,
  );
  return out.join("\n");
}

export function unsentBarView(count) {
  return `<div class="notice" role="note">
<p>You have ${esc(count)} unsent report${count === 1 ? "" : "s"} saved on this phone.</p>
<button type="button" data-action="send-queued">Send now</button>
<button type="button" data-action="discard-queued">Discard</button>
</div>`;
}

const SIGN_NO_ORIGIN = "The code to scan appears here once this page has its public address.";

// A printable sign for one door on the route: the parade, its date with label and source, the
// roll time, how far along the route the door is, and a code that opens the page at that spot.
// `door` comes from doorText (lib/along.mjs); no clock time is guessed for the door.
export function signView({ row, config, spot, door }) {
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
  const target = config?.origin ? absolute(config, spotHash(row.id, spot.lat, spot.lon)) : null;
  if (target) {
    out.push(`<div class="sign-code">${qrSvg(target, { size: 180, label: `Code that opens ${config.name} at this spot` })}<p>Scan for the route, closures and parking: ${esc(config.name)}.</p></div>`);
  } else {
    out.push(`<p class="sign-code-slot no-print">${esc(SIGN_NO_ORIGIN)}</p>`);
  }
  out.push(`<p class="sign-foot">${esc(config.name)}</p>`, `</div>`,
    `<div class="actions no-print"><button type="button" data-action="print">Print this sign</button></div>`,
    `<p class="note no-print">Made from where your phone was. It never left your phone.</p>`, `</section>`);
  return out.join("\n");
}
