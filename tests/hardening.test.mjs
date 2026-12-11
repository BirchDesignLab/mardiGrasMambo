// Tests for the review notes deferred from the first data-layer run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, weekdayOf, fatTuesday, resolveSlot } from "../lib/carnival.mjs";
import { checkData } from "../lib/check-data.mjs";
import { season, summary } from "../lib/season.mjs";
import { frozenData } from "./fixtures/data.mjs";

const realPath = fileURLToPath(new URL("../data/parades.json", import.meta.url));
const real = () => JSON.parse(readFileSync(realPath, "utf8"));
const script = (name) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
const run = (name, ...args) => spawnSync(process.execPath, [script(name), ...args], { encoding: "utf8" });

function fixture() {
  return {
    version: 1,
    regions: { r: { name: "Region", counties: ["A"] } },
    sources: { org: { name: "Org", kind: "organiser", url: "https://example.org/" } },
    parades: [
      {
        id: "p1",
        name: "Parade one",
        region: "r",
        city: "Town",
        counties: ["A"],
        organiser: null,
        tags: ["day"],
        slot: { type: "offset", days: -3 },
        usualTime: "12:00",
        follows: null,
        route: { status: "none", group: null, note: "" },
        years: {
          2027: { date: "2027-02-06", time: "12:00", status: "confirmed", sources: ["org"], checked: "2026-11-23" },
        },
      },
    ],
  };
}

function has(mutate, where, expected) {
  const d = fixture();
  mutate(d);
  const found = checkData(d);
  assert.ok(
    found.some((p) => p.where.includes(where) && p.problem.includes(expected)),
    `expected "${expected}" at ${where}, got ${JSON.stringify(found)}`,
  );
}

test("dates: impossible calendar dates are refused", () => {
  assert.throws(() => addDays("2026-02-30", 0), /invalid ISO date/);
  assert.throws(() => weekdayOf("2027-13-01"), /invalid ISO date/);
  assert.equal(addDays("2028-02-29", 0), "2028-02-29");
});

test("dates: a bad year is named as a bad year", () => {
  for (const y of [1.5, "2027", NaN, undefined, 0, 99999]) {
    assert.throws(() => fatTuesday(y), /year/);
    assert.throws(() => resolveSlot({ type: "offset", days: 0 }, y), /year/);
  }
});

test("checker: prototype names are not regions or sources", () => {
  has((d) => { d.parades[0].region = "__proto__"; }, "p1", "unknown region");
  has((d) => { d.parades[0].region = "constructor"; }, "p1", "unknown region");
  has((d) => { d.parades[0].years["2027"].sources = ["__proto__"]; }, "p1", "unknown source");
  has((d) => { d.parades[0].years["2027"].sources = ["toString"]; }, "p1", "unknown source");
});

test("checker: an empty slotException does not silence slot agreement", () => {
  for (const bad of ["", "   ", null, false, 0, true]) {
    has((d) => {
      d.parades[0].years["2027"].date = "2027-02-07";
      d.parades[0].years["2027"].slotException = bad;
    }, "p1", "does not match slot");
    has((d) => { d.parades[0].years["2027"].slotException = bad; }, "p1", "slotException must be");
  }
});

test("checker: region entries need a name and counties", () => {
  has((d) => { delete d.regions.r.counties; }, "regions.r", "counties");
  has((d) => { d.regions.r.counties = []; }, "regions.r", "counties");
  has((d) => { d.regions.r.counties = ["A", 3]; }, "regions.r", "counties");
  has((d) => { delete d.regions.r.name; }, "regions.r", "needs a name");
  has((d) => { d.regions.r = "x"; }, "regions.r", "not an object");
});

test("checker: stray text in a parade is reported under the parade id", () => {
  has((d) => { d.parades[0].years["2027"].note = "a \u2014 b"; }, "p1", "em dash");
});

test("check-data script: clean data exits 0 with the summary line", () => {
  const r = run("check-data.mjs");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^\d+ parades, 0 problems\s*$/);
});

test("check-data script: bad data exits 1, lists problems, then the summary", () => {
  const dir = mkdtempSync(join(tmpdir(), "parade-check-"));
  const bad = frozenData();
  bad.parades[0].tags = ["bogus"];
  const file = join(dir, "bad.json");
  writeFileSync(file, JSON.stringify(bad));
  const r = run("check-data.mjs", file);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /unknown tag: bogus/);
  assert.match(r.stdout, /\d+ parades, [1-9]\d* problems\s*$/);
});

test("check-data script: an unreadable or broken file exits 1 with a summary", () => {
  const dir = mkdtempSync(join(tmpdir(), "parade-check-"));
  const missing = run("check-data.mjs", join(dir, "nope.json"));
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /0 parades, 1 problems\s*$/);
  const file = join(dir, "broken.json");
  writeFileSync(file, "{ not json");
  const broken = run("check-data.mjs", file);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /0 parades, 1 problems\s*$/);
});

test("season: rows do not share arrays with the data", () => {
  const data = real();
  const before = JSON.stringify(data);
  for (const row of season(data, 2027)) row.sources.push("tampered");
  assert.equal(JSON.stringify(data), before);
});

test("season script: a bad year exits 1 and says so on stderr", () => {
  for (const arg of ["", "abc", "20x7", "1.5", "27"]) {
    const r = run("season.mjs", arg);
    assert.equal(r.status, 1, `arg ${JSON.stringify(arg)}`);
    assert.match(r.stderr, /bad year/);
    assert.equal(r.stdout, "");
  }
});

test("season script: a good year prints the season", () => {
  const r = run("season.mjs", "2027");
  assert.equal(r.status, 0);
  const s = summary(season(real(), 2027));
  assert.ok(r.stdout.includes(`2027: ${s.total} parades (${s.confirmed} confirmed, ${s.reported} reported, ${s.expected} expected)`), r.stdout);
});
