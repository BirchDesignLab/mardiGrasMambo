import { test } from "node:test";
import assert from "node:assert/strict";
import { flat } from "../lib/data-files.mjs";
import { writtenRuns } from "../lib/occurrences.mjs";
import { readableSource, recheckTargets, pagesToRead, recheckByPages } from "../lib/season-recheck.mjs";
import { model, region, run, series, source } from "./fixtures/build.mjs";

const READ = "2026-12-17";
const NAME = "Krewe of Neptune parade";
const CTX = { at: "2026-12-17T12:00:00Z", by: "season-data-pr" };

const sources = {
  org: source({ name: "Org", url: "https://example.org/neptune" }),
  "org-2027": source({ name: "Org 2027", url: "https://example.org/2027" }),
  "org-2026": source({ name: "Org 2026", url: "https://example.org/2026" }),
  proj: source({ name: "Projected list", kind: "tourism", url: "https://proj.example/list", publisher: "projp" }),
  nola: source({ name: "A list", kind: "tourism", url: "https://www.mardigrasneworleans.com/parades/" }),
  echo: source({ name: "An echo list", kind: "tourism", url: "https://echo.example/list" }),
  bare: source({ name: "No address", url: "" }),
};
const publishers = { example: { name: "Example", url: "https://example.org" }, projp: { name: "Projected", url: "https://proj.example", projected: true } };

const withRun = (over = {}, extra = {}) => series({ id: "neptune", name: NAME, region: "r", organiser: "krewe-one", seasons: { 2027: { runs: [run({ checked: "2026-12-10", sources: ["org"], ...over })] } }, ...extra });
const build = (events) => model({ events, sources, publishers, regions: [region()] });
const text = (s) => ({ ok: true, kind: "text", text: s });
const only = (m) => writtenRuns(flat(m).events[0], "2027")[0];

function recheckWith(m, pages, over = {}) {
  const targets = recheckTargets(m, "2027", { read: READ, ...over });
  return { targets, ...recheckByPages({ model: m, season: "2027", read: READ, pages, targets, ...CTX }) };
}

test("a page that still names the run's date moves checked, and nothing else", () => {
  const m = build([withRun()]);
  const out = recheckWith(m, { org: text("Krewe of Neptune rolls Saturday, February 6, 2027 at noon.") });
  assert.equal(only(out.model).checked, READ);
  assert.deepEqual({ ...only(out.model), checked: "x" }, { ...only(m), checked: "x" });
  assert.deepEqual(out.moved, [{ id: "neptune", name: NAME, season: "2027", source: "org", from: "2026-12-10" }]);
  assert.deepEqual(out.notRechecked, []);
  assert.equal(only(m).checked, "2026-12-10", "the model passed in is not touched");
});

test("a month and day with no year on the page counts when the weekday fits the season", () => {
  const m = build([withRun()]);
  assert.equal(recheckWith(m, { org: text("Neptune: Sat Feb 6, noon") }).moved.length, 1);
  assert.equal(recheckWith(m, { org: text("Neptune: Feb. 6") }).moved.length, 1);
});

test("no move: another year's weekday on our month and day, another day, another year", () => {
  const m = build([withRun()]);
  for (const page of ["Neptune: Fri Feb 6, noon", "Neptune rolls Saturday, February 13, 2027", "Neptune rolls Saturday, February 6, 2026", "Neptune rolls on a day to be announced"]) {
    const out = recheckWith(m, { org: text(page) });
    assert.equal(out.moved.length, 0, page);
    assert.equal(only(out.model).checked, "2026-12-10", page);
    assert.match(out.notRechecked[0].why, /org: no date found for 2027-02-06/);
  }
});

test("no move: a page that could not be read, a file, or a page with no date", () => {
  const m = build([withRun()]);
  const refused = recheckWith(m, { org: { ok: false, error: "HTTP 403" } });
  assert.equal(only(refused.model).checked, "2026-12-10");
  assert.deepEqual(refused.notRechecked, [{ id: "neptune", name: NAME, season: "2027", date: "2027-02-06", checked: "2026-12-10", days: 7, why: "org: page not read (HTTP 403)" }]);
  assert.match(recheckWith(m, { org: { ok: true, kind: "binary", hash: "x" } }).notRechecked[0].why, /org: a file, not read/);
  assert.match(recheckWith(m, {}).notRechecked[0].why, /org: page not read \(not fetched\)/);
  assert.match(recheckWith(m, { org: text("Welcome to the Neptune page.") }).notRechecked[0].why, /no date found/);
});

test("no move: a page that names our date beside another one near the parade goes to the list", () => {
  const m = build([withRun()]);
  for (const page of ["Neptune is postponed from Saturday, February 6, 2027 to Saturday, February 13, 2027", "Neptune rolls Feb. 6 (last year Feb. 7 2026 was cold) and Sat Feb 13"]) {
    const out = recheckWith(m, { org: text(page) });
    assert.equal(out.moved.length, 0, page);
    assert.equal(only(out.model).checked, "2026-12-10", page);
    assert.match(out.notRechecked[0].why, /^org: names 2027-02-06 and also .*Feb 13/, page);
  }
  assert.equal(recheckWith(m, { org: text("Neptune, Saturday, February 6, 2027, rain or shine; Mardi Gras Day is Feb 9 in 2026") }).moved.length, 0);
});

test("a page many parades cite counts only near this parade's name", () => {
  const other = series({ id: "titans", name: "Krewe of Titans parade", region: "r", seasons: { 2027: { runs: [run({ checked: "2026-12-10", sources: ["org"] })] } } });
  const m = build([withRun(), other]);
  const far = `Krewe of Neptune is coming. ${"Lorem ipsum dolor sit amet. ".repeat(40)} Krewe of Titans rolls Saturday, February 6, 2027.`;
  const out = recheckWith(m, { org: text(far) });
  assert.deepEqual(out.moved.map((x) => x.id), ["titans"]);
  assert.equal(out.notRechecked[0].id, "neptune");
  const none = recheckWith(m, { org: text("A page about something else, Saturday, February 6, 2027.") });
  assert.deepEqual(none.moved, []);
  assert.match(none.notRechecked[0].why, /the parade's name is not on the page/);
});

test("any one cited page that dates the run is enough, in the order the run cites them", () => {
  const m = build([withRun({ sources: ["org", "org-2027"] })]);
  const out = recheckWith(m, { org: { ok: false, error: "HTTP 500" }, "org-2027": text("Neptune, February 6, 2027") });
  assert.deepEqual(out.moved.map((x) => x.source), ["org-2027"]);
  assert.deepEqual(pagesToRead(out.targets), ["org", "org-2027"]);
});

test("never read: a projected publisher, mardigrasneworleans.com, another season's source, a projected address, no address", () => {
  const data = flat(build([withRun()]));
  assert.equal(readableSource(data, "org", "2027"), true);
  assert.equal(readableSource(data, "org-2027", "2027"), true);
  assert.equal(readableSource(data, "org-2026", "2027"), false);
  assert.equal(readableSource(data, "proj", "2027"), false);
  assert.equal(readableSource(data, "nola", "2027"), false);
  assert.equal(readableSource(data, "bare", "2027"), false);
  assert.equal(readableSource(data, "echo", "2027"), true);
  assert.equal(readableSource(data, "echo", "2027", ["https://echo.example/list/"]), false, "a list that only repeats computed dates is projected for the run");
  for (const id of ["proj", "nola", "org-2026", "bare"]) {
    const m = build([withRun({ sources: [id] })]);
    const out = recheckWith(m, { [id]: text("Neptune, Saturday, February 6, 2027") });
    assert.deepEqual(out.targets[0].sources, [], id);
    assert.equal(out.moved.length, 0, id);
    assert.equal(only(out.model).checked, "2026-12-10", id);
    assert.match(out.notRechecked[0].why, /no readable page/, id);
  }
  const echo = recheckWith(build([withRun({ sources: ["echo"] })]), { echo: text("Neptune, Saturday, February 6, 2027") }, { projected: ["https://echo.example/list"] });
  assert.equal(echo.moved.length, 0);
});

test("targets: only a parade's rolling run checked before today, and not what the agreement rules touched", () => {
  const m = build([
    withRun(),
    withRun({ checked: READ }, { id: "today" }),
    withRun({ state: "cancelled" }, { id: "cancelled" }),
    withRun({ state: "postponed", date: null, time: null, movedFrom: "2027-02-06" }, { id: "postponed" }),
    withRun({}, { id: "retired", retired: { since: "2027", note: "Gone.", sources: ["org"], checked: "2026-11-23" } }),
    withRun({}, { id: "held" }),
    withRun({}, { id: "event", kind: "event" }),
    series({ id: "computed", name: "Krewe of Computed parade", region: "r", seasons: {} }),
  ]);
  const ids = (over) => recheckTargets(m, "2027", { read: READ, ...over }).map((t) => t.id);
  assert.deepEqual(ids(), ["neptune", "held"]);
  assert.deepEqual(ids({ skip: new Set(["held|2027"]) }), ["neptune"]);
});

test("a moved run is rechecked against its new date, and not-rechecked runs are listed oldest first", () => {
  const m = build([
    withRun({ state: "moved", movedFrom: "2027-02-06", date: "2027-02-13", slotException: "Moved a week." }),
    withRun({ checked: "2026-12-05" }, { id: "older", name: "Krewe of Older parade" }),
    withRun({ checked: "2026-12-05" }, { id: "alpha", name: "Krewe of Alpha parade" }),
  ]);
  const out = recheckWith(m, { org: text("Neptune, Saturday, February 13, 2027") });
  assert.deepEqual(out.moved.map((x) => x.id), ["neptune"]);
  assert.deepEqual(out.notRechecked.map((x) => [x.id, x.days]), [["alpha", 12], ["older", 12]]);
  assert.equal(writtenRuns(flat(out.model).events[0], "2027")[0].date, "2027-02-13");
});
