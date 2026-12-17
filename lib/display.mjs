// Display mode for a TV (flag "display"): today's parades in one region as a board that stays up all
// day. Pure and browser-safe; site/display.mjs reads, polls and redraws. Nothing here works out a
// clock time: it words what a source posted, what a keyed hand set and what people on the route saw.
import { paradeRows, dayInfo, nextParade, formatDate } from "./view-model.mjs";
import { statusIndex, statusLine } from "./status.mjs";
import { distanceWords } from "./distance-words.mjs";
import { ageText, TRUSTED_WORDS, TRUSTED_DEFAULT } from "./live-words.mjs";
import { SHOW_MS, liveWindow } from "./live.mjs";
import { routeIsAmbiguous } from "./route-geometry.mjs";
import { qrSvg } from "./qr.mjs";
import { pageUrl, regionUrl } from "./links.mjs";
import { regionPath } from "./regions.mjs";
import { esc, band, badge, addressInWords } from "./views.mjs";

const MILE = 1609.344;
const MAY_MOVE_MS = 15 * 60000;
// The live window opens 90 minutes before a start; a reload waits until two hours before it.
const EARLIER_THAN_WINDOW_MS = 30 * 60000;
// A page code on a screen read from across a room: more than this many runs and one region code stands in.
export const MAX_RUN_CODES = 3;

const NO_PARADES = "No parades today.";
const CHECK = "Check the source on the day.";

const clock = (ms, timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(ms).replace(/\s/g, " ").toLowerCase();

// "No more parades this season." or "Next: Sat Feb 27, The King's Parade, in 23 days."
export function nextLine(next) {
  if (!next) return "No more parades this season.";
  const when = next.daysAway === 1 ? "tomorrow" : `in ${next.daysAway} days`;
  return `Next: ${next.shortDateText.replace(",", "")}, ${next.name}, ${when}.`;
}

// The front reading as the live layer gives it, worded for a wall: where, how many reports, how old.
// One report is muted and says it is not checked. `receivedAt` is when this phone got the answer, so
// the age keeps growing between reads. Null when there is no reading.
export function frontReading(front, { receivedAt, nowMs, loop = false }) {
  if (!front) return null;
  const age = front.age + Math.max(0, Math.floor((nowMs - receivedAt) / 1000));
  const where = loop ? "on this stretch" : `${distanceWords(front.miles * MILE)} along`;
  const ago = ageText(age / 60);
  const old = age * 1000 >= MAY_MOVE_MS;
  const tail = old ? " It may have moved since." : "";
  if (front.basis === "trusted") return { text: `${TRUSTED_WORDS[front.label] ?? TRUSTED_DEFAULT}. Front ${where}, ${ago}.${tail}`, muted: old, last: false };
  const single = front.basis === "single" || front.count === 1;
  const count = single ? "1 report, not checked" : `${front.count} reports`;
  if (age * 1000 > SHOW_MS) return { text: `Last report: front ${where}, ${count}, ${ago}.${tail}`, muted: true, last: true };
  return { text: `Front ${where}, ${count}, ${ago}.${tail}`, muted: single || old, last: false };
}

// The newest posted closure time for a run, with its source: the current season's first, one from an
// earlier season only when nothing newer has a time, and then it says so.
function closureOf(noticesFor, row, season) {
  const group = noticesFor(row, season).groups.find((g) => g.kind === "closure");
  const timed = (group?.items ?? []).filter((it) => it.timeText);
  if (timed.length === 0) return null;
  const it = [...timed].sort((a, b) => (a.lastSeasonYear !== null) - (b.lastSeasonYear !== null) || a.reported - b.reported)[0];
  const lead = [it.reported ? "Reported:" : "", it.lastSeasonYear !== null ? `From the ${it.lastSeasonYear} season, not yet published for ${season}:` : ""].filter(Boolean).join(" ");
  const names = it.sourceLinks.map((l) => l.name).join("; ");
  return { text: `Streets close at ${it.timeText}.`, source: names ? `${names}.` : "", checked: it.checkedText ? `Checked ${it.checkedText}.` : "", lead };
}

function timeOf(r) {
  if (r.stateWord) return { timeText: r.stateWord, published: false };
  if (typeof r.time !== "string") return { timeText: r.timeText, published: false };
  return r.timeIsUsual ? { timeText: `${r.timeText} (usual time)`, published: false } : { timeText: r.timeText, published: true };
}

const stateOf = (r) => (r.stateWord ? (r.stateLine ? `${r.stateWord}. ${r.stateLine}.` : r.stateWord) : r.stateLine);

// The board's facts for today. `live` is { <occurrence key>: { answer, receivedAt } } as site/display.mjs
// keeps it; `statuses` is the status reader's { <key>: status }; `noSignalSince` is ms of the first
// failed read since the last good one, or null; `updatedMs` is the last good read.
export function displayModel({ region, data, season, today, nowMs, timeZone, noticesFor, routes = {}, live = {}, statuses = {}, updatedMs = nowMs, noSignalSince = null }) {
  const rows = paradeRows(data, season, today);
  const day = dayInfo(rows, today);
  const index = statusIndex(statuses);
  const runs = [...day.timed, ...day.untimed, ...(day.off ?? [])].map((r) => {
    const feature = routes[r.routeGroup];
    const got = live[r.key];
    const rolling = r.rolling !== false;
    const loop = Boolean(feature) && (feature.properties?.directionKnown === false || routeIsAmbiguous(feature));
    const banner = index[r.key] ? statusLine(index[r.key], nowMs) : null;
    return {
      key: r.key, id: r.id, name: r.name, place: r.city, ...timeOf(r), label: r.statusLabel, status: r.status, rolling,
      stateText: stateOf(r), closure: closureOf(noticesFor, r, season), banner,
      reading: rolling && got?.answer ? frontReading(got.answer.front, { receivedAt: got.receivedAt, nowMs, loop }) : null,
    };
  });
  return {
    regionName: region.name, slug: region.slug, path: regionPath(region), dateText: formatDate(today), runs,
    empty: runs.length === 0 ? `${NO_PARADES} ${nextLine(nextParade(rows, 1))}` : null,
    updatedText: `Updated ${clock(updatedMs, timeZone)}.`,
    noSignal: noSignalSince === null ? null : `No signal since ${clock(noSignalSince, timeZone)}. Showing what was last read.`,
  };
}

// The statuses to show: the status list's, with each live read's own status winning for its run, as on
// the parade page (a read with no status takes the list's away).
export function mergeStatuses(statuses, live) {
  const out = { ...statuses };
  for (const [key, got] of Object.entries(live)) {
    if (!got?.answer) continue;
    if (got.answer.status) out[key] = got.answer.status;
    else delete out[key];
  }
  return out;
}

// True when a new version may take over now: no run today is inside the live window or the two hours
// before it, and a run with no published time keeps the whole day busy.
export function quietForReload({ rows, today, nowMs, timeZone }) {
  return !rows.some((r) => {
    if (r.date !== today || r.rolling === false) return false;
    const win = liveWindow({ date: r.date, time: typeof r.time === "string" ? r.time : null }, timeZone);
    return nowMs >= win.pollFrom - EARLIER_THAN_WINDOW_MS && nowMs < win.until;
  });
}

function timeCell(r) {
  if (r.published) return `<strong class="time">${esc(r.timeText)}</strong>`;
  return `<span class="t-plain">${esc(r.timeText)}</span>`;
}

function code(config, href, name, size) {
  if (!config?.origin) return "";
  return qrSvg(href, { size, label: `Code that opens ${name}` });
}

function ticket(r, config, withCode) {
  const out = [`<div class="ticket" data-run="${esc(r.key)}">`, `<div class="top"><h2>${esc(r.name)}</h2><p class="where"><span>${esc(r.place)}</span></p></div>`,
    `<div class="fact-row"><p class="fact-name">Time</p><p class="ticket-when">${timeCell(r)}</p></div>`,
    `<div class="fact-row"><p class="fact-name">Label</p><p class="status-line">${badge({ status: r.status, statusLabel: r.label })}</p></div>`];
  if (r.stateText) out.push(`<div class="fact-row"><p class="fact-name">Status</p><p class="state-text">${esc(r.stateText)}</p></div>`);
  const row = (name, body) => out.push(`<div class="fact-row"><p class="fact-name">${name}</p>${body}</div>`);
  if (r.banner) row("Update", `<p class="warn" data-status-banner>${esc(r.banner.text)}</p>`);
  if (r.closure) {
    row("Closure", `<div class="notice-item">${r.closure.lead ? `<p class="season">${esc(r.closure.lead)}</p>` : ""}<p class="big">${esc(r.closure.text)}</p>`
      + `<p class="note">${esc([r.closure.source, r.closure.checked].filter(Boolean).join(" "))}</p></div>`);
  }
  if (r.reading) row("Seen", `<p${r.reading.muted ? ` class="note"` : ""} data-reading>${esc(r.reading.text)}</p>`);
  if (withCode) {
    const svg = code(config, pageUrl(config, r.id), r.name, 160);
    if (svg) row("Scan", `<div class="sign-code">${svg}<p>${esc(addressInWords(config, r.id))}</p></div>`);
  }
  out.push(`</div>`);
  return out.join("\n");
}

// The board. `config` is the edition: its origin makes the codes, its name and maker close the page.
export function displayView(model, config) {
  const perRun = model.runs.length > 0 && model.runs.length <= MAX_RUN_CODES;
  const out = [`<section class="display" data-display>`, band(model.regionName, { sub: `<p class="sub">${esc(model.dateText)}</p>` })];
  if (model.noSignal) out.push(`<p class="warn" role="status" data-no-signal>${esc(model.noSignal)}</p>`);
  if (model.empty) out.push(`<div class="empty"><p><strong>${esc(model.empty)}</strong></p></div>`);
  for (const r of model.runs) out.push(ticket(r, config, perRun));
  if (!perRun) {
    const svg = code(config, regionUrl(config, model.path ?? model.slug), model.regionName, 200);
    if (svg) out.push(`<div class="sign-code">${svg}<p>${esc(`Scan for every parade in ${model.regionName}: ${new URL(config.origin).host}/${model.path ?? model.slug}`)}</p></div>`);
  }
  out.push(`<p class="warn">${CHECK}</p>`, `<p class="note" data-updated>${esc(model.updatedText)}</p>`,
    `<p class="sign-foot">${esc(config?.name ?? "")}${config?.about?.maker?.text ? ` &middot; ${esc(config.about.maker.text)}` : ""}</p>`, `</section>`);
  return out.join("\n");
}
