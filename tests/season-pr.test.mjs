import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSeasonsFrom, dataChanges, checkedOnly, confirmedCount, newParadeCandidates, prBody, MARKER } from "../lib/season-pr.mjs";
import { resolveSlot } from "../lib/carnival.mjs";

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
  assert.deepEqual(nep.fields[0], { field: "time", old: "none", new: "18:30" });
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
