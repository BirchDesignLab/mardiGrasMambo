import { test } from "node:test";
import assert from "node:assert/strict";
import { ECHO_MIN_ROWS, ECHO_SHARE, echoEnded, echoSources, echoTimes, markEchoes } from "../lib/echo.mjs";
import { agree } from "../lib/agree.mjs";
import { seedParades } from "../lib/seed.mjs";
import { slotDate, writtenRuns } from "../lib/occurrences.mjs";
import { model, region, run as builtRun, series, source } from "./fixtures/build.mjs";

const YEAR = "2027";
const at = (days) => ({ type: "offset", days });
const events = (n) => Array.from({ length: n }, (_, i) => series({ id: `p${i}`, name: `Parade ${i}`, region: "la-nola", slot: at(-i), usualTime: "18:00", seasons: {} }));
const expected = (s) => slotDate(s, YEAR);
const row = (s, over = {}) => ({ name: s.name, date: expected(s), time: null, place: null, note: null, match: { id: s.id }, ...over });
// The first `off` rows are a day late.
const list = (evs, off = 0) => evs.map((s, i) => (i < off ? row(s, { date: slotDate({ ...s, slot: at(s.slot.days - 1) }, YEAR) }) : row(s)));
const res = (id, kind, candidates, over = {}) => ({ id, kind, region: "la-nola", state: "read", projected: false, candidates, ...over });
const proj = res("mardigras-nola", "tourism", [], { projected: true });

test("constants: 95 percent of at least 10 rows", () => {
  assert.equal(ECHO_SHARE, 0.95);
  assert.equal(ECHO_MIN_ROWS, 10);
});

test("echoSources: 46 of 46 on the computed date is an echo, with its counts", () => {
  const evs = events(46);
  const found = echoSources([proj, res("nola-com", "tourism", list(evs))], evs, { year: YEAR });
  assert.deepEqual(found, [{ id: "nola-com", rows: 46, same: 46, share: 1 }]);
});

test("echoSources: 44 of 46 is an echo, 40 of 46 (87 percent) is not", () => {
  const evs = events(46);
  assert.equal(echoSources([proj, res("t", "tourism", list(evs, 2))], evs, { year: YEAR }).length, 1);
  assert.deepEqual(echoSources([proj, res("t", "tourism", list(evs, 6))], evs, { year: YEAR }), []);
});

test("echoSources: fewer than 10 rows is never tested", () => {
  const evs = events(9);
  assert.deepEqual(echoSources([proj, res("t", "tourism", list(evs))], evs, { year: YEAR }), []);
  const ten = events(10);
  assert.equal(echoSources([proj, res("t", "tourism", list(ten))], ten, { year: YEAR }).length, 1);
});

test("echoSources: only tourism lists in a region that has another projected source", () => {
  const evs = events(12);
  const rows = list(evs);
  for (const kind of ["news", "city", "organiser", "transit"]) assert.deepEqual(echoSources([proj, res("x", kind, rows)], evs, { year: YEAR }), [], kind);
  assert.deepEqual(echoSources([res("t", "tourism", rows)], evs, { year: YEAR }), [], "no projected source");
  assert.deepEqual(echoSources([{ ...proj, region: "ms-coast" }, res("t", "tourism", rows)], evs, { year: YEAR }), [], "projected source in another region");
  assert.deepEqual(echoSources([res("t", "tourism", rows, { projected: true })], evs, { year: YEAR }), [], "itself the only projected source");
});

test("echoSources: a result projected only because it is an echo does not count", () => {
  const evs = events(12);
  const marked = res("first", "tourism", list(evs), { projected: true, echo: true });
  assert.deepEqual(echoSources([marked, res("t", "tourism", list(evs))], evs, { year: YEAR }), []);
});

test("echoSources: a source that was not read is not an echo", () => {
  const evs = events(12);
  for (const state of ["failed", "not read"]) assert.deepEqual(echoSources([proj, res("t", "tourism", list(evs), { state })], evs, { year: YEAR }), [], state);
});

test("echoSources: counts only dated rows matched to one series, from this season on", () => {
  const evs = events(12);
  const noise = [
    row(evs[0], { date: null }),
    row(evs[0], { match: { ids: ["p0", "p1"] } }),
    row(evs[0], { match: { ambiguous: ["p0"] } }),
    row(evs[0], { match: undefined }),
    row(evs[0], { match: { id: "gone" } }),
    row(evs[0], { date: "2026-02-10" }),
  ];
  const found = echoSources([proj, res("t", "tourism", [...noise, ...list(evs)])], evs, { year: YEAR });
  assert.deepEqual(found, [{ id: "t", rows: 12, same: 12, share: 1 }]);
});

test("markEchoes: new results marked projected and echo, the input untouched", () => {
  const evs = events(12);
  const input = [proj, res("t", "tourism", list(evs)), res("other", "city", [])];
  const echoes = echoSources(input, evs, { year: YEAR });
  const out = markEchoes(input, echoes);
  assert.equal(out[1].projected, true);
  assert.equal(out[1].echo, true);
  assert.equal(out[0], input[0]);
  assert.equal(out[2], input[2]);
  assert.equal(input[1].projected, false);
  assert.equal(input[1].echo, undefined);
  assert.deepEqual(out[1].candidates, input[1].candidates);
});

// What an echo does to the agreement rules and to seeding.

const SLOT = at(-3);
const DAY = slotDate({ slot: SLOT, calendar: "carnival" }, YEAR);
const TOUR_URL = "https://tour.example/parades";
function coast(runs) {
  return model({
    regions: [region({ id: "ms-coast", slug: "coast" })],
    publishers: { tour: { name: "Tourism Board", url: "https://tour.example" } },
    sources: { "tour-2027": source({ name: "A tourism list", kind: "tourism", url: TOUR_URL, publisher: "tour" }) },
    events: [series({ id: "neptune", name: "Krewe of Neptune", region: "ms-coast", place: "Biloxi", slot: SLOT, usualTime: "18:00", seasons: runs ? { 2027: { runs } } : {} })],
  });
}
const tour = () => ({
  id: "tour",
  name: "Tourism list",
  kind: "tourism",
  url: TOUR_URL,
  publisher: "tour",
  region: "ms-coast",
  state: "read",
  candidates: [{ name: "Krewe of Neptune", region: "ms-coast", date: DAY, time: "18:00", place: null, note: null, match: { id: "neptune", how: "name" } }],
});
const AGREE = { read: "2026-12-20", at: "2026-12-20T12:00:00Z", by: "echo-test" };
const written = (out) => writtenRuns(out.model.regions["ms-coast"].events[0], YEAR);
const cited = () => coast([builtRun({ date: DAY, time: null, evidence: "reported", sources: ["tour-2027"], checked: "2026-12-01" })]);

test("an echo writes no date and moves no checked; the same list unmarked does", () => {
  const plain = agree({ model: cited(), results: [tour()], ...AGREE });
  assert.ok(plain.changes.length > 0, "an unmarked tourism list moves checked");
  const [marked] = markEchoes([tour()], [{ id: "tour" }]);
  const out = agree({ model: cited(), results: [marked], ...AGREE });
  assert.equal(out.changes.length, 0);
  assert.deepEqual(out.lines, {});
  assert.equal(written(out)[0].checked, "2026-12-01");
  const empty = agree({ model: coast(null), results: [marked], ...AGREE });
  assert.equal(empty.changes.length, 0);
  assert.deepEqual(written(empty), []);
});

test("an echo still seeds the names seeding would add", () => {
  const m = model({ regions: [region({ id: "la-nola", slug: "nola", name: "New Orleans", counties: ["Orleans"], places: [] })], events: [] });
  const seed = { towns: { "la-nola": { "Uptown New Orleans": { city: "New Orleans", county: "Orleans" } } }, skip: [], names: {} };
  const candidate = { name: "Krewe of Druids", date: "2027-02-03", time: "17:00", place: "Uptown New Orleans", route: null, follows: null, note: null, region: "la-nola" };
  const [marked] = markEchoes([{ id: "nola-com", name: "nola-com", kind: "tourism", region: "la-nola", url: "https://nola.example/", state: "read", seed: 2, candidates: [candidate] }], [{ id: "nola-com" }]);
  assert.equal(marked.echo, true);
  const out = seedParades({ model: m, results: [marked], seed, read: "2026-12-20" });
  assert.deepEqual(out.added.map((a) => a.id), ["krewe-of-druids"]);
});

// The times an echo keeps as a reading.

test("echoTimes: an echo's dated, singly matched rows whose time differs from the usual time", () => {
  const evs = events(12);
  const rows = list(evs).map((c, i) => {
    if (i === 0) return { ...c, time: "19:30" };
    if (i === 1) return { ...c, time: "18:00" };
    if (i === 3) return { ...c, time: "07:00", note: 'time written as "7:00" with no am or pm' };
    return c;
  });
  const [marked, other] = markEchoes([res("t", "tourism", rows), res("n", "news", [{ ...row(evs[4]), time: "20:00" }])], [{ id: "t" }]);
  assert.deepEqual(echoTimes([marked, other], evs), [{ source: "t", id: "p0", name: "Parade 0", date: expected(evs[0]), time: "19:30", usual: "18:00" }]);
  assert.deepEqual(echoTimes([res("t", "tourism", rows)], evs), [], "no echo marked");
});

// When the list starts to differ.

test("echoEnded: a source that was an echo and now differs, with its counts", () => {
  const evs = events(46);
  const row2 = (id, flags) => ({ id, state: "read", candidates: 46, newestSeason: "2027", flags });
  const previous = { version: 1, at: "2026-12-03", rows: [row2("t", ["echo"]), row2("u", [])] };
  const results = [proj, res("t", "tourism", list(evs, 6)), res("u", "tourism", list(evs))];
  assert.deepEqual(echoEnded(results, evs, { year: YEAR, previous, echoes: [] }), [{ id: "t", same: 40, rows: 46 }]);
  assert.deepEqual(echoEnded(results, evs, { year: YEAR, previous, echoes: [{ id: "t" }] }), []);
  assert.deepEqual(echoEnded(results, evs, { year: YEAR, previous: null, echoes: [] }), []);
  assert.deepEqual(echoEnded([proj, res("t", "tourism", [], { state: "failed" })], evs, { year: YEAR, previous, echoes: [] }), [], "not read: nothing to say");
});

test("echoEnded: an echo that failed in between still announces its end when it reads and differs", () => {
  const previous = { version: 1, at: "2026-12-03", rows: [{ id: "t", state: "failed", candidates: 0, newestSeason: null, flags: ["failed", "echo"] }] };
  const evs = events(46);
  const results = [proj, res("t", "tourism", list(evs, 6))];
  assert.deepEqual(echoEnded(results, evs, { year: YEAR, previous, echoes: [] }).map((x) => x.id), ["t"]);
});
