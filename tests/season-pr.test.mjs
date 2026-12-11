import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSeasonsFrom, dataChanges, checkedOnly, confirmedCount, newParadeCandidates, prBody, shouldOpen, ledgerLines, MARKER } from "../lib/season-pr.mjs";
import { resolveSlot } from "../lib/carnival.mjs";
import { buildIndex } from "../lib/parsers/match.mjs";

const SLOT = { type: "offset", days: -3 };
const DAY = resolveSlot(SLOT, 2027);

function fixture() {
  return {
    version: 1,
    regions: { "ms-coast": { name: "Coast" } },
    sources: { "news-2027": { name: "A news list", kind: "news", url: "https://news.example/list" } },
    parades: [
      { id: "neptune", name: "Krewe of Neptune parade", region: "ms-coast", city: "Biloxi", slot: SLOT, usualTime: "18:00", years: { 2027: { date: DAY, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-01" } } },
      { id: "gemini", name: "Krewe of Gemini parade", region: "ms-coast", city: "Gulfport", slot: SLOT, usualTime: "13:00", years: {} },
    ],
  };
}

test("keepSeasonsFrom drops readings for seasons already over, keeps failed sources as they are", () => {
  const results = [
    { id: "a", state: "read", candidates: [{ name: "x", date: "2026-02-14" }, { name: "y", date: "2026-12-30" }, { name: "z", date: null }] },
    { id: "b", state: "failed", why: "timed out" },
  ];
  const kept = keepSeasonsFrom(results, 2027);
  assert.deepEqual(kept[0].candidates.map((c) => c.name), ["y", "z"]);
  assert.equal(kept[1].state, "failed");
  assert.equal(results[0].candidates.length, 3, "input untouched");
});

test("dataChanges lists each changed field with the sources the entry now cites", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.sources["city-2027"] = { name: "City page", kind: "city", url: "https://city.example/parades" };
  Object.assign(after.parades[0].years[2027], { time: "18:30", status: "confirmed", sources: ["city-2027", "news-2027"], checked: "2026-12-10" });
  after.parades[1].years[2027] = { date: DAY, time: null, status: "confirmed", sources: ["city-2027"], checked: "2026-12-10" };
  const c = dataChanges(before, after);
  assert.equal(c.entries.length, 2);
  const nep = c.entries.find((e) => e.id === "neptune");
  assert.deepEqual(nep.fields.map((f) => f.field), ["time", "status", "sources", "checked"]);
  assert.deepEqual(nep.fields[0], { field: "time", old: "none", new: "18:30", from: null, to: "18:30" });
  assert.equal(nep.sources[0].url, "https://city.example/parades");
  assert.equal(c.entries.find((e) => e.id === "gemini").added, true);
  assert.deepEqual(c.newSources.map((s) => s.id), ["city-2027"]);
  assert.deepEqual(c.newParades, []);
});

test("checkedOnly picks entries where only the checked day moved", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.parades[0].years[2027].checked = "2026-12-10";
  const [e] = dataChanges(before, after).entries;
  assert.equal(checkedOnly(e), true);
});

test("confirmedCount counts the season, slot-only parades as not confirmed", () => {
  const data = fixture();
  assert.deepEqual(confirmedCount(data, 2027).confirmed, 0);
  data.parades[0].years[2027].status = "confirmed";
  data.parades[1].years[2027] = { date: DAY, time: null, status: "confirmed", sources: ["news-2027"], checked: "2026-12-10" };
  const c = confirmedCount(data, 2027);
  assert.equal(c.confirmed, 2);
  assert.match(prBody({ read: "2026-12-10", year: 2027, changes: { entries: [], newParades: [], newSources: [] }, confirmed: c }), /Every parade this season is confirmed\./);
});

test("newParadeCandidates lists each name once and leaves out a projected list's dates", () => {
  const out = newParadeCandidates({
    seeded: { added: [{ id: "krewe-x", name: "Krewe X", source: "s1" }], held: [{ name: "Krewe Y", source: "s1", why: "the place is not in data/seed.json" }] },
    seededData: { parades: [{ id: "krewe-x", city: "Slidell" }] },
    unmatched: [{ name: "Krewe X", source: "s2" }, { name: "Krewe Z", source: "proj", date: "2027-02-01" }],
    projected: ["proj"],
  });
  assert.deepEqual(out.map((c) => c.name), ["Krewe X", "Krewe Y", "Krewe Z"]);
  assert.equal(out[0].city, "Slidell");
  assert.equal(out[2].date, null);
});

test("newParadeCandidates: an unmatched name a small slip from a parade is held with the match named", () => {
  const data = { parades: [{ id: "bogue", name: "Krewe of Bogue Falaya parade", region: "la-nola", city: "Covington" }] };
  const out = newParadeCandidates({
    unmatched: [{ name: "Krewe of Bogue Fayala", source: "list" }, { name: "Krewe of Other Place", source: "list" }],
    index: buildIndex(data, {}),
    regionOf: { list: "la-nola" },
  });
  assert.equal(out[0].why, 'close to bogue ("Krewe of Bogue Falaya parade"): add an alias in data/aliases.json if it is the same parade, or put the name in skip in data/seed.json if it is not');
  assert.equal(out[0].seedable, false);
  assert.equal(out[1].why, "its list is not one that seeds parades");
});

test("prBody: marker, changes with sources, held, candidates, unread, the CI note; no em dash", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.parades[0].years[2027].time = "18:30";
  const body = prBody({
    read: "2026-12-10",
    year: 2027,
    changes: dataChanges(before, after),
    confirmed: confirmedCount(after, 2027),
    held: [{ id: "gemini", season: 2027, why: "sources of the same weight disagree" }],
    candidates: [{ name: "Krewe X", source: "s1", seedable: true, id: "krewe-x", city: "Slidell" }],
    unread: [{ id: "jp", state: "failed", why: "timed out" }],
  });
  assert.ok(body.startsWith(MARKER));
  assert.match(body, /0 of 2 parades confirmed/);
  assert.match(body, /\*\*Krewe of Neptune parade\*\* \(`neptune`\) 2027/);
  assert.match(body, /time: none → 18:30/);
  assert.match(body, /\[A news list\]\(https:\/\/news\.example\/list\)/);
  assert.match(body, /`gemini` 2027: sources of the same weight disagree/);
  assert.match(body, /- \[ \] Krewe X \(s1\): addable as `krewe-x` in Slidell/);
  assert.match(body, /jp: failed: timed out/);
  assert.match(body, /CI does not start on it by itself/);
  assert.match(body, /Allow GitHub Actions to create and approve pull requests/);
  assert.ok(!body.includes(String.fromCharCode(0x2014)));
});

test("prBody cuts long lists", () => {
  const held = Array.from({ length: 400 }, (_, i) => ({ id: `p${i}`, season: 2027, why: "x" }));
  const body = prBody({ read: "2026-12-10", year: 2027, changes: { entries: [], newParades: [], newSources: [] }, confirmed: { total: 1, confirmed: 0, open: [{}] }, held });
  assert.match(body, /and 250 more held/);
  assert.ok(body.length < 65536);
});

const entry = (fields, extra = {}) => ({ id: "neptune", name: "Krewe of Neptune parade", season: 2027, added: false, fields, sources: [{ id: "news-2027", name: "A news list", url: null }], ...extra });
const moved = entry([{ field: "checked", old: "2026-12-01", new: "2026-12-08", from: "2026-12-01", to: "2026-12-08" }]);
const none = { entries: [], newParades: [], newSources: [] };
const change = (field, from, to) => entry([{ field, old: String(from ?? "none"), new: String(to ?? "none"), from, to }]);

test("shouldOpen: a run where only checked moved opens nothing", () => {
  assert.deepEqual(shouldOpen({ changes: { ...none, entries: [moved] }, today: "2026-12-15", refresh: true }), { open: false });
  assert.deepEqual(shouldOpen({ changes: { ...none, entries: [moved] }, today: "2026-12-15", refresh: false }), { open: false });
});

test("shouldOpen: a date, time, status, sources or note change opens", () => {
  for (const f of ["date", "time", "status", "sources", "note"]) {
    const changes = { ...none, entries: [moved, change(f, null, "x")] };
    assert.deepEqual(shouldOpen({ changes, today: "2026-12-15", refresh: false }), { open: true, why: "changes" }, f);
  }
});

test("shouldOpen: a new source or a new parade alone opens", () => {
  assert.deepEqual(shouldOpen({ changes: { ...none, newSources: [{ id: "s", name: "S", url: null }] }, today: "2026-12-15", refresh: false }), { open: true, why: "changes" });
  assert.deepEqual(shouldOpen({ changes: { ...none, newParades: [{ id: "p", name: "P", seasons: [] }] }, today: "2026-12-15", refresh: false }), { open: true, why: "changes" });
});

test("shouldOpen: with the refresh on, checked-only entries open on days 1 to 7 of December, January and February", () => {
  const changes = { ...none, entries: [moved] };
  for (const today of ["2026-12-01", "2026-12-07", "2027-01-01", "2027-01-07", "2027-02-04"]) {
    assert.deepEqual(shouldOpen({ changes, today, refresh: true }), { open: true, why: "refresh" }, today);
  }
  for (const today of ["2026-12-08", "2027-01-31", "2027-02-08", "2027-03-01", "2027-03-05", "2026-11-03", "2026-06-02"]) {
    assert.deepEqual(shouldOpen({ changes, today, refresh: true }), { open: false }, today);
  }
});

test("shouldOpen: with the refresh off, checked-only entries never open", () => {
  for (const today of ["2026-12-01", "2027-01-03", "2027-02-04"]) assert.deepEqual(shouldOpen({ changes: { ...none, entries: [moved] }, today, refresh: false }), { open: false }, today);
});

test("shouldOpen: no entries at all opens nothing, whatever the day", () => {
  for (const today of ["2026-12-01", "2027-01-03", "2027-03-01", "2027-07-20"]) assert.deepEqual(shouldOpen({ changes: none, today, refresh: true }), { open: false }, today);
});

test("shouldOpen: a real change wins over the refresh", () => {
  const changes = { ...none, entries: [moved, change("date", "2027-02-01", "2027-02-02")] };
  assert.deepEqual(shouldOpen({ changes, today: "2026-12-03", refresh: true }), { open: true, why: "changes" });
});

test("prBody with why refresh opens with one line and lists the entries under Checked again", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.parades[0].years[2027].checked = "2026-12-08";
  const body = prBody({ read: "2026-12-08", year: 2027, changes: dataChanges(before, after), confirmed: confirmedCount(after, 2027), why: "refresh" });
  const lines = body.split("\n");
  assert.equal(lines[0], MARKER);
  assert.equal(lines[1], "No dates changed. This pull request moves the checked date on 1 entries whose sources were read again with the same date.");
  assert.match(body, /## Checked again \(1\)\n\n- \*\*Krewe of Neptune parade\*\* \(`neptune`\) 2027/);
  assert.ok(!body.includes("## Changes"));
  assert.ok(!body.includes(String.fromCharCode(0x2014)));
});

test("ledgerLines: one line per real change, keys in order, grouped by season, none for checked", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.sources["city-2027"] = { name: "City page", kind: "city", url: "https://city.example/parades" };
  Object.assign(after.parades[0].years[2027], { time: "18:30", sources: ["city-2027", "news-2027"], checked: "2026-12-10" });
  after.parades[1].years[2027] = { date: DAY, time: null, status: "confirmed", sources: ["city-2027"], checked: "2026-12-10" };
  const out = ledgerLines(dataChanges(before, after), { at: "2026-12-10T13:41:00.000Z", by: "season-data-pr" });
  assert.deepEqual(Object.keys(out), ["2027"]);
  const lines = out[2027];
  const keys = ["at", "kind", "id", "field", "from", "to", "sources", "by"];
  for (const l of lines) assert.deepEqual(Object.keys(l), keys);
  assert.ok(!lines.some((l) => l.field === "checked"));
  const nep = lines.filter((l) => l.id === "neptune");
  assert.deepEqual(nep.map((l) => l.field), ["time", "sources"]);
  assert.deepEqual(nep[0], { at: "2026-12-10T13:41:00.000Z", kind: "series", id: "neptune", field: "time", from: null, to: "18:30", sources: ["city-2027", "news-2027"], by: "season-data-pr" });
  assert.deepEqual(nep[1].from, ["news-2027"]);
  assert.deepEqual(nep[1].to, ["city-2027", "news-2027"]);
  const gem = lines.filter((l) => l.id === "gemini");
  assert.deepEqual(gem.map((l) => l.field), ["date", "status", "sources"]);
  assert.equal(gem[0].from, null);
  assert.equal(gem[0].to, DAY);
});

test("ledgerLines: checked-only changes give nothing", () => {
  assert.deepEqual(ledgerLines({ ...none, entries: [moved] }, { at: "t", by: "b" }), {});
});

test("ledgerLines: a new parade leaves a line in each season it has an entry for", () => {
  const before = fixture();
  const after = structuredClone(before);
  after.parades.push({ id: "krewe-x", name: "Krewe X", region: "ms-coast", city: "Slidell", slot: SLOT, usualTime: null, years: { 2027: { date: DAY, time: null, status: "reported", sources: ["news-2027"], checked: "2026-12-10" } } });
  const out = ledgerLines(dataChanges(before, after), { at: "t", by: "season-data-pr" });
  assert.deepEqual(out[2027], [{ at: "t", kind: "series", id: "krewe-x", field: "parade", from: null, to: "Krewe X", sources: ["news-2027"], by: "season-data-pr" }]);
});
