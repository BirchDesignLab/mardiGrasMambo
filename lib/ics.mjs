// iCalendar text for one parade or a season. Pure; the stamp is passed in.
// Runs in the browser too: nothing here may use a Node-only global.
import { pageUrl } from "./links.mjs";

const CHECK_ON_THE_DAY = "Parades get moved and rained out: check the source on the day.";
const CRLF = "\r\n";

const ESC = { "\\": "\\\\", ";": "\\;", ",": "\\,", "\n": "\\n" };
const escText = (s) => String(s).replace(/\r\n?/g, "\n").replace(/[;,\n\\]/g, (c) => ESC[c]);

const encoder = new TextEncoder();
const octets = (ch) => encoder.encode(ch).length;

// RFC 5545 asks for a VTIMEZONE for every TZID used; some calendar programs misread the
// start time without one. One entry per zone the site config may name.
const ZONES = {
  "America/Chicago": [
    "BEGIN:STANDARD", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "TZOFFSETFROM:-0500", "TZOFFSETTO:-0600", "TZNAME:CST", "END:STANDARD",
    "BEGIN:DAYLIGHT", "DTSTART:19700308T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "TZOFFSETFROM:-0600", "TZOFFSETTO:-0500", "TZNAME:CDT", "END:DAYLIGHT",
  ],
};

function zoneLines(zone) {
  if (!Object.hasOwn(ZONES, zone)) throw new Error(`no time zone rules for "${zone}": add it to ZONES in lib/ics.mjs`);
  return ["BEGIN:VTIMEZONE", `TZID:${zone}`, ...ZONES[zone], "END:VTIMEZONE"];
}

function fold(line) {
  const out = [];
  let cur = "";
  let bytes = 0;
  // A split URL scheme can look like a drive path. Keep it with the preceding space.
  for (const part of line.match(/ ?https?:\/\/|./gsu) ?? []) {
    const n = octets(part);
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with one space
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += part;
    bytes += n;
  }
  out.push(cur);
  return out.map((l, i) => (i === 0 ? l : ` ${l}`)).join(CRLF);
}

const compactDate = (iso) => iso.replaceAll("-", "");

function compactStamp(iso) {
  const d = new Date(iso);
  return d.toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
}

export function icsFileName(row) {
  return `${row.id}-${row.season}.ics`;
}

// UIDs follow date order, so moving past another run can change the suffix.
const uidOf = (row) => `${row.id}-${row.season}${row.index > 0 ? `-${row.index + 1}` : ""}@mambo`;

// A run with a day to put in a calendar: not postponed, not held, and not a retired series.
export function canDownload(row) {
  return typeof row.date === "string" && row.state !== "postponed" && row.state !== "not-held" && row.state !== "retired";
}

// A cancelled run stays in the calendar marked cancelled, and so does a postponed one on the date it
// was set for, so a subscriber's calendar updates rather than keeping a stale entry.
function movedLine(row) {
  const names = (row.sourceLinks ?? []).map((s) => s.name).join(" and ");
  if (!names) return row.stateText;
  const checked = row.checkedText ? ` (checked ${row.checkedText})` : "";
  return `${row.stateText} See ${names}${checked}.`;
}

function stateLines(row) {
  if (row.state === "cancelled") return { summary: `Cancelled: ${row.name}`, status: "CANCELLED", line: "Cancelled." };
  if (row.state === "postponed") return { summary: `Postponed: ${row.name}`, status: "CANCELLED", line: "New date not published yet." };
  if (row.state === "moved") return { summary: null, status: null, line: movedLine(row) };
  return { summary: null, status: null, line: null };
}

function eventLines(row, config, stamp) {
  const marked = stateLines(row);
  const summary = marked.summary ?? (row.status === "expected" || row.status === "reported" ? `Expected: ${row.name}` : row.name); // a reported date shows as expected
  const desc = [row.city, `${row.statusLabel}: ${row.statusMeaning}`, CHECK_ON_THE_DAY];
  if (row.timeIsUsual) desc.unshift("Time not published. The usual start time is shown.");
  if (marked.line) desc.unshift(marked.line);
  for (const s of row.sourceLinks ?? []) desc.push(`${s.name}: ${s.url}`);
  if (row.checkedText) desc.push(`Checked: ${row.checkedText}`);
  const page = config?.origin ? pageUrl(config, row.id) : null;
  if (page) desc.push(`Page: ${page}`);
  const start = row.time
    ? `DTSTART;TZID=${config.timeZone}:${compactDate(row.date)}T${row.time.replace(":", "")}00`
    : `DTSTART;VALUE=DATE:${compactDate(row.date)}`;
  return [
    "BEGIN:VEVENT",
    `UID:${uidOf(row)}`,
    `DTSTAMP:${compactStamp(stamp)}`,
    start,
    `SUMMARY:${escText(summary)}`,
    ...(marked.status ? [`STATUS:${marked.status}`] : []),
    ...(page ? [`URL:${page}`] : []),
    `DESCRIPTION:${escText(desc.join("\n"))}`,
    `LOCATION:${escText(row.city)}`,
    "END:VEVENT",
  ];
}

function calendar(rows, config, stamp, headers = []) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//mambo//EN", "CALSCALE:GREGORIAN", ...headers];
  if (rows.some((r) => r.time)) lines.push(...zoneLines(config.timeZone));
  for (const row of rows) lines.push(...eventLines(row, config, stamp));
  lines.push("END:VCALENDAR");
  return lines.map(fold).join(CRLF) + CRLF;
}

// A small event shape for features whose calendar entries do not share the parade page model.
export function eventsIcs(events, config, { stamp }) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//mambo//EN", "CALSCALE:GREGORIAN"];
  if (events.some((event) => event.time)) lines.push(...zoneLines(config.timeZone));
  for (const event of events) {
    const page = event.url ?? null;
    const start = event.time
      ? `DTSTART;TZID=${config.timeZone}:${compactDate(event.date)}T${event.time.replace(":", "")}00`
      : `DTSTART;VALUE=DATE:${compactDate(event.date)}`;
    lines.push("BEGIN:VEVENT", `UID:${escText(event.uid)}`, `DTSTAMP:${compactStamp(stamp)}`, start,
      `SUMMARY:${escText(event.summary)}`, ...(event.status ? [`STATUS:${event.status}`] : []),
      ...(page ? [`URL:${page}`] : []), `DESCRIPTION:${escText((event.description ?? []).join("\n"))}`,
      `LOCATION:${escText(event.location ?? "")}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join(CRLF) + CRLF;
}

// The single download: only a run with a day to add (the page shows no button for the others).
export function paradeIcs(row, config, { stamp }) {
  if (!canDownload(row)) throw new Error(`no calendar file for ${row.id}: its run is ${row.state}`);
  return calendar([row], config, stamp);
}

// Every row with a date, postponed runs included on the date they were set for. A subscribable
// file: it names itself and asks programs to look again every twelve hours.
export function seasonIcs(rows, config, { stamp, title, description, page, source }) {
  const headers = [];
  if (page) headers.push(`URL:${page}`);
  if (source) headers.push(`SOURCE;VALUE=URI:${source}`);
  if (title) headers.push(`NAME:${escText(title)}`, `X-WR-CALNAME:${escText(title)}`);
  if (description) headers.push(`X-WR-CALDESC:${escText(description)}`);
  headers.push("REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H", `X-WR-TIMEZONE:${config.timeZone}`);
  return calendar(rows.filter((r) => typeof r.date === "string"), config, stamp, headers);
}
