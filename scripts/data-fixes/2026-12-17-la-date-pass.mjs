// One-off: Louisiana date pass (issue 292), 12-17-26. A first read found 2027 pages for parades that
// carried only an expected date; a second reader reopened each page, and the session reopened the
// ones that serve text. Left out: pages that open with no readable text, a ticket page whose address
// the public record check refuses, and a news page that did not open.
// Usage: node scripts/data-fixes/2026-12-17-la-date-pass.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { appendIds, flat, readModel, writeModel } from "../../lib/data-files.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";
const bayou = "https://www.lacajunbayou.com/calendar-of-events/mardi-gras/";
const runs = [
  { id: "krewe-des-couyons", date: "2027-01-31", time: "13:00", kind: "tourism", publisher: "lafourche-tourism", url: `${bayou}krewedescouyons` },
  { id: "krewe-of-athena-golden-meadow", date: "2027-02-05", time: "19:00", kind: "tourism", publisher: "lafourche-tourism", url: `${bayou}krewe-of-athena` },
  { id: "krewe-du-bon-temps", date: "2027-02-06", time: "18:30", kind: "tourism", publisher: "lafourche-tourism", url: `${bayou}lekrewe-dubontemps` },
  { id: "krewe-of-nereids", date: "2027-02-07", time: "18:00", kind: "tourism", publisher: "lafourche-tourism", url: `${bayou}krewe-of-nereids` },
  { id: "krewe-of-choupic", date: "2027-02-09", time: "13:00", kind: "tourism", publisher: "lafourche-tourism", url: `${bayou}krewe-of-choupic`,
    note: "The page lists it under Feb 9, 2027; its text still says Mardi Gras Day 2026." },
  { id: "addis-firemans", date: "2027-01-30", time: "13:00", kind: "city", publisher: "town-of-addis", owner: "Town of Addis",
    url: "https://www.addisla.org/wp-content/uploads/2026/12/2027-MARDI-GRAS-PARADE-ENTRY-FORM-RULES-MAP.pdf",
    note: "The town's 2027 entry form gives the Addis Mardi Gras parade at 1 pm; it does not use the Fireman's name." },
  { id: "welsh-mardi-gras", date: "2027-01-23", time: null, kind: "tourism", publisher: "visit-jeff-davis", url: "https://jeffdavis.org/events/" },
  { id: "jennings-mardi-gras", date: "2027-02-06", time: null, kind: "tourism", publisher: "visit-jeff-davis", url: "https://jeffdavis.org/events/" },
  { id: "lake-arthur-mardi-gras", date: "2027-01-30", time: null, kind: "tourism", publisher: "visit-jeff-davis", url: "https://jeffdavis.org/events/lake-arthur-mardi-gras-2/" },
];
const model = readModel(root);
const { events, sources } = flat(model);
const pending = [];
for (const { id, date, time, kind, publisher, owner, url, note } of runs) {
  const series = events.find((e) => e.id === id);
  if (!series) throw new Error(`no series ${id}`);
  if (!model.publishers[publisher]) {
    if (!owner) throw new Error(`no publisher ${publisher}`);
    model.publishers[publisher] = { name: owner, url: new URL(url).origin };
    appendIds(model, [{ kind: "publisher", id: publisher }], checked);
  }
  const args = ["--series", id, "--date", date, "--checked", checked];
  if (time) args.push("--time", time);
  if (note) args.push("--note", note);
  const existing = Object.keys(sources).find((key) => sources[key].url === url && sources[key].publisher === publisher);
  if (existing) args.push("--source", existing);
  else args.push("--new-source", [`${id}-2027`, `${model.publishers[publisher].name}, ${series.name} (2027)`, kind, publisher, url].join("|"));
  pending.push(args);
}
if (!dry) writeModel(root, model);
for (const args of pending) {
  if (dry) console.log(args.join(" "));
  else execFileSync(process.execPath, ["scripts/add-run.mjs", ...args], { cwd: root, stdio: "inherit" });
}
