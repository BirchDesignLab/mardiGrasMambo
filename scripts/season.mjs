// Usage: node scripts/season.mjs [year]
import { fileURLToPath, pathToFileURL } from "node:url";
import { weekdayOf } from "../lib/calendars/dates.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { eventsWithoutNotice } from "../lib/notices.mjs";
import { upcomingSeason } from "../lib/occurrences.mjs";
import { seasonRows, summary } from "../lib/season.mjs";

// The lines the script prints for `data` (the flat model) and a season.
export function seasonLines(data, year) {
  const rows = seasonRows(data, year);
  const lines = rows.map((r) => [r.date, weekdayOf(r.date), (r.time ?? "--:--"), r.status.padEnd(9), r.city.padEnd(14), r.name].join("  "));
  const s = summary(rows);
  lines.push(`${year}: ${s.total} parades (${s.confirmed} confirmed, ${s.reported} reported, ${s.expected} expected), ${s.first} to ${s.last}`);
  const bare = eventsWithoutNotice(data, year);
  lines.push(`${bare.length} of ${data.events.length} parades have no closure, bus or tow notice for ${year}${bare.length > 0 ? ":" : "."}`);
  for (const p of bare) lines.push(`  ${p.id}  (${p.place})`);
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
  const arg = process.argv[2];
  if (arg !== undefined && !/^\d{4}$/.test(arg)) {
    console.error(`bad year: ${JSON.stringify(arg)} (use four digits, for example 2027)`);
    process.exit(1);
  }
  const year = arg === undefined ? upcomingSeason(new Date().toISOString().slice(0, 10), "carnival") : arg;
  for (const line of seasonLines(data, year)) console.log(line);
}
