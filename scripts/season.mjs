// Usage: node scripts/season.mjs [year]
import { readFileSync } from "node:fs";
import { fatTuesday, weekdayOf } from "../lib/carnival.mjs";
import { season, summary, paradesWithoutNotice } from "../lib/season.mjs";

const data = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));

function defaultYear() {
  const today = new Date().toISOString().slice(0, 10);
  const y = Number(today.slice(0, 4));
  return fatTuesday(y) >= today ? y : y + 1;
}

const arg = process.argv[2];
if (arg !== undefined && !/^\d{4}$/.test(arg)) {
  console.error(`bad year: ${JSON.stringify(arg)} (use four digits, for example 2027)`);
  process.exit(1);
}
const year = arg === undefined ? defaultYear() : Number(arg);

const rows = season(data, year);
for (const r of rows) {
  console.log(
    [r.date, weekdayOf(r.date), (r.time ?? "--:--"), r.status.padEnd(9), r.city.padEnd(14), r.name].join("  "),
  );
}
const s = summary(rows);
console.log(
  `${year}: ${s.total} parades (${s.confirmed} confirmed, ${s.reported} reported, ${s.expected} expected), ${s.first} to ${s.last}`,
);
const bare = paradesWithoutNotice(data, year);
console.log(`${bare.length} of ${data.parades.length} parades have no closure, bus or tow notice for ${year}${bare.length > 0 ? ":" : "."}`);
for (const p of bare) console.log(`  ${p.id}  (${p.city})`);
