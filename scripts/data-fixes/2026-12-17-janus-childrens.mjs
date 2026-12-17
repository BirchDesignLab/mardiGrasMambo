// One-off, 12-17-26: add the Krewe of Janus Children's Parade, read on the krewe's own page.
// That page gives Saturday, January 30, 2027, lineup at 9:00 AM and the parade out at 10:00 AM in the
// center court of Pecanland Mall, so it has no street route.
// Usage: node scripts/data-fixes/2026-12-17-janus-childrens.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { daysBetween } from "../../lib/calendars/dates.mjs";
import { addEvent, appendIds, readModel, writeModel } from "../../lib/data-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dry = process.argv.includes("--dry-run");
const checked = "2026-12-17";
const id = "krewe-of-janus-childrens";
const date = "2027-01-30";
const url = "https://www.kreweofjanus.com/children-s-parade";

const model = readModel(root);
const area = model.regions["la-north"].region;
if (!area.places.includes("Monroe")) {
  area.places.push("Monroe");
  area.places.sort((a, b) => a.localeCompare(b));
}
if (!appendIds(model, [{ kind: "series", id }], checked).length) throw new Error(`Reserved id: ${id}`);
addEvent(model, {
  id, was: [], kind: "parade", shape: "route", calendar: "carnival",
  name: "Krewe of Janus Children's parade", region: "la-north", place: "Monroe", counties: ["Ouachita"],
  organiser: "krewe-of-janus", tags: ["day", "kids"],
  slot: { type: "offset", days: daysBetween("2027-02-09", date) },
  usualTime: "10:00",
  route: { status: "none", group: null, note: "Held in the center court of Pecanland Mall, with lineup at 9:00 AM." },
  follows: null, retired: null, seasons: {},
});
if (!dry) writeModel(root, model);
const args = ["scripts/add-run.mjs", "--series", id, "--date", date, "--time", "10:00", "--checked", checked,
  "--new-source", `janus-childrens-2027|Krewe of Janus, Children's parade (2027)|organiser|krewe-of-janus|${url}`,
  "--source", "janus-childrens-2027"];
if (dry) console.log(args.join(" "));
else execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
