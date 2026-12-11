// iCalendar text for one parade or a season. Pure; the stamp is passed in.
// Runs in the browser too: nothing here may use a Node-only global.
import { absolute, paradeHash } from "./links.mjs";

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
  for (const ch of line) {
    const n = octets(ch);
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with one space
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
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

// One UID per series and season, so a moved run updates the same calendar entry; a second run of
// the season by date adds -2, a third -3.
const uidOf = (row) => `${row.id}-${row.season}${row.index > 0 ? `-${row.index + 1}` : ""}@mambo`;

function eventLines(row, config, stamp) {
  const summary = row.status === "expected" || row.status === "reported" ? `Expected: ${row.name}` : row.name; // a reported date shows as expected
  const desc = [row.city, `${row.statusLabel}: ${row.statusMeaning}`, CHECK_ON_THE_DAY];
  for (const s of row.sourceLinks ?? []) desc.push(`${s.name}: ${s.url}`);
  if (row.checkedText) desc.push(`Checked: ${row.checkedText}`);
  if (config?.origin) desc.push(`Page: ${absolute(config, paradeHash(row.id))}`);
  const start = row.time
    ? `DTSTART;TZID=${config.timeZone}:${compactDate(row.date)}T${row.time.replace(":", "")}00`
    : `DTSTART;VALUE=DATE:${compactDate(row.date)}`;
  return [
    "BEGIN:VEVENT",
    `UID:${uidOf(row)}`,
    `DTSTAMP:${compactStamp(stamp)}`,
    start,
    `SUMMARY:${escText(summary)}`,
    `DESCRIPTION:${escText(desc.join("\n"))}`,
    `LOCATION:${escText(row.city)}`,
    "END:VEVENT",
  ];
}

function calendar(rows, config, stamp) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//mambo//EN", "CALSCALE:GREGORIAN"];
  if (rows.some((r) => r.time)) lines.push(...zoneLines(config.timeZone));
  for (const row of rows) lines.push(...eventLines(row, config, stamp));
  lines.push("END:VCALENDAR");
  return lines.map(fold).join(CRLF) + CRLF;
}

export function paradeIcs(row, config, { stamp }) {
  return calendar([row], config, stamp);
}

export function seasonIcs(rows, config, { stamp }) {
  return calendar(rows, config, stamp);
}
