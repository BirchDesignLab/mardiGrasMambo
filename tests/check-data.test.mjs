import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkData } from "../lib/check-data.mjs";

const real = JSON.parse(readFileSync(new URL("../data/parades.json", import.meta.url), "utf8"));

function fixture() {
  return {
    version: 1,
    regions: { r: { name: "Region", counties: ["A", "B"] } },
    sources: {
      org: { name: "Org", kind: "organiser", url: "https://example.org/" },
      news: { name: "News", kind: "news", url: "https://example.com/" },
    },
    parades: [
      {
        id: "p1",
        name: "Parade one",
        region: "r",
        city: "Town",
        counties: ["A"],
        organiser: "Krewe One",
        tags: ["day"],
        slot: { type: "offset", days: -3 },
        usualTime: "12:00",
        follows: null,
        route: { status: "none", group: null, note: "" },
        years: {
          2027: { date: "2027-02-06", time: "12:00", status: "confirmed", sources: ["org"], checked: "2026-11-23" },
        },
      },
      {
        id: "p2",
        name: "Parade two",
        region: "r",
        city: "Town",
        counties: ["B"],
        organiser: null,
        tags: ["night"],
        slot: { type: "offset", days: 0 },
        usualTime: null,
        follows: "p1",
        route: { status: "text", group: "g", note: "" },
        years: {},
      },
    ],
  };
}

function problems(mutate) {
  const d = fixture();
  mutate(d);
  return checkData(d);
}

function assertProblem(mutate, where) {
  const found = problems(mutate);
  assert.ok(found.length > 0, "expected a problem");
  if (where) assert.ok(found.some((p) => p.where.includes(where)), JSON.stringify(found));
}

test("fixture is clean", () => {
  assert.deepEqual(checkData(fixture()), []);
});

test("real data is clean and has 26 parades", () => {
  assert.deepEqual(checkData(real), []);
  assert.equal(real.parades.length, 26);
});

test("never throws on junk", () => {
  for (const junk of [null, 5, "x", [], {}, { version: 1, regions: [], sources: 3, parades: {} }]) {
    assert.ok(checkData(junk).length > 0);
  }
});

test("rule 1: version, regions, sources, parades", () => {
  assertProblem((d) => { d.version = 2; }, "version");
  assertProblem((d) => { delete d.regions; }, "regions");
  assertProblem((d) => { d.sources = []; }, "sources");
  assertProblem((d) => { d.parades = {}; }, "parades");
});

test("rule 2: sources", () => {
  assertProblem((d) => { delete d.sources.org.name; }, "sources.org");
  assertProblem((d) => { d.sources.org.kind = "blog"; }, "sources.org");
  assertProblem((d) => { d.sources.org.url = "http://example.org/"; }, "sources.org");
});

test("rule 3: ids unique and well formed", () => {
  assertProblem((d) => { d.parades[1].id = "p1"; }, "p1");
  assertProblem((d) => { d.parades[1].id = "Bad_Id"; });
});

test("rule 4: region and counties", () => {
  assertProblem((d) => { d.parades[0].region = "nope"; }, "p1");
  assertProblem((d) => { d.parades[0].counties = ["Z"]; }, "p1");
  assertProblem((d) => { d.parades[0].counties = []; }, "p1");
});

test("rule 5: tags", () => {
  assertProblem((d) => { d.parades[0].tags = ["day", "bogus"]; }, "p1");
  assertProblem((d) => { d.parades[0].tags = ["day", "night"]; }, "p1");
  assertProblem((d) => { d.parades[0].tags = ["kids"]; }, "p1");
});

test("rule 6: slot resolves", () => {
  assertProblem((d) => { d.parades[0].slot = { type: "bogus" }; }, "p1");
  assertProblem((d) => { d.parades[0].slot = { type: "nth-weekday", month: 1, n: 9, weekday: "sat" }; }, "p1");
});

test("rule 7: times", () => {
  assertProblem((d) => { d.parades[0].usualTime = "24:00"; }, "p1");
  assertProblem((d) => { d.parades[0].usualTime = "9:00"; }, "p1");
  assertProblem((d) => { d.parades[0].years["2027"].time = "12:60"; }, "p1");
});

test("rule 8: follows", () => {
  assertProblem((d) => { d.parades[1].follows = "ghost"; }, "p2");
  assertProblem((d) => { d.parades[1].follows = "p2"; }, "p2");
});

test("rule 9: route", () => {
  assertProblem((d) => { d.parades[0].route.status = "bogus"; }, "p1");
  assertProblem((d) => { d.parades[0].route.group = "g"; }, "p1");
  assertProblem((d) => { d.parades[1].route.group = null; }, "p2");
});

test("rule 10: year entries", () => {
  assertProblem((d) => { d.parades[0].years.abc = d.parades[0].years["2027"]; delete d.parades[0].years["2027"]; }, "p1");
  assertProblem((d) => { d.parades[0].years["2027"].date = "2027-13-40"; }, "p1");
  assertProblem((d) => { d.parades[0].years["2027"].status = "maybe"; }, "p1");
  assertProblem((d) => { d.parades[0].years["2027"].sources = []; }, "p1");
  assertProblem((d) => { d.parades[0].years["2027"].sources = ["ghost"]; }, "p1");
  assertProblem((d) => { d.parades[0].years["2027"].checked = "yesterday"; }, "p1");
});

test("rule 11: confirmed needs a primary source", () => {
  assertProblem((d) => { d.parades[0].years["2027"].sources = ["news"]; }, "p1");
  assert.deepEqual(problems((d) => {
    d.parades[0].years["2027"].sources = ["news"];
    d.parades[0].years["2027"].status = "reported";
  }), []);
});

test("rule 12: slot agreement and exception", () => {
  assertProblem((d) => { d.parades[0].years["2027"].date = "2027-02-07"; }, "p1");
  assert.deepEqual(problems((d) => {
    d.parades[0].years["2027"].date = "2027-02-07";
    d.parades[0].years["2027"].slotException = "moved for weather";
  }), []);
});

test("rule 13: stray text", () => {
  assertProblem((d) => { d.parades[0].name = "Parade \u2014 one"; });
  assertProblem((d) => { d.parades[0].route.note = "mail me@example.org"; });
  assertProblem((d) => { d.parades[0].years["2027"].note = "call 12345678901"; }, "note");
  assert.deepEqual(problems((d) => { d.parades[0].route.note = "year 2027 and 123456789"; }), []);
});
