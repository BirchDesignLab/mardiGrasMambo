// Screens as HTML text. Pure: data in, a fragment out. Every value goes through esc().
import { STATUS, TAG_LABELS, formatDate, formatTime } from "./view-model.mjs";
import { paradeHash, dayHash, cardHash, spotHash, absolute, correctionsLink } from "./links.mjs";
import { qrSvg } from "./qr.mjs";
import { REPORT_KINDS, LIMITS } from "./report.mjs";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
const OSM_CREDIT = `Map data: &copy; <a href="${OSM_COPYRIGHT}" rel="noopener">OpenStreetMap</a> contributors`;

const link = (l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.name)}</a>`;
const paradeLink = (r) => `<a href="${esc(paradeHash(r.id))}">${esc(r.name)}</a>`;
const timeWithUsual = (r) => `${esc(r.timeText)}${r.timeIsUsual ? " (usual time)" : ""}`;

function filterForm({ cities, tags, filters }) {
  const f = filters ?? {};
  const chosen = new Set(f.tags ?? []);
  const options = [`<option value="">All cities</option>`]
    .concat(cities.map((c) => `<option value="${esc(c)}"${f.city === c ? " selected" : ""}>${esc(c)}</option>`));
  const boxes = tags.map((t) =>
    `<label><input type="checkbox" name="tag" value="${esc(t)}"${chosen.has(t) ? " checked" : ""}> ${esc(TAG_LABELS[t] ?? t)}</label>`);
  return `<form class="filters" data-form="filters">
<label>City <select name="city">
${options.join("\n")}
</select></label>
<div class="tag-boxes">
${boxes.join("\n")}
<label><input type="checkbox" name="past" value="1"${f.showPast ? " checked" : ""}> Show past parades</label>
</div>
</form>`;
}

function listItem(r) {
  const behind = r.rollsBehind ? `\n<span class="behind">Rolls behind ${esc(r.rollsBehind.name)}</span>` : "";
  return `<li><a href="${esc(paradeHash(r.id))}">
<span class="name">${esc(r.name)}</span>
<span class="city">${esc(r.city)}</span>
<span class="when">${esc(r.dateText)}, ${timeWithUsual(r)}</span>
<span class="away">${esc(r.whenText)}</span>
<span class="status status-${esc(r.status)}">${esc(r.statusLabel)}</span>${behind}
</a></li>`;
}

const SEE_DAY = "See the day";

// Rows come in date order; each date gets a heading, and a link to its day page when two or more
// of the shown rows fall on it.
function listGroups(rows) {
  const groups = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && last.date === r.date) last.rows.push(r);
    else groups.push({ date: r.date, dateText: r.dateText, rows: [r] });
  }
  return groups.map((g) => {
    const more = g.rows.length >= 2 ? ` <a class="see-day" href="${esc(dayHash(g.date))}">${SEE_DAY}</a>` : "";
    return `<div class="date-row"><h2>${esc(g.dateText)}</h2>${more}</div>\n<ol class="parades">\n${g.rows.map(listItem).join("\n")}\n</ol>`;
  }).join("\n");
}

export function listView({ rows, cities, tags, filters, year, config }) {
  const body = rows.length === 0
    ? `<p class="empty">No parades match these filters.</p>`
    : listGroups(rows);
  return `<section class="list">
<h1>${esc(config.name)}</h1>
${filterForm({ cities, tags, filters })}
<p class="season-note">${esc(`${year} season. Dates marked Expected are worked out from each parade's usual slot and are not yet published.`)}</p>
<p class="first-time"><a href="#/first-time">${esc(FIRST_TIME_LINK)}</a></p>
${body}
</section>`;
}

const BACK = `<p><a href="#/">Back to all parades</a></p>`;
const DAY_LAST = "Times are roll times, when the first float leaves. Parades get moved and rained out. Check each parade's source on the day.";

// "11 am", "12 pm": the label for a whole hour on the strip's scale. A late parade can push the
// scale past midnight (hour 24 or more), which reads "12 am", "1 am".
export const hourLabel = (h) => formatTime(`${String(((h % 24) + 24) % 24).padStart(2, "0")}:00`).replace(":00", "");

const percent = (fraction) => `${Number((fraction * 100).toFixed(1))}%`;

function stripItem(r) {
  return `<li>
<span class="roll">${esc(r.timeText)}${r.timeIsUsual ? " (usual time)" : ""}</span>
${paradeLink(r)}
<span class="city">${esc(r.city)}</span>
<span class="status status-${esc(r.status)}">${esc(r.statusLabel)}</span>
<span class="track" aria-hidden="true"><span class="marker" style="left:${percent(r.position)}"></span></span>
</li>`;
}

export function scaleRow(axis) {
  const span = axis.endHour - axis.startHour;
  // A scale with no width has one hour to show; dividing by its width would give NaN.
  if (!(span > 0)) return `<div class="scale" data-scale aria-hidden="true"><span style="left:0%">${esc(hourLabel(axis.startHour))}</span></div>`;
  const labels = [];
  // Few labels so they stay readable at phone width: first and last always, the ones between spaced out.
  const step = span <= 5 ? 1 : Math.ceil(span / 4);
  const hours = [];
  for (let h = axis.startHour; h < axis.endHour; h += step) {
    if (step === 1 || axis.endHour - h >= step) hours.push(h);
  }
  hours.push(axis.endHour);
  for (const h of hours) {
    labels.push(`<span style="left:${percent((h - axis.startHour) / span)}">${esc(hourLabel(h))}</span>`);
  }
  return `<div class="scale" data-scale aria-hidden="true">${labels.join("")}</div>`;
}

const PAIR_NOTE = "Only the roll times are known. How long each parade takes to pass is not.";

function pairSelect(name, label, day, chosen) {
  const options = [...day.timed, ...day.untimed]
    .map((r) => `<option value="${esc(r.id)}"${r.id === chosen ? " selected" : ""}>${esc(r.name)}, ${esc(r.timeText)}</option>`);
  return `<label>${esc(label)} <select name="${esc(name)}">
${options.join("\n")}
</select></label>`;
}

function pairSide(p) {
  return `<li><a href="${esc(paradeHash(p.id))}">${esc(p.name)}</a> <span class="city">${esc(p.town)}</span> <span class="roll">${esc(p.timeText)}</span> <span class="status">${esc(p.statusLabel)}</span></li>`;
}

// The double-header check. Shown only on a busy day. `pair` is the two chosen ids, `result` comes
// from doubleHeader.
export function pairBlock({ day, pair, result }) {
  if (!day.busy || !pair || !result) return "";
  const out = [`<section class="pair">`, `<h2>Two parades in one day</h2>`,
    `<form class="pair-form" data-form="pair">`, pairSelect("a", "First", day, pair[0]), pairSelect("b", "Second", day, pair[1]), `</form>`,
    `<ol class="pair-result">`, pairSide(result.first), pairSide(result.second), `</ol>`];
  if (result.gapText) out.push(`<p>${esc(result.gapText)}</p>`);
  if (result.sameTown) out.push(`<p>Both are in ${esc(result.first.town)}.</p>`);
  else if (result.driveText) out.push(`<p>${esc(result.driveText)}</p>`);
  out.push(`<p>${esc(PAIR_NOTE)}</p>`, `</section>`);
  return out.join("\n");
}

export function dayView({ day, config, pairBlock = "" }) {
  if (day.count === 0) {
    return `<section class="day">
<h1>${esc(day.dateText)}</h1>
<p>No parades on this day.</p>
${BACK}
</section>`;
  }
  const out = [`<section class="day">`, `<h1>${esc(day.dateText)}</h1>`, `<p class="day-summary">${esc(day.summaryText)}</p>`];
  if (day.timed.length > 0) {
    out.push(`<ol class="day-strip">`, ...day.timed.map(stripItem), `</ol>`, scaleRow(day.axis));
  }
  if (day.untimed.length > 0) {
    out.push(`<p>Time not published:</p>`, `<ul class="day-untimed">`,
      ...day.untimed.map((r) => `<li>${paradeLink(r)} <span class="city">${esc(r.city)}</span> <span class="status status-${esc(r.status)}">${esc(r.statusLabel)}</span></li>`), `</ul>`);
  }
  if (pairBlock) out.push(pairBlock);
  out.push(`<p class="warn">${esc(DAY_LAST)}</p>`, BACK, `</section>`);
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

function mapBlock(mapLegend) {
  return `<div class="map-block" data-map-block>
<div class="map" data-map aria-label="Map of the route"></div>
<p class="map-legend" data-map-legend>${esc(mapLegend)}</p>
<p class="map-legend" data-rings-note>${esc(MAP_RINGS)}</p>
<p><button type="button" data-action="locate">Show where I am on the map</button></p>
<p class="map-note" data-map-note role="status">Loading the map.</p>
</div>`;
}

export const MAP_FAILED = "The map could not be loaded. The route in words below is complete.";

function routeBlock(info, mapLegend) {
  const out = [`<section class="route">`, `<h2>${esc(info.heading)}</h2>`];
  if (info.kind === "line" && mapLegend) out.push(mapBlock(mapLegend));
  for (const line of info.lines) out.push(`<p>${esc(line)}</p>`);
  if (info.legs.length > 0) {
    out.push(`<ol class="legs">`, ...info.legs.map((l) => `<li>${esc(l.text)}${l.span ? ` <span class="leg-span">(${esc(l.span)})</span>` : ""}</li>`), `</ol>`);
  }
  if (info.lengthText) out.push(`<p>${esc(info.lengthText)}</p>`);
  if (info.along) {
    out.push(`<p>${esc(info.along.first)}</p>`,
      `<p><button type="button" data-action="how-far">How far along am I?</button></p>`,
      `<p class="along-note" data-along-note role="status"></p>`);
  }
  if (info.boxedIn) {
    out.push(`<h3>Boxed in while it runs</h3>`,
      `<p data-boxed-text data-no-map="${esc(info.boxedIn.textNoMap ?? info.boxedIn.text)}">${esc(info.boxedIn.text)}</p>`,
      `<p class="map-legend">${esc(info.boxedIn.note)}</p>`);
  }
  if (info.sun) {
    out.push(`<h3>${esc(info.sun.heading)}</h3>`, ...info.sun.lines.map((l) => `<p>${esc(l)}</p>`),
      `<ul class="sun-legs">`, ...info.sun.legs.map((l) => `<li>${esc(l.label)}: ${esc(l.text)}</li>`), `</ul>`,
      `<p class="map-legend">${esc(info.sun.note)}</p>`);
  }
  if (info.sitDown) {
    const s = info.sitDown;
    out.push(`<h3>${esc(s.heading)}</h3>`, `<p>${esc(s.first)}</p>`, `<ul class="sit-down">`, ...s.items.map((t) => `<li>${esc(t)}</li>`), `</ul>`,
      `<p class="map-legend" data-sit-text data-no-map="${esc(s.lastNoMap ?? s.last)}">${esc(s.last)}</p>`);
  }
  if (info.kind === "line") out.push(`<p class="credit">${OSM_CREDIT}</p>`);
  out.push(`</section>`);
  return out.join("\n");
}

const PARKING_FIRST = "Only what a city, the transit authority or an organiser has published. This page does not know where there are free spaces.";
const PARKING_EMPTY = "No city, transit or organiser page has published closure, bus or towing details for this parade yet.";
const PARKING_RINGS = "The rings on the map are an estimate: about 5, 10 and 15 minutes on foot from the route, measured in a straight line. Real streets take longer.";
const PARKING_LAST = "Closures and rules change. Check the source on the day.";

function noticeItem(it, kind, seasonYear) {
  const words = [];
  if (it.reported) words.push("Reported:");
  if (it.lastSeasonYear !== null) words.push(`From the ${it.lastSeasonYear} season:`);
  if (kind === "closure" && it.timeText) words.push(`Streets close at ${it.timeText}.`);
  words.push(it.text);
  if (it.lastSeasonYear !== null) words.push(`Not yet published for ${seasonYear}.`);
  return `<div class="notice-item">
<p>${esc(words.join(" "))}</p>
${sourcesBlock(it.sourceLinks, it.checkedText)}
</div>`;
}

const FIRST_TIME_LINK = "First time at a parade? What to bring, what the words mean, and the rules each city posts.";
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
${lead ? `<p>${esc(lead)}</p>` : ""}
<ul>${items.map((it) => `<li>${esc(it.text)}</li>`).join("")}</ul>
${sourcesBlock(first.sourceLinks, first.checkedText)}
</div>`;
}

// Posted rules and help lines on a parade page, then a link to the first-timer card.
function rulesBlock(rules, seasonYear) {
  const link = `<p><a href="#/first-time">${esc(FIRST_TIME_LINK)}</a></p>`;
  if (!rules || rules.empty) return `<section class="rules">\n${link}\n</section>`;
  const out = [`<section class="rules">`, `<h2>Rules and help on the route</h2>`, `<p>${esc(RULES_FIRST)}</p>`];
  for (const g of rules.groups) out.push(`<h3>${esc(g.heading)}</h3>`, noticeList(g.items, g.kind, seasonYear));
  out.push(`<p class="warn">${esc(RULES_LAST)}</p>`, link, `</section>`);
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
    `<h1>First time at a parade?</h1>`,
    `<p>This page is not official. The list of things to bring is common sense, not a rule from any city. The rules further down are what each city posts, with its source.</p>`,
    `<h2>What to bring</h2>`,
    `<ul class="bring">${BRING.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`,
    `<h2>Words you will hear</h2>`,
    `<dl class="words">${WORDS.map(([w, m]) => `<dt>${esc(w)}</dt><dd>${esc(m)}</dd>`).join("")}</dl>`,
    `<h2>What each city posts</h2>`,
  ];
  for (const c of posted.cities) {
    out.push(`<div class="posted-city">`, `<h3>${esc(c.city)}</h3>`, noticeList(c.items, "rule", year), `</div>`);
  }
  if (posted.cities.length === 0) out.push(`<p>No city has posted rules for parade-goers that this page has found.</p>`);
  if (posted.without.length > 0) {
    out.push(`<p>Nothing posted for parade-goers that this page has found: ${esc(posted.without.join(", "))}. That does not mean anything goes: follow what officers and signs say.</p>`);
  }
  out.push(
    `<p class="warn">Rules change from year to year. Check each parade's source on the day.</p>`,
    `<p>For the wait: <a href="#/bingo">throw bingo</a>. For the walk back: <a href="#/parked">where I parked</a>.</p>`,
    BACK,
    `</section>`,
  );
  return out.join("\n");
}

function parkingBlock(parking, hasRings, seasonYear) {
  const out = [`<section class="parking">`, `<h2>Parking and getting there</h2>`, `<p>${esc(PARKING_FIRST)}</p>`];
  for (const g of parking.groups) {
    out.push(`<h3>${esc(g.heading)}</h3>`, ...g.items.map((it) => noticeItem(it, g.kind, seasonYear)));
  }
  if (parking.empty) out.push(`<p>${esc(PARKING_EMPTY)}</p>`);
  if (hasRings) out.push(`<p data-rings-note>${esc(PARKING_RINGS)}</p>`);
  out.push(`<p class="warn">${esc(PARKING_LAST)}</p>`, `</section>`);
  return out.join("\n");
}

export function paradeView({ row, routeInfo, config, spot, mapLegend, parking, rules, hasRings, dayOthers = 0 }) {
  const out = [`<article class="parade">`, `<h1>${esc(row.name)}</h1>`, `<p class="city">${esc(row.city)}</p>`];
  if (row.organiser) out.push(`<p class="organiser">${esc(row.organiser)}</p>`);
  if (row.tags.length > 0) {
    out.push(`<ul class="tags">${row.tags.map((t) => `<li>${esc(TAG_LABELS[t] ?? t)}</li>`).join("")}</ul>`);
  }
  out.push(
    `<div class="date">`,
    `<p class="when">${esc(row.dateText)}, ${timeWithUsual(row)}</p>`,
    `<p><span class="status status-${esc(row.status)}">${esc(row.statusLabel)}</span> ${esc(row.statusMeaning)}</p>`,
  );
  // An expected row's note only repeats the label's meaning, so it is not shown twice.
  if (row.note && row.status !== "expected") out.push(`<p class="note">${esc(row.note)}</p>`);
  out.push(`</div>`, `<div class="sources">`);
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
  out.push(`<p class="warn">Parades get moved and rained out. Check the source on the day.</p>`, `</div>`);
  if (dayOthers > 0) {
    out.push(`<p class="also-day">Also this day: ${esc(dayOthers)} other ${dayOthers === 1 ? "parade" : "parades"}. <a href="${esc(dayHash(row.date))}">${SEE_DAY}</a>.</p>`);
  }
  if (row.rollsBehind) out.push(`<p>Rolls behind ${paradeLink(row.rollsBehind)}</p>`);
  if (row.followedBy.length > 0) out.push(`<p>Followed by ${row.followedBy.map(paradeLink).join(", ")}</p>`);
  out.push(routeBlock(routeInfo, mapLegend));
  if (parking) out.push(parkingBlock(parking, hasRings === true, parking.year ?? String(row.date).slice(0, 4)));
  out.push(rulesBlock(rules, rules?.year ?? String(row.date).slice(0, 4)));
  if (spot && Number.isFinite(spot.lat) && Number.isFinite(spot.lon)) {
    const onMap = routeInfo.kind === "line" && mapLegend ? " It is the blue square on the map, if it lies inside the map." : "";
    out.push(`<p class="spot">Someone shared a spot with you: ${esc(spot.lat.toFixed(4))}, ${esc(spot.lon.toFixed(4))}.${onMap}</p>`);
  }
  out.push(
    `<div class="actions">`,
    `<button type="button" data-action="calendar">Add to calendar</button>`,
    `<button type="button" data-action="share">Share this parade</button>`,
    `<button type="button" data-action="share-spot">Share my spot</button>`,
    ...(routeInfo.kind === "line" ? [`<button type="button" data-action="make-sign">Window sign for this spot</button>`] : []),
  );
  const fix = correctionsLink(config, row);
  if (fix) out.push(`<a href="${esc(fix)}">Something wrong?</a>`);
  out.push(`</div>`);
  if (routeInfo.kind === "line") out.push(`<p class="card-link"><a href="${esc(cardHash(row.id))}">${esc(CARD_LINK)}</a></p>`);
  out.push(`<p><a href="#/">Back to all parades</a></p>`, `</article>`);
  return out.join("\n");
}

const CARD_LINK = "Run a krewe, city or business site? Put this route on it.";
const CARD_ABOUT = "A picture of this route for a krewe's, city's or business's own site. It links back here, where the dates, closures and parking are kept. It shows no date, so it does not go out of date between seasons, and it says it is not official.";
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
  const out = [`<section class="card-page">`, `<h1>Route card: ${esc(row.name)}</h1>`, `<p>${esc(CARD_ABOUT)}</p>`,
    `<p><img class="route-card" src="card/${esc(row.id)}.svg" alt="${esc(`Route of ${row.name}, ${row.city}`)}" width="600" height="400"></p>`];
  if (snippet) {
    out.push(`<h2>Code to copy</h2>`, `<p>Paste this into your site's HTML.</p>`,
      `<textarea class="card-code" readonly rows="5" aria-label="Code to copy">${esc(snippet)}</textarea>`,
      `<div class="actions"><button type="button" data-action="copy-card">Copy the code</button></div>`);
  } else {
    out.push(`<p>${esc(CARD_NO_ORIGIN)}</p>`);
  }
  out.push(`<p><a href="${esc(paradeHash(row.id))}">Back to ${esc(row.name)}</a></p>`, `</section>`);
  return out.join("\n");
}

export function aboutView({ config, build, counts }) {
  const meanings = ["confirmed", "reported", "expected"]
    .map((k) => `<li><span class="status status-${k}">${esc(STATUS[k].label)}</span> ${esc(STATUS[k].meaning)}</li>`);
  return `<section class="about">
<h1>${esc(config.name)}</h1>
<p>${esc(config.tagline)}</p>
<p>This page is not official. It is not run by any krewe, city or carnival association.</p>
<h2>What the labels mean</h2>
<ul class="meanings">
${meanings.join("\n")}
</ul>
<p>Your position never leaves your phone.</p>
<p>Data built ${esc(/^\d{4}-\d{2}-\d{2}/.test(build.built ?? "") ? formatDate(build.built.slice(0, 10)) : build.built)}</p>
<p>${esc(counts.total)} parades: ${esc(counts.confirmed)} confirmed, ${esc(counts.reported)} reported, ${esc(counts.expected)} expected</p>
<p class="credit">${OSM_CREDIT}</p>
<p>Works with no signal once it has loaded once.</p>
<p><a href="#/">Back to all parades</a></p>
</section>`;
}

export function notFoundView() {
  return `<section class="not-found">
<p>That parade is not on the list.</p>
<p><a href="#/">Back to all parades</a></p>
</section>`;
}

export function pageTitle(route, row, config) {
  if (route?.view === "parade" && row) return `${row.name} | ${config.name}`;
  if (route?.view === "day" && route.date) return `${formatDate(route.date)} | ${config.name}`;
  if (route?.view === "bingo") return `Throw bingo | ${config.name}`;
  if (route?.view === "first-time") return `First time at a parade | ${config.name}`;
  if (route?.view === "parked") return `Where I parked | ${config.name}`;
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

export function updateBarView() {
  return `<div class="notice" role="note">
<p>A newer parade list is ready.</p>
<button type="button" data-action="reload">Reload</button>
</div>`;
}

const FIX_STATUS = {
  sent: "Thanks. Your report was sent.",
  saved: "No signal, or the report service is down. Your report is saved on this phone and will be offered again when you open this page.",
  busy: "Too many reports just now. Your report is saved on this phone. Try again in a few minutes.",
  refused: "The report could not be accepted. Check the fields and try again.",
  check: "The check could not be completed. Try again with a signal.",
  unsaved: "The report could not be saved on this phone.",
};

const fieldError = (errors, name) =>
  errors?.[name] ? `\n<p class="field-error" role="alert">${esc(errors[name])}</p>` : "";

// The trap sits off screen, not display:none, so a bot that fills every visible-to-markup field
// fills it too. Screen readers and keyboards skip it.
export function fixView({ row, config, draft = {}, errors = {}, status = null }) {
  const d = draft ?? {};
  const kinds = REPORT_KINDS.map((k) => `<option value="${esc(k.id)}"${d.kind === k.id ? " selected" : ""}>${esc(k.label)}</option>`);
  const out = [
    `<section class="fix">`,
    `<h1>Something wrong?</h1>`,
    `<p class="fix-parade">${esc(row.name)}</p>`,
    `<p><a href="${esc(paradeHash(row.id))}">Back to ${esc(row.name)}</a></p>`,
    `<p>${esc("Tell us what is wrong with this parade's entry. Someone reads every report before anything is changed.")}</p>`,
    `<p class="warn">Do not put your name, phone number or email here. We ask for no contact details, so we cannot reply.</p>`,
    `<form data-form="fix" novalidate>`,
    `<label>What is it about?<select name="kind">`,
    ...kinds,
    `</select></label>${fieldError(errors, "kind")}`,
    `<label>What is wrong?<textarea name="text" maxlength="${LIMITS.text}" rows="5" required>${esc(d.text)}</textarea></label>${fieldError(errors, "text")}`,
    `<label>A link that shows the right answer (optional)<input name="source" type="url" maxlength="${LIMITS.source}" value="${esc(d.source)}" inputmode="url" autocomplete="off"></label>${fieldError(errors, "source")}`,
    `<div class="trap" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>`,
  ];
  if (config?.turnstileSiteKey) {
    out.push(`<div data-turnstile></div>`, `<p class="check-note">This check comes from Cloudflare and needs a signal.</p>`);
  }
  out.push(`<button type="submit">Send report</button>`, `</form>`);
  if (status && FIX_STATUS[status]) out.push(`<p role="status">${esc(FIX_STATUS[status])}</p>`);
  out.push(
    `<p class="fix-sent">What is sent: the parade, your choice, your words and your link. Nothing about you or your phone is added. This page does not keep your network address.</p>`,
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
  const out = [`<section class="sign">`, `<p class="sign-kicker">Parade route</p>`, `<h1>${esc(row.name)}</h1>`,
    `<p class="sign-when">${esc(row.dateText)}, ${timeWithUsual(row)}</p>`,
    `<p><span class="status status-${esc(row.status)}">${esc(row.statusLabel)}</span> ${esc(row.statusMeaning)}</p>`];
  if (door === null) {
    out.push(`<p class="warn">This spot is too far from the route to make a sign for it. Stand by the route and try again.</p>`,
      `<p class="no-print"><a href="${esc(paradeHash(row.id))}">Back to ${esc(row.name)}</a></p>`, `</section>`);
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
    out.push(`<p class="no-print">${esc(SIGN_NO_ORIGIN)}</p>`);
  }
  out.push(`<p class="sign-foot">${esc(config.name)}. Not official.</p>`,
    `<div class="actions no-print"><button type="button" data-action="print">Print this sign</button></div>`,
    `<p class="no-print">Made from where your phone was. It never left your phone.</p>`,
    `<p class="no-print"><a href="${esc(paradeHash(row.id))}">Back to ${esc(row.name)}</a></p>`, `</section>`);
  return out.join("\n");
}
