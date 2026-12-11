// Writes the small model that the fixture comparison reads: one region, one series per state and
// slot type, one synthetic route. Run again after a change to the model's shape, then
// `node scripts/ci/equivalence.mjs check-fixtures --update`.
//   node tests/fixtures/equivalence/make-model.mjs [<folder>]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeModel } from "../../../lib/data-files.mjs";
import { edition, model, notice, region, run, series, source } from "../build.mjs";

export const MODEL_DIR = fileURLToPath(new URL("./model/", import.meta.url));

const slot = (type, rest) => ({ type, ...rest });
const route = { status: "map-seen", group: "fx-route", note: "" };
const none = { status: "none", group: null, note: "" };
const base = { region: "fx", counties: ["A"], route: none, organiser: null };
const checked = "2026-12-09";

// Fat Tuesday is Feb 9 in 2027 and Feb 17 in 2026.
const events = [
  series({ ...base, id: "fx-offset", name: "Krewe of Offset", place: "Biloxi", organiser: "krewe-one", route, slot: slot("offset", { days: -3 }), usualTime: "12:00",
    seasons: { 2026: { runs: [run({ date: "2026-02-14", checked })] }, 2027: { runs: [run({ date: "2027-02-06", time: "12:00", checked })] } } }),
  series({ ...base, id: "fx-follows", name: "Krewe of Followers", place: "Biloxi", follows: "fx-offset", slot: slot("offset", { days: -3 }), usualTime: "14:30",
    seasons: { 2027: { runs: [run({ date: "2027-02-06", time: "14:30", checked })] } } }),
  series({ ...base, id: "fx-date", name: "Krewe of Date", place: "Gulfport", slot: slot("date", { month: 1, day: 9 }), usualTime: null,
    seasons: { 2027: { runs: [run({ date: "2027-01-09", time: null, checked })] } } }),
  series({ ...base, id: "fx-nth", name: "Krewe of Nth", place: "Ocean Springs", slot: slot("nth-weekday", { month: 1, n: 3, weekday: "sat" }), usualTime: "13:00",
    seasons: { 2026: { runs: [run({ date: "2026-01-17", time: "13:00", checked })] } } }),
  series({ ...base, id: "fx-nearest", name: "Krewe of Nearest", place: "Gulfport", slot: slot("nearest-weekday", { month: 2, day: 1, weekday: "sun" }), usualTime: null, seasons: {} }),
  series({ ...base, id: "fx-after", name: "Krewe of After", place: "Ocean Springs", slot: slot("weekday-on-or-after", { month: 1, day: 20, weekday: "sat" }), usualTime: "13:00",
    seasons: { 2027: { runs: [run({ date: "2027-01-23", time: null, evidence: "reported", checked })] } } }),
  series({ ...base, id: "fx-moved", name: "Krewe of Moved", place: "Gulfport", slot: slot("offset", { days: -4 }), usualTime: "13:00",
    seasons: { 2027: { runs: [run({ date: "2027-02-07", time: "13:00", state: "moved", movedFrom: "2027-02-05", checked })] } } }),
  series({ ...base, id: "fx-cancelled", name: "Krewe of Cancelled", place: "Biloxi", slot: slot("offset", { days: 0 }), usualTime: "11:00",
    seasons: { 2027: { runs: [run({ date: "2027-02-09", time: "11:00", state: "cancelled", checked })] } } }),
  series({ ...base, id: "fx-postponed", name: "Krewe of Postponed", place: "Ocean Springs", slot: slot("offset", { days: -4 }), usualTime: "10:00",
    seasons: { 2027: { runs: [run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-05", checked })] } } }),
  series({ ...base, id: "fx-not-held", name: "Krewe of Not Held", place: "Gulfport", slot: slot("offset", { days: -2 }), usualTime: "15:00",
    seasons: { 2027: { runs: [run({ date: null, time: null, state: "not-held", checked })] } } }),
  series({ ...base, id: "fx-retired", name: "Krewe of Retired", place: "Ocean Springs", slot: slot("offset", { days: -7 }), usualTime: "12:00",
    retired: { since: "2027", note: "The krewe stopped parading.", sources: ["news"], checked: "2026-11-20" },
    seasons: { 2026: { runs: [run({ date: "2026-02-10", checked })] } } }),
  series({ ...base, id: "fx-two", name: "Krewe of Two Runs", place: "Biloxi", tags: ["night"], slot: slot("offset", { days: -3 }), usualTime: "18:00",
    seasons: { 2027: { runs: [run({ date: "2027-02-06", time: "18:00", checked }), run({ date: "2027-02-13", time: "12:00", slotException: "a second run", checked })] } } }),
  series({ ...base, id: "fx-december", name: "Krewe of December", place: "Gulfport", slot: slot("date", { month: 12, day: 5 }), usualTime: "17:00",
    seasons: { 2027: { runs: [run({ date: "2026-12-05", time: "17:00", checked })] } } }),
  series({ ...base, id: "fx-civil", calendar: "civil", name: "Saint Patrick walk", place: "Biloxi", slot: slot("date", { month: 3, day: 17 }), usualTime: "11:00", seasons: {} }),
];

const notices = [
  notice({ region: "fx", id: "fx-closure-offset-2027", kind: "closure", events: ["fx-offset"], time: "10:30", text: "The route closes at 10:30 am.", checked }),
  notice({ region: "fx", id: "fx-tow-biloxi-2027", kind: "tow", events: undefined, places: ["Biloxi"], time: undefined, text: "Cars on the route are towed.", checked }),
];

export const ROUTE_FILE = {
  type: "Feature",
  properties: {
    group: "fx-route", town: "Biloxi", year: 2026, review: "unreviewed", directionKnown: true, lengthMiles: 0.62,
    legs: [{ along: "First Street", to: "Second Street", lengthMiles: 0.31 }, { along: "Second Street", to: "Third Street", lengthMiles: 0.31 }],
    defHash: "0000000000000000", attribution: "Made up for the test",
  },
  geometry: { type: "LineString", coordinates: [[-88.9, 30.39], [-88.9, 30.395], [-88.895, 30.395], [-88.89, 30.395], [-88.89, 30.4]] },
};

export function fixtureModel() {
  return model({
    edition: edition({ live: "https://api.example.test", tagline: "Every parade, made up for the test." }),
    regions: [region({ id: "fx", slug: "fx", name: "Fixture Coast", shortName: "the Fixture Coast", title: "Every parade on the Fixture Coast", counties: ["A"], bbox: [30.3, -89, 30.5, -88.8] })],
    events, notices,
  });
}

export function writeFixture(root = MODEL_DIR) {
  const changed = writeModel(root, fixtureModel());
  const file = join(root, "data", "routes", "fx-route.geojson");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(ROUTE_FILE, null, 2)}\n`);
  return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(writeFixture(process.argv[2] ?? MODEL_DIR).join("\n") || "nothing changed");
}
