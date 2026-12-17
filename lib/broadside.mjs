// Printed season sheets: one page per region at /print/<slug>/, one sheet per town. Pure, no DOM, no network.
import { regionUrl } from "./links.mjs";
import { regionPath } from "./regions.mjs";
import { today as zoneToday } from "./occurrences.mjs";
import { qrSvg } from "./qr.mjs";
import { formatDate, paradeRows, shortDate } from "./view-model.mjs";
import { band, esc } from "./views.mjs";

const MAKER = "Made by Birch Design Lab";
const CHECK_LINE = "Parades get moved and rained out. Check on the day.";
const WORKED_OUT = "Expected: worked out from the parade's usual day, not yet published.";
const REPORTED = "Expected: reported by news or tourism sources, not yet confirmed by the organizer or the city.";

// A town's fragment key, from its name alone: region places carry no stored key. Two places in one region must not share one.
export const placeKey = (place) => String(place).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// "Dec 9, 2026": a date with its year, for the checked line.
const fullDate = (iso) => formatDate(iso).slice(5);
// "Sat Jan 2": the row's date.
const rowDate = (iso) => shortDate(iso).replace(",", "");

function stateText(r) {
  if (r.state === "cancelled") return "Canceled";
  if (r.state === "moved") return `Moved from ${rowDate(r.movedFrom)}`;
  if (r.state === "postponed") return `Postponed, was set for ${rowDate(r.movedFrom)}. No new date published yet.`;
  return null;
}

function checkedLine(rows) {
  const written = [...new Set(rows.filter((r) => !r.computed && r.checked).map((r) => r.checked))].sort();
  if (written.length === 0) return "No date on this sheet has been checked yet.";
  if (written.length === 1) return `Checked ${fullDate(written[0])}.`;
  return `Every date on this sheet was checked between ${fullDate(written[0])} and ${fullDate(written.at(-1))}.`;
}

function expectedNote(rows) {
  const expected = rows.filter((r) => r.status === "expected");
  if (expected.length === 0) return null;
  return expected.some((r) => r.computed) ? WORKED_OUT : REPORTED;
}

// The season's runs grouped by town, in the region's own town order. A town with no run gets no sheet.
export function townSheets({ region, events, sources = {}, season, today }) {
  const mine = events.filter((e) => e.region === region.id);
  const rows = paradeRows({ events: mine, sources }, season, today);
  const places = [...region.places, ...[...new Set(mine.map((e) => e.place))].filter((p) => !region.places.includes(p)).sort()];
  const keys = new Map();
  for (const place of places) {
    const key = placeKey(place);
    if (keys.has(key)) throw new Error(`${region.id}: "${place}" and "${keys.get(key)}" share the key ${key}`);
    keys.set(key, place);
  }
  return places.flatMap((place) => {
    const here = rows.filter((r) => r.city === place);
    if (here.length === 0) return [];
    const out = here.map((r) => ({
      id: r.id, name: r.name, date: r.date, dateText: rowDate(r.date), state: r.state ?? null, stateText: stateText(r),
      timeText: r.timeText, timeLabel: r.timeIsUsual ? "usual time" : null,
      evidence: r.status, status: r.status, statusLabel: r.statusLabel, computed: r.computed === true,
      sources: r.sourceLinks.map((l) => l.name), checked: r.checked ?? null,
    }));
    return [{ place, key: placeKey(place), rows: out, checkedLine: checkedLine(here), expectedNote: expectedNote(here),
      sources: [...new Set(out.flatMap((r) => r.sources))], season: String(season) }];
  });
}

function rowHtml(r) {
  const when = r.stateText && r.state !== "moved" ? `<strong>${esc(r.stateText)}</strong>` : `<strong>${esc(r.timeText)}</strong>${r.timeLabel ? `, ${esc(r.timeLabel)}` : ""}`;
  const moved = r.state === "moved" ? ` <em>${esc(r.stateText)}</em>` : "";
  return `<li class="sheet-row"><strong>${esc(r.dateText)}</strong>, ${when} ${esc(r.name)}${moved} <span class="status status-${esc(r.status)}">${esc(r.statusLabel)}</span></li>`;
}

function sheetHtml(sheet, { region, config, listed }) {
  const target = regionUrl(config, regionPath(region));
  const words = config?.origin ? `${new URL(config.origin).host}/${regionPath(region)}/` : "";
  const code = config?.origin
    ? `<div class="sign-code">${qrSvg(target, { size: 150, label: `Code that opens ${config.name}` })}<p>Scan for routes, closures, parking and changes: ${esc(config.name)}.</p><p>${esc(words)}</p></div>`
    : "";
  return [`<section class="sheet sign-sheet" id="${esc(sheet.key)}">`,
    `<h2>${esc(sheet.place)}: parades, ${esc(sheet.season)} season</h2>`,
    `<p class="sign-when">${esc(sheet.checkedLine)}</p>`,
    sheet.expectedNote ? `<p>${esc(sheet.expectedNote)}</p>` : "",
    `<ul class="rows">`, ...sheet.rows.map(rowHtml), `</ul>`,
    `<p class="warn">${CHECK_LINE}</p>`,
    code,
    sheet.sources.length ? `<p class="sign-source">Sources: ${esc(sheet.sources.join("; "))}.</p>` : "",
    `<p class="sign-foot">${esc(config?.about?.maker?.text ?? MAKER)}</p>`,
    `<p class="sign-source">List as of ${esc(listed)}. ${esc(config?.name ?? "")}.</p>`,
    `</section>`].filter(Boolean).join("\n");
}

export function broadsidePage({ region, sheets, config, built }) {
  const listed = fullDate(zoneToday(config?.timeZone ?? "UTC", Date.parse(built)));
  const title = `${region.name}: printed season sheets`;
  const head = [`<section class="sheet no-print">`, band(title),
    `<p>Print with your browser. Open a town first to print only that town.</p>`,
    `<ul class="rows">`, ...sheets.map((s) => `<li><a href="#${esc(s.key)}">${esc(s.place)}</a></li>`), `</ul>`, `</section>`].join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${"../".repeat(regionPath(region).split("/").length + 1)}app.css">
</head>
<body>
<main>
${head}
${sheets.map((s) => sheetHtml(s, { region, config, listed })).join("\n")}
</main>
</body>
</html>
`;
}

export function broadsideFiles({ edition, regions, events, sources = {}, season, built }) {
  const today = zoneToday(edition?.timeZone ?? "UTC", Date.parse(built));
  const files = {};
  for (const region of Object.values(regions ?? {})) {
    const sheets = townSheets({ region, events, sources, season, today });
    if (sheets.length > 0) files[`print/${regionPath(region)}/index.html`] = broadsidePage({ region, sheets, config: edition, built });
  }
  return files;
}
