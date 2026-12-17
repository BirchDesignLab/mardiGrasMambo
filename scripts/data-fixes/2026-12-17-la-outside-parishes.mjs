// One-off: add eight Louisiana Carnival parades in new parishes and their latest checked runs.
// Reviewers rechecked every page on 12-17-26.
// Usage: node scripts/data-fixes/2026-12-17-la-outside-parishes.mjs [--dry-run]
// Then run node scripts/build-drive-times.mjs with the cached state files for the new towns.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { daysBetween } from "../../lib/calendars/dates.mjs";
import { addEvent, appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
import { seasonOf, writtenRuns } from "../../lib/occurrences.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";
const mardiGras = { 2025: "2025-03-04", 2026: "2026-02-17", 2027: "2027-02-09" };
// Evening notices support night tags even when the reviewed time field is empty.
// Other untimed entries default to day. Event listings use the news evidence category.
const parades = [
  {
    id: "krewe-of-vuu-duu", name: "Krewe of Vuu Duu Mardi Gras parade",
    region: "la-bayou", place: "Napoleonville", county: "Assumption",
    date: "2026-02-14", time: null, tags: ["day"],
    kind: "city", publisher: "assumption-sheriff", owner: "Assumption Parish Sheriff’s Office",
    url: "https://www.assumptionsheriff.com/public-service-announcement-krewe-of-vuu-duu/",
  },
  {
    id: "krewe-of-mac", name: "Krewe of M.A.C. Mardi Gras Parade",
    region: "la-bayou", place: "Gramercy", county: "St. James",
    date: "2026-02-17", time: null, tags: ["day"],
    kind: "city", publisher: "town-of-gramercy", owner: "Town of Gramercy",
    url: "https://www.townofgramercy.com/media/attachments/2026/02/18/min-02-09-2026.pdf#page=2",
  },
  {
    id: "leesville-mardi-gras", name: "Leesville Mardi Gras Parade",
    region: "la-north", place: "Leesville", county: "Vernon",
    date: "2026-02-14", time: null, tags: ["day"],
    kind: "tourism", publisher: "vernon-tourism", owner: "Vernon Parish Tourism",
    url: "https://vernonparish.org/event/greater-vernon-chamber-of-commerce-mardi-gras-parade/",
  },
  {
    id: "krewe-of-darbonne", name: "Krewe of D’Arbonne parade",
    region: "la-north", place: "Farmerville", county: "Union",
    date: "2026-02-14", time: null, tags: ["night"],
    kind: "news", publisher: "knoe", owner: "KNOE",
    url: "https://www.knoe.com/2026/01/28/krewe-darbonne-reschedules-mardi-gras-parade-amid-cold-concerns/",
  },
  {
    id: "many-mardi-gras", name: "Many Mardi Gras Parade",
    region: "la-north", place: "Many", county: "Sabine",
    date: "2027-01-09", time: "18:00", tags: ["night"],
    kind: "news", publisher: "happeningnext", owner: "HappeningNext",
    url: "https://happeningnext.com/event/2027-many-gras-parade-eid3a0eggptn3",
  },
  {
    id: "krewe-of-aquarius-logansport", name: "Krewe of Aquarius parade",
    region: "la-north", place: "Logansport", county: "DeSoto",
    date: "2026-02-21", time: null, tags: ["night"],
    kind: "news", publisher: "red-river-parish-journal", owner: "Red River Parish Journal",
    url: "https://redriverparishjournal.com/2026/02/13/throw-me-something-mister-local-parade-dates-2-2-2-2/",
  },
  {
    id: "coushatta-mardi-gras", name: "Town of Coushatta Mardi Gras Parade",
    region: "la-north", place: "Coushatta", county: "Red River",
    date: "2026-02-15", time: null, tags: ["day"],
    kind: "news", publisher: "red-river-parish-journal", owner: "Red River Parish Journal",
    url: "https://redriverparishjournal.com/2026/02/13/throw-me-something-mister-local-parade-dates-2-2-2-2/",
  },
  {
    id: "krewe-of-kingfish", name: "Krewe of Kingfish Mardi Gras Parade",
    region: "la-north", place: "Winnfield", county: "Winn",
    date: "2025-02-22", time: null, tags: ["day"],
    kind: "news", publisher: "winn-parish-journal", owner: "Winn Parish Journal",
    url: "https://winnparishjournal.com/mardi-gras-parade-festival-comes-to-main-street-february-22/",
  },
];

const model = readModel(root);
const { events, sources } = flat(model);
const pending = [];
for (const { id, name, region, place, county, tags, date, time, kind, publisher, owner, url } of parades) {
  const season = seasonOf(date);
  const area = model.regions[region].region;
  for (const [list, value] of [[area.counties, county], [area.places, place]]) {
    if (!list.includes(value)) {
      list.push(value);
      list.sort((a, b) => a.localeCompare(b));
    }
  }
  const series = events.find((event) => event.id === id);
  if (series) {
    if (series.name !== name || series.place !== place) throw new Error(`Series id taken: ${id}`);
    if (writtenRuns(series, season).some((run) => run.date === date)) continue;
  } else {
    if (!appendIds(model, [{ kind: "series", id }], checked).length) throw new Error(`Reserved id: ${id}`);
    addEvent(model, {
      id, was: [], kind: "parade", shape: "route", calendar: "carnival", name, region, place,
      counties: [county], organiser: null, tags,
      slot: { type: "offset", days: daysBetween(mardiGras[season], date) },
      usualTime: time, route: { status: "none", group: null, note: "No route published yet." },
      follows: null, retired: null, seasons: {},
    });
  }
  if (!model.publishers[publisher]) {
    model.publishers[publisher] = { name: owner, url: new URL(url).origin };
    appendIds(model, [{ kind: "publisher", id: publisher }], checked);
  }
  const args = ["--series", id, "--date", date, "--checked", checked];
  if (time) args.push("--time", time);
  const existing = Object.keys(sources).find((key) => sources[key].url === url);
  if (existing) args.push("--source", existing);
  else args.push("--new-source", [`${id}-${season}`, `${owner}, ${name} (${season})`, kind, publisher, url].join("|"));
  pending.push(args);
}

// add-run needs the new series on disk. Preview its arguments without writing any files.
if (!dry) writeModel(root, model);
for (const args of pending) {
  if (dry) console.log(args.join(" "));
  else execFileSync(process.execPath, ["scripts/add-run.mjs", ...args], { cwd: root, stdio: "inherit" });
}
