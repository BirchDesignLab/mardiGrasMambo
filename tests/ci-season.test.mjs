import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withRuns, writtenRuns } from "../lib/occurrences.mjs";
import { loadAt, seasonMarkdown } from "../scripts/ci/season-report.mjs";
import { notice, run, series, source } from "./fixtures/build.mjs";
import { seasonLines } from "../scripts/season.mjs";
import { calendar, gantt, pie, readiness, dataDiff, mermaidSafe, FAT_TUESDAY_MARK } from "../scripts/ci/season-lib.mjs";

const rows = [
  { id: "a", name: "Alpha parade", city: "Biloxi", date: "2027-01-30", status: "confirmed" },
  { id: "b", name: "Beta: the walk", city: "Gulfport", date: "2027-01-30", status: "expected" },
  { id: "c", name: "Gamma", city: "Pascagoula", date: "2027-02-06", status: "reported" },
];
const parades = [
  { id: "a", name: "Alpha parade", place: "Biloxi", counties: ["Harrison"], route: { status: "map-seen" } },
  { id: "b", name: "Beta: the walk", place: "Gulfport", counties: ["Harrison"], route: { status: "none" } },
  { id: "c", name: "Gamma", place: "Pascagoula", counties: ["Jackson"], route: { status: "text" } },
];

test("calendar: a table per month, dots per parade, Fat Tuesday marked, weeks start Sunday", () => {
  const md = calendar(rows, "2027-02-09");
  assert.match(md, /\*\*January 2027\*\*/);
  assert.match(md, /\*\*February 2027\*\*/);
  assert.match(md, /\*\*30\*\*<br>●●/);
  assert.match(md, new RegExp(`\\*\\*9\\*\\* ${FAT_TUESDAY_MARK}<br>`));
  // 2027-01-01 is a Friday: five blank cells, then 1.
  assert.match(md, /^\| {3}\| {3}\| {3}\| {3}\| {3}\| 1 \| 2 \|$/m);
  for (const line of md.split("\n").filter((l) => l.startsWith("| ") && !l.includes("Sun"))) {
    assert.equal(line.split(" | ").length, 7, line);
  }
});

test("calendar: Fat Tuesday alone still gets its month", () => {
  const md = calendar([{ date: "2027-01-02" }], "2027-02-09");
  assert.match(md, /February 2027/);
});

test("gantt: sections by county, labels as tags, names made safe", () => {
  const md = gantt(rows, parades, "2027-02-09", 2027);
  assert.match(md, /^```mermaid\ngantt/);
  assert.match(md, /section Harrison[\s\S]*section Jackson[\s\S]*section Fat Tuesday/);
  assert.match(md, /Alpha parade \(Biloxi\) :done, 2027-01-30, 1d/);
  assert.match(md, /Beta the walk \(Gulfport\) :2027-01-30, 1d/);
  assert.match(md, /Gamma \(Pascagoula\) :active, 2027-02-06, 1d/);
  assert.equal(mermaidSafe("a:b;c#d"), "a b c d");
});

test("pie leaves out empty slices", () => {
  const md = pie({ Confirmed: 1, Reported: 0, Expected: 2 }, "t");
  assert.ok(md.includes('"Confirmed" : 1'));
  assert.ok(!md.includes("Reported"));
});

test("readiness counts the yearly hand work", () => {
  const routes = [{ group: "x", town: "Biloxi", review: "developer-reviewed" }, { group: "y", town: "Gulfport", review: "unreviewed" }];
  const r = readiness({ rows, routes, parades, noticeGaps: [parades[2]] });
  assert.deepEqual(r.map(([, done, total]) => [done, total]), [[2, 3], [1, 2], [2, 3], [2, 3]]);
  assert.deepEqual(r[1][3], ["y (Gulfport)"]);
  assert.deepEqual(r[0][3], ["Beta: the walk"]);
});

const alpha = (over = {}) => series({ id: "a", name: "Alpha", place: "Biloxi", route: { status: "text", group: null, note: "" }, usualTime: null, ...over });
const view = (events, notices = [], sources = {}, organisers = {}) => ({ events, notices, sources, organisers });

test("dataDiff names what changed", () => {
  const before = view(
    [
      alpha({ seasons: { 2027: { runs: [run({ date: "2027-01-30", time: null, evidence: "reported", checked: "2026-11-01" })] } } }),
      series({ id: "gone", name: "Gone", place: "Waveland", seasons: {} }),
    ],
    [notice({ id: "n1", season: "2026", kind: "bus" })],
    { s1: {} },
  );
  const after = view(
    [
      alpha({ route: { status: "map-seen", group: null, note: "" }, seasons: { 2027: { runs: [run({ date: "2027-01-30", time: "18:00", checked: "2026-11-20" })] } } }),
      series({ id: "new", name: "New", place: "Gautier", seasons: {} }),
    ],
    [notice({ id: "n2", season: "2027", kind: "tow" })],
    { s1: {}, s2: {} },
  );
  const changes = dataDiff(before, after,
    [{ group: "r", review: "unreviewed", defHash: "1", lengthMiles: 1, boxedIn: 0 }],
    [{ group: "r", review: "developer-reviewed", defHash: "2", lengthMiles: 1.2, boxedIn: 3 }]);
  const all = changes.join("\n");
  assert.match(all, /Added parade \*\*New\*\* \(Gautier\)/);
  assert.match(all, /Removed parade \*\*Gone\*\* \(Waveland\)/);
  assert.match(all, /\*\*Alpha\*\* 2027: `2027-01-30 --:-- reported` → `2027-01-30 18:00 confirmed`/);
  assert.match(all, /\*\*Alpha\*\* route: text → map-seen/);
  assert.match(all, /Added 2027 tow notice `n2`/);
  assert.match(all, /Removed 2026 bus notice `n1`/);
  assert.match(all, /Added source `s2`/);
  assert.match(all, /Route `r`: unreviewed → \*\*developer-reviewed\*\*/);
  assert.match(all, /Route `r` retraced: 1 mi → 1.2 mi/);
  assert.match(all, /boxed-in streets: 0 → 3/);
});

test("dataDiff: a recheck alone is noted; no change is empty", () => {
  const at = (checked) => view([alpha({ seasons: { 2027: { runs: [run({ checked })] } } })]);
  assert.deepEqual(dataDiff(at("2026-11-01"), at("2026-11-01")), []);
  assert.deepEqual(dataDiff(at("2026-11-01"), at("2026-11-20")), ["**Alpha** 2027: rechecked 2026-11-20"]);
});

test("dataDiff: a run's state, new date, a second run and a new season are all shown", () => {
  const withRuns = (...runs) => view([alpha({ seasons: { 2027: { runs } } })]);
  const base = run({ date: "2027-02-06", time: "12:00" });
  assert.deepEqual(dataDiff(withRuns(base), withRuns({ ...base, state: "cancelled" })),
    ["**Alpha** 2027: `2027-02-06 12:00 confirmed` → `2027-02-06 12:00 confirmed cancelled`"]);
  assert.deepEqual(dataDiff(withRuns(base), withRuns(run({ date: "2027-02-13", time: "12:00", state: "moved", movedFrom: "2027-02-06", slotException: "Rain" }))),
    ["**Alpha** 2027: `2027-02-06 12:00 confirmed` → `2027-02-13 12:00 confirmed moved from 2027-02-06`"]);
  assert.deepEqual(dataDiff(withRuns(base), withRuns(run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-06", slotException: "Rain" }))),
    ["**Alpha** 2027: `2027-02-06 12:00 confirmed` → `no date --:-- confirmed postponed from 2027-02-06`"]);
  const second = run({ date: "2027-02-07", time: "13:00", slotException: "Added day" });
  assert.deepEqual(dataDiff(withRuns(base), withRuns(base, second)),
    ["**Alpha** 2027: `2027-02-06 12:00 confirmed` → `2027-02-06 12:00 confirmed; 2027-02-07 13:00 confirmed`"]);
  const later = view([alpha({ seasons: { 2027: { runs: [base] }, 2028: { runs: [run({ date: "2028-02-19" })] } } })]);
  assert.deepEqual(dataDiff(withRuns(base), later), ["**Alpha** 2028: none → `2028-02-19 12:00 confirmed`"]);
});

test("dataDiff: place, usual time and the organiser's name are compared as words", () => {
  const organisers = { "old-id": { name: "Old Name" }, "new-id": { name: "New Name" } };
  const before = view([alpha({ organiser: "old-id", usualTime: "18:00" })], [], {}, organisers);
  const after = view([alpha({ organiser: "new-id", place: "Gulfport", usualTime: "13:00" })], [], {}, organisers);
  assert.deepEqual(dataDiff(before, after), [
    "**Alpha** place: `Biloxi` → `Gulfport`",
    "**Alpha** usualTime: `18:00` → `13:00`",
    "**Alpha** organiser: `Old Name` → `New Name`",
  ]);
  const renamed = view([alpha({ organiser: "old-id" })], [], {}, { "old-id": { name: "Renamed" } });
  assert.deepEqual(dataDiff(view([alpha({ organiser: "old-id" })], [], {}, organisers), renamed), ["**Alpha** organiser: `Old Name` → `Renamed`"]);
});

test("dataDiff: a changed notice is named by its season", () => {
  const was = view([], [notice({ id: "n1", season: "2027", kind: "closure", text: "One." })]);
  const now = view([], [notice({ id: "n1", season: "2027", kind: "closure", text: "Two." })]);
  assert.deepEqual(dataDiff(was, now), ["Changed 2027 closure notice `n1`"]);
});

// A repository whose only parade data is the old single file, as main's is before the cut-over.
const base = join(tmpdir(), `mambo-history-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));

function legacyRepo(parade) {
  const dir = join(base, "legacy");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "data"), { recursive: true });
  const git = (...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  writeFileSync(join(dir, "data/parades.json"), JSON.stringify({
    version: 1,
    regions: { "ms-coast": { name: "Coast", shortName: "the Coast", title: "Every parade", slug: "coast", counties: ["Harrison"], bbox: [1, 2, 3, 4], osm: "ms.osm.pbf" } },
    sources: { "wlox-1": { name: "WLOX list", kind: "news", url: "https://www.wlox.com/list" } },
    parades: [parade],
    notices: [],
  }));
  writeFileSync(join(dir, "data/site.json"), JSON.stringify({ name: "Mambo", shortName: "M", tagline: "T", origin: "https://x.example", corrections: null, live: null, turnstileSiteKey: null, timeZone: "America/Chicago" }));
  git("add", "data");
  git("commit", "-q", "-m", "legacy");
  return dir;
}

test("loadAt reads the data and routes at a ref that has only data/parades.json, converted", () => {
  const dir = legacyRepo({
    id: "p1", name: "Parade one", region: "ms-coast", city: "Biloxi", counties: ["Harrison"], organiser: "Krewe One", tags: ["day"],
    slot: { type: "offset", days: -3 }, usualTime: "12:00", follows: null, route: { status: "none", group: null, note: "" },
    years: { 2027: { date: "2027-02-06", time: "12:00", status: "reported", sources: ["wlox-1"], checked: "2026-11-23" } },
  });
  const { data, routes } = loadAt("HEAD", dir);
  assert.deepEqual(routes, []);
  assert.deepEqual(data.events.map((e) => [e.id, e.place, writtenRuns(e, "2027").map((r) => [r.date, r.evidence])]), [["p1", "Biloxi", [["2027-02-06", "reported"]]]]);
  assert.equal(data.organisers[data.events[0].organiser].name, "Krewe One");
  assert.deepEqual(Object.keys(data.sources), ["wlox-1"]);
});

test("a base that still has data/parades.json diffs against a head in the new files", () => {
  const dir = legacyRepo({
    id: "p1", name: "Parade one", region: "ms-coast", city: "Biloxi", counties: ["Harrison"], organiser: "Krewe One", tags: ["day"],
    slot: { type: "offset", days: -3 }, usualTime: "12:00", follows: null, route: { status: "none", group: null, note: "" },
    years: { 2027: { date: "2027-02-06", time: "12:00", status: "reported", sources: ["wlox-1"], checked: "2026-11-23" } },
  });
  const was = loadAt("HEAD", dir).data;
  const now = structuredClone(was);
  now.events[0] = withRuns(now.events[0], "2027", [{ ...writtenRuns(now.events[0], "2027")[0], evidence: "confirmed" }]);
  assert.deepEqual(dataDiff(was, now), ["**Parade one** 2027: `2027-02-06 12:00 reported` → `2027-02-06 12:00 confirmed`"]);
  assert.deepEqual(dataDiff(was, was), []);
});

test("seasonMarkdown: the season's counts, and what a change does when a base is given", () => {
  const here = view([alpha()], [notice({ events: ["a"] })], { org: source() });
  const there = view([alpha({ seasons: { 2027: { runs: [run({ evidence: "reported" })] } } })], [notice({ events: ["a"] })], { org: source() });
  const plain = seasonMarkdown(here, [], "2026-12-11");
  assert.match(plain, /^## The 2027 season/);
  assert.match(plain, /\*\*1 parades\*\* in 1 towns/);
  assert.doesNotMatch(plain, /What this change does/);
  const changed = seasonMarkdown(here, [], "2026-12-11", { ref: "base", data: there, routes: [] });
  assert.match(changed, /### What this change does to the data\n\n- \*\*Alpha\*\* 2027: `2027-02-06 12:00 reported` → `2027-02-06 12:00 confirmed`/);
  assert.match(seasonMarkdown(here, [], "2026-12-11", { ref: "gone", error: "bad ref" }), /Could not read the data at `gone`: bad ref/);
});

test("a postponed run and a not-held run do not break the season report or the season script", () => {
  const post = series({ id: "post", name: "Postponed parade", place: "Gulfport", seasons: { 2027: { runs: [run({ date: null, time: null, state: "postponed", movedFrom: "2027-02-05" })] } } });
  const held = series({ id: "held", name: "Not held parade", place: "Pascagoula", seasons: { 2027: { runs: [run({ date: null, time: null, state: "not-held" })] } } });
  const data = view([alpha(), post, held], [notice({ events: ["a"] })], { org: source() });

  const md = seasonMarkdown(data, [], "2026-12-11");
  assert.match(md, /\*\*2 parades\*\* in 2 towns/);
  assert.match(md, /Postponed parade \(Gulfport\) :/);
  assert.doesNotMatch(md, /Not held parade \(/);
  assert.doesNotMatch(md, /null|undefined|NaN/);

  const lines = seasonLines(data, "2027");
  assert.match(lines.find((l) => l.includes("Postponed parade")), /^2027-02-05 {2}fri {2}--:-- {2}confirmed/);
  assert.equal(lines.some((l) => l.includes("Not held parade") && /^\d{4}-/.test(l)), false);
  assert.match(lines.find((l) => l.startsWith("2027:")), /^2027: 2 parades \(2 confirmed, 0 reported, 0 expected\), 2027-02-05 to 2027-02-06$/);
  assert.equal(lines.some((l) => /null|undefined|NaN/.test(l)), false);
});
