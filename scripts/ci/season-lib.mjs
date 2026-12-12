// Pure pieces of the CI season dashboard: a month calendar, a Mermaid timeline and pie, how
// ready the season is, and what a change does to the data. No file or network access here.
import { addDays, weekdayOf } from "../../lib/calendars/dates.mjs";
import { seasonsOf, writtenRuns } from "../../lib/occurrences.mjs";
import { STALE_DAYS } from "../../lib/stale.mjs";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
export const FAT_TUESDAY_MARK = "⚜";
const DOT = "●";

// One Markdown table per month the season touches: a week a row, each day with a dot per parade.
export function calendar(rows, fatTuesdayIso) {
  const perDay = new Map();
  for (const r of rows) perDay.set(r.date, (perDay.get(r.date) ?? 0) + 1);
  const dates = [...perDay.keys(), fatTuesdayIso].sort();
  const months = [];
  for (let ym = dates[0].slice(0, 7); ym <= dates.at(-1).slice(0, 7); ym = nextMonth(ym)) months.push(ym);
  return months.map((ym) => {
    const [y, m] = ym.split("-").map(Number);
    const first = `${ym}-01`;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = Array(DOW_INDEX[weekdayOf(first)]).fill(" ");
    for (let d = 1; d <= days; d++) {
      const iso = `${ym}-${String(d).padStart(2, "0")}`;
      const n = perDay.get(iso) ?? 0;
      const fat = iso === fatTuesdayIso ? ` ${FAT_TUESDAY_MARK}` : "";
      cells.push(n || fat ? `**${d}**${fat}<br>${DOT.repeat(n)}` : String(d));
    }
    while (cells.length % 7) cells.push(" ");
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(`| ${cells.slice(i, i + 7).join(" | ")} |`);
    return [`**${MONTHS[m - 1]} ${y}**`, "", `| ${DOW.join(" | ")} |`, `|${":-:|".repeat(7)}`, ...weeks].join("\n");
  }).join("\n\n");
}

function nextMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

// Mermaid breaks on these inside a task name.
export const mermaidSafe = (s) => String(s).replace(/[:;#]/g, " ").replace(/\s+/g, " ").trim();

const TAG = { confirmed: "done, ", reported: "active, ", expected: "" };

// A Gantt chart, one section per county, each parade a one-day bar coloured by its date label.
export function gantt(rows, parades, fatTuesdayIso, year) {
  const byId = new Map(parades.map((p) => [p.id, p]));
  const groups = new Map();
  for (const r of rows) {
    const county = byId.get(r.id)?.counties?.[0] ?? "Other";
    if (!groups.has(county)) groups.set(county, []);
    groups.get(county).push(r);
  }
  const lines = ["```mermaid", "gantt", `  title ${year} season, by county`, "  dateFormat YYYY-MM-DD", "  axisFormat %b %d", "  todayMarker off"];
  for (const county of [...groups.keys()].sort()) {
    lines.push(`  section ${mermaidSafe(county)}`);
    for (const r of groups.get(county)) lines.push(`    ${mermaidSafe(r.name)} (${mermaidSafe(r.city)}) :${TAG[r.status] ?? ""}${r.date}, 1d`);
  }
  lines.push("  section Fat Tuesday", `    Fat Tuesday :crit, milestone, ${fatTuesdayIso}, 0d`, "```");
  return lines.join("\n");
}

export function pie(counts, title) {
  return ["```mermaid", `pie showData title ${mermaidSafe(title)}`, ...Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => `  "${k}" : ${n}`), "```"].join("\n");
}

// How much of the season's yearly hand work is done, as [label, done, total, what is left].
export function readiness({ rows, routes, parades, noticeGaps }) {
  const firm = rows.filter((r) => r.status !== "expected");
  const reviewed = routes.filter((r) => r.review === "developer-reviewed");
  const withRoute = parades.filter((p) => p.route?.status && p.route.status !== "none");
  const covered = parades.length - noticeGaps.length;
  return [
    ["Dates published (confirmed or reported)", firm.length, rows.length, rows.filter((r) => r.status === "expected").map((r) => r.name)],
    ["Traced routes checked by the developer", reviewed.length, routes.length, routes.filter((r) => r.review !== "developer-reviewed").map((r) => r.town ? `${r.group} (${r.town})` : r.group)],
    ["Parades with a route (map or words)", withRoute.length, parades.length, parades.filter((p) => !withRoute.includes(p)).map((p) => p.name)],
    ["Parades with a closure, bus or tow notice", covered, parades.length, noticeGaps.map((p) => p.name)],
  ];
}

const pick = (run) => `${run.date ?? "no date"} ${run.time ?? "--:--"} ${run.evidence}${run.state ? ` ${run.state}` : ""}${run.movedFrom ? ` from ${run.movedFrom}` : ""}`;
const runsText = (series, season) => {
  const written = series ? writtenRuns(series, season) : [];
  return written.length ? written.map(pick).join("; ") : null;
};
const lastChecked = (series, season) => (series ? writtenRuns(series, season) : []).map((r) => r.checked).sort().at(-1) ?? null;

// What changed between two copies of the data, each `flat(model)`: series, their written runs per
// season, notices, sources, routes.
export function dataDiff(before, after, beforeRoutes = [], afterRoutes = []) {
  const out = [];
  const oldP = new Map(before.events.map((p) => [p.id, p]));
  const newP = new Map(after.events.map((p) => [p.id, p]));
  const organiserOf = (data, p) => (p.organiser === null ? null : data.organisers?.[p.organiser]?.name ?? p.organiser);
  for (const [id, p] of newP) if (!oldP.has(id)) out.push(`Added parade **${p.name}** (${p.place})`);
  for (const [id, p] of oldP) if (!newP.has(id)) out.push(`Removed parade **${p.name}** (${p.place})`);
  for (const [id, p] of newP) {
    const o = oldP.get(id);
    if (!o) continue;
    for (const season of [...new Set([...seasonsOf(o), ...seasonsOf(p)])].sort()) {
      const a = runsText(o, season), b = runsText(p, season);
      if (a !== b) out.push(`**${p.name}** ${season}: ${a ? `\`${a}\`` : "none"} → ${b ? `\`${b}\`` : "none"}`);
      else if (lastChecked(o, season) !== lastChecked(p, season)) out.push(`**${p.name}** ${season}: rechecked ${lastChecked(p, season)}`);
    }
    if (o.route?.status !== p.route?.status) out.push(`**${p.name}** route: ${o.route?.status ?? "none"} → ${p.route?.status ?? "none"}`);
    const was = { name: o.name, place: o.place, usualTime: o.usualTime, organiser: organiserOf(before, o) };
    const now = { name: p.name, place: p.place, usualTime: p.usualTime, organiser: organiserOf(after, p) };
    for (const k of Object.keys(was)) if (was[k] !== now[k]) out.push(`**${p.name}** ${k}: \`${was[k] ?? "none"}\` → \`${now[k] ?? "none"}\``);
  }
  const keyed = (list) => new Map((list ?? []).map((n) => [n.id, n]));
  const oldN = keyed(before.notices), newN = keyed(after.notices);
  for (const [id, n] of newN) if (!oldN.has(id)) out.push(`Added ${n.season} ${n.kind} notice \`${id}\``);
  for (const [id, n] of oldN) if (!newN.has(id)) out.push(`Removed ${n.season} ${n.kind} notice \`${id}\``);
  for (const [id, n] of newN) if (oldN.has(id) && JSON.stringify(oldN.get(id)) !== JSON.stringify(n)) out.push(`Changed ${n.season} ${n.kind} notice \`${id}\``);
  const oldS = Object.keys(before.sources ?? {}), newS = Object.keys(after.sources ?? {});
  for (const s of newS) if (!oldS.includes(s)) out.push(`Added source \`${s}\``);
  for (const s of oldS) if (!newS.includes(s)) out.push(`Removed source \`${s}\``);
  const oldR = new Map(beforeRoutes.map((r) => [r.group, r])), newR = new Map(afterRoutes.map((r) => [r.group, r]));
  for (const [g, r] of newR) {
    const o = oldR.get(g);
    if (!o) out.push(`Added traced route \`${g}\` (${r.lengthMiles} mi)`);
    else {
      if (o.review !== r.review) out.push(`Route \`${g}\`: ${o.review} → **${r.review}**`);
      if (o.defHash !== r.defHash) out.push(`Route \`${g}\` retraced: ${o.lengthMiles} mi → ${r.lengthMiles} mi`);
      if ((o.boxedIn ?? 0) !== (r.boxedIn ?? 0)) out.push(`Route \`${g}\` boxed-in streets: ${o.boxedIn ?? 0} → ${r.boxedIn ?? 0}`);
    }
  }
  for (const g of oldR.keys()) if (!newR.has(g)) out.push(`Removed traced route \`${g}\``);
  return out;
}

// The warning for parades checked longest ago, from oldestFirst (lib/stale.mjs); [] when none.
export function staleWarning(list, names, limit = 40) {
  if (!list.length) return [];
  const line = (s) => `> - **${names.get(s.id) ?? s.id}**: checked ${s.checked}, ${s.days} days ago`;
  return [`### Checked more than ${STALE_DAYS} days ago`, "", "> [!WARNING]", `> ${list.length} ${list.length === 1 ? "parade was" : "parades were"} last checked more than ${STALE_DAYS} days ago, oldest first.`, ">",
    ...list.slice(0, limit).map(line), ...(list.length > limit ? [`> - and ${list.length - limit} more`] : []), ""];
}

// The days from one ISO date to another.
export const daysFrom = (fromIso, toIso) => Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86400000);
export { addDays };
