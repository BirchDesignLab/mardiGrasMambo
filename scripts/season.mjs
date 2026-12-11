// Usage: node scripts/season.mjs [year]
import { fileURLToPath } from "node:url";
import { weekdayOf } from "../lib/calendars/dates.mjs";
import { flat, readModel } from "../lib/data-files.mjs";
import { eventsWithoutNotice } from "../lib/notices.mjs";
import { upcomingSeason } from "../lib/occurrences.mjs";
import { seasonRows, summary } from "../lib/season.mjs";

const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));

const arg = process.argv[2];
if (arg !== undefined && !/^\d{4}$/.test(arg)) {
  console.error(`bad year: ${JSON.stringify(arg)} (use four digits, for example 2027)`);
  process.exit(1);
}
const year = arg === undefined ? upcomingSeason(new Date().toISOString().slice(0, 10), "carnival") : arg;

const rows = seasonRows(data, year);
for (const r of rows) {
  console.log(
    [r.date, weekdayOf(r.date), (r.time ?? "--:--"), r.status.padEnd(9), r.city.padEnd(14), r.name].join("  "),
  );
}
const s = summary(rows);
console.log(
  `${year}: ${s.total} parades (${s.confirmed} confirmed, ${s.reported} reported, ${s.expected} expected), ${s.first} to ${s.last}`,
);
const bare = eventsWithoutNotice(data, year);
console.log(`${bare.length} of ${data.events.length} parades have no closure, bus or tow notice for ${year}${bare.length > 0 ? ":" : "."}`);
for (const p of bare) console.log(`  ${p.id}  (${p.place})`);
