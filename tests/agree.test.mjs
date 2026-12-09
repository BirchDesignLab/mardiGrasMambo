import { test } from "node:test";
import assert from "node:assert/strict";
import { agree, agreeReport, seasonOf, strengthOf } from "../lib/agree.mjs";
import { editData } from "../lib/data-edit.mjs";
import { resolveSlot } from "../lib/carnival.mjs";

const SLOT = { type: "offset", days: -3 };
const DAY = resolveSlot(SLOT, 2027); // the Saturday before Fat Tuesday 2027
const OFF = resolveSlot({ type: "offset", days: -10 }, 2027);
const READ = "2026-12-20";

const URL = {
  news: "https://news.example/list",
  news2: "https://other-news.example/list",
  city: "https://city.example/parades",
  tour: "https://tour.example/parades",
  proj: "https://projected.example/parades",
};

function fixture(years = {}) {
  return {
    version: 1,
    regions: { "ms-coast": { name: "Coast" } },
    sources: {
      "news-2027": { name: "A news list", kind: "news", url: URL.news },
      "city-2027": { name: "City page", kind: "city", url: URL.city },
    },
    parades: [
      { id: "neptune", name: "Krewe of Neptune", region: "ms-coast", city: "Biloxi", slot: SLOT, usualTime: "18:00", years },
      { id: "gemini", name: "Krewe of Gemini", region: "ms-coast", city: "Gulfport", slot: SLOT, usualTime: "13:00", years: {} },
    ],
  };
}

const SRC = {
  news: { id: "news", name: "News list", kind: "news", url: URL.news },
  news2: { id: "news2", name: "Other news list", kind: "news", url: URL.news2 },
  city: { id: "city", name: "City page", kind: "city", url: URL.city },
  tour: { id: "tour", name: "Tourism list", kind: "tourism", url: URL.tour },
  proj: { id: "proj", name: "Projected list", kind: "tourism", url: URL.proj, projected: true },
};

const cand = (fields) => ({ name: "Krewe of Neptune", region: "ms-coast", date: DAY, time: null, place: null, note: null, match: { id: "neptune", how: "name" }, ...fields });
const result = (src, ...candidates) => ({ ...SRC[src], region: "ms-coast", state: "read", candidates });
const run = (data, ...results) => agree({ data, results, read: READ });

test("seasonOf puts December in the next season", () => {
  assert.equal(seasonOf("2026-12-31"), 2027);
  assert.equal(seasonOf("2027-02-09"), 2027);
});

test("strength: organiser, city, transit over tourism and news; projected lists are weakest", () => {
  assert.equal(strengthOf({ kind: "city" }), 3);
  assert.equal(strengthOf({ kind: "news" }), 2);
  assert.equal(strengthOf({ kind: "tourism", projected: true }), 1);
});

test("a news list adds a Reported season, citing the existing source with that address", () => {
  const out = run(fixture(), result("news", cand({ time: "18:30" })));
  assert.deepEqual(out.data.parades[0].years[2027], { date: DAY, time: "18:30", status: "reported", sources: ["news-2027"], checked: READ });
  assert.deepEqual(out.addedSources, []);
  assert.equal(out.changes[0].what, "add");
});

test("a city page adds a Confirmed season and a new source when the address is new", () => {
  const data = fixture();
  delete data.sources["city-2027"];
  const out = run(data, result("city", cand({})));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.status, "confirmed");
  assert.deepEqual(y.sources, ["city-2027"]);
  assert.deepEqual(out.addedSources, ["city-2027"]);
  assert.equal(out.data.sources["city-2027"].kind, "city");
});

test("the data passed in is not changed", () => {
  const data = fixture();
  const before = JSON.stringify(data);
  run(data, result("city", cand({})));
  assert.equal(JSON.stringify(data), before);
});

test("Reported becomes Confirmed; the old time stays only in the note", () => {
  const data = fixture({ 2027: { date: DAY, time: "18:30", status: "reported", sources: ["news-2027"], checked: "2026-12-01" } });
  const out = run(data, result("city", cand({})));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.status, "confirmed");
  assert.equal(y.time, null);
  assert.deepEqual(y.sources, ["city-2027", "news-2027"]);
  assert.match(y.note, /A news list gives 6:30 pm\./);
  assert.equal(out.changes[0].what, "upgrade");
});

test("Reported becomes Confirmed on another date; the old date goes in the note", () => {
  const data = fixture({ 2027: { date: OFF, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-01", slotException: "x" } });
  const out = run(data, result("city", cand({ time: "18:00" })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.date, DAY);
  assert.deepEqual(y.sources, ["city-2027"]);
  assert.equal(y.slotException, undefined);
  assert.match(y.note, /A news list gave/);
});

test("a weaker source never changes a Confirmed date; its date goes in the note", () => {
  const data = fixture({ 2027: { date: DAY, time: "18:00", status: "confirmed", sources: ["city-2027"], checked: "2026-12-01" } });
  const out = run(data, result("news", cand({ date: OFF, time: "19:00" })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.date, DAY);
  assert.equal(y.status, "confirmed");
  assert.match(y.note, /^A news list gives .* at 7:00 pm\.$/);
  assert.equal(out.changes[0].what, "note");
});

test("two sources of the same weight that disagree are held; nothing is written", () => {
  const out = run(fixture(), result("news", cand({})), result("news2", cand({ date: OFF })));
  assert.equal(out.data.parades[0].years[2027], undefined);
  assert.equal(out.changes.length, 0);
  assert.match(out.held[0].why, /same weight disagree/);
});

test("a source of the same weight, not cited, with another date: noted and held, date kept", () => {
  const data = fixture({ 2027: { date: DAY, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-01" } });
  const out = run(data, result("news2", cand({ date: OFF })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.date, DAY);
  assert.match(y.note, /A news list gives/);
  assert.equal(out.held.length, 1);
});

test("the cited source read again with a new date: the parade moved", () => {
  const data = fixture({ 2027: { date: OFF, time: null, status: "confirmed", sources: ["city-2027"], checked: "2026-12-01", slotException: "Moved." } });
  const out = run(data, result("city", cand({ time: "18:00" })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.date, DAY);
  assert.equal(y.time, "18:00");
  assert.equal(y.slotException, undefined);
  assert.equal(out.changes[0].what, "moved");
});

test("a projected list never writes a date", () => {
  const out = run(fixture(), result("proj", cand({ time: "18:00" })));
  assert.equal(out.data.parades[0].years[2027], undefined);
  assert.equal(out.changes.length, 0);
});

test("a time read with no am or pm is not taken", () => {
  const out = run(fixture(), result("news", cand({ time: "18:30", note: 'time written as "6:30" with no am or pm' })));
  assert.equal(out.data.parades[0].years[2027].time, null);
});

test("a time comes only from a source at the date's weight", () => {
  const out = run(fixture(), result("city", cand({})), result("news", cand({ time: "18:30" })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.status, "confirmed");
  assert.equal(y.time, null);
  assert.deepEqual(y.sources, ["city-2027"]);
});

test("sources of the same weight with different times: no time, and the note says so", () => {
  const out = run(fixture(), result("news", cand({ time: "18:00" })), result("news2", cand({ time: "18:30" })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.time, null);
  assert.equal(y.note, "Sources give 6:00 pm and 6:30 pm.");
  assert.equal(y.sources.length, 2);
});

test("a time added to a season with none; a different time from another source goes in the note", () => {
  const data = fixture({ 2027: { date: DAY, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-01" } });
  let out = run(data, result("news2", cand({ time: "18:00" })));
  assert.equal(out.data.parades[0].years[2027].time, "18:00");
  out = run(out.data, result("tour", cand({ time: "19:00" })));
  const y = out.data.parades[0].years[2027];
  assert.equal(y.time, "18:00");
  assert.match(y.note, /A tourism list gives 7:00 pm\./);
});

test("the cited source with a new time changes the time", () => {
  const data = fixture({ 2027: { date: DAY, time: "18:00", status: "reported", sources: ["news-2027"], checked: "2026-12-01" } });
  const out = run(data, result("news", cand({ time: "18:30" })));
  assert.equal(out.data.parades[0].years[2027].time, "18:30");
  assert.equal(out.changes[0].what, "time");
});

test("off the slot: one news list is held, a city page writes it with a reason, two lists write it", () => {
  let out = run(fixture(), result("news", cand({ date: OFF })));
  assert.equal(out.data.parades[0].years[2027], undefined);
  assert.match(out.held[0].why, /off the usual slot/);

  out = run(fixture(), result("city", cand({ date: OFF })));
  assert.equal(out.data.parades[0].years[2027].slotException, "Off the usual day; the city's page gives this date.");

  out = run(fixture(), result("news", cand({ date: OFF })), result("tour", cand({ date: OFF })));
  assert.equal(out.data.parades[0].years[2027].slotException, "Off the usual day; a news list and a tourism list give this date.");
});

test("reading the cited source again moves checked; nothing else changes", () => {
  const data = fixture({ 2027: { date: DAY, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-01" } });
  const out = run(data, result("news", cand({})));
  assert.equal(out.data.parades[0].years[2027].checked, READ);
  assert.deepEqual(out.changes.map((c) => c.what), ["checked"]);
});

test("a candidate placed in another parade town is held as a probable mismatch", () => {
  const out = run(fixture(), result("news", cand({ place: "Gulfport" })));
  assert.equal(out.data.parades[0].years[2027], undefined);
  assert.match(out.held[0].why, /probably another parade/);
});

test("nothing is removed: a parade a list leaves out is reported; unknown names are reported", () => {
  const data = fixture({ 2027: { date: DAY, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-01" } });
  const out = run(data, result("news2", cand({ name: "Krewe of Somewhere New", match: { id: null } })));
  assert.equal(out.data.parades.length, 2);
  assert.ok(out.data.parades[0].years[2027]);
  assert.deepEqual(out.missing.map((m) => m.id), ["neptune", "gemini"]);
  assert.equal(out.unmatched[0].name, "Krewe of Somewhere New");
  assert.match(agreeReport(out), /Possible new parades \(1\)/);
});

test("a name covering two parades writes both", () => {
  const out = run(fixture(), result("news", cand({ name: "Neptune & Gemini", match: { id: null, ids: ["neptune", "gemini"], how: "split" } })));
  assert.ok(out.data.parades[0].years[2027]);
  assert.ok(out.data.parades[1].years[2027]);
});

test("a failed source is skipped", () => {
  const out = run(fixture(), { ...SRC.news, region: "ms-coast", state: "failed", why: "HTTP 500" });
  assert.equal(out.changes.length, 0);
  assert.equal(agreeReport(out), "Nothing to change.");
});

// ---------------------------------------------------------------- data-edit

const FILE = `{
  "version": 1,
  "regions": {
    "ms-coast": { "name": "Coast", "bbox": [1, 2, 3, 4] }
  },
  "sources": {
    "a": { "name": "A {brace}", "kind": "news", "url": "https://a.example/" }
  },
  "parades": [
    {
      "id": "neptune",
      "corners": [{ "on": "A", "at": "B" }],
      "years": {}
    }
  ]
}
`;

test("editData rewrites only the years and adds sources, keeping the rest of the layout", () => {
  const next = JSON.parse(FILE);
  next.parades[0].years = { 2027: { date: DAY, time: null } };
  next.sources.b = { name: "B", kind: "city", url: "https://b.example/" };
  const out = editData(FILE, next, { paradeIds: ["neptune"], sourceIds: ["b"] });
  assert.deepEqual(JSON.parse(out), next);
  assert.match(out, /"bbox": \[1, 2, 3, 4\]/);
  assert.match(out, /"corners": \[\{ "on": "A", "at": "B" \}\]/);
  assert.match(out, /\n    "b": \{\n      "name": "B",/);
  assert.match(out, /\n      "years": \{\n        "2027": \{\n          "date"/);
});

test("editData refuses when the result would not match the intended data", () => {
  const next = JSON.parse(FILE);
  next.parades[0].years = { 2027: { date: DAY } };
  assert.throws(() => editData(FILE, next, { paradeIds: [] }), /does not match/);
});
