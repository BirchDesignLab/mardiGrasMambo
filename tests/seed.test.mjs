import { test } from "node:test";
import assert from "node:assert/strict";
import { seedParades, slotFor, slugOf, displayName } from "../lib/seed.mjs";
import { resolveSlot } from "../lib/carnival.mjs";
import { editData } from "../lib/data-edit.mjs";

const SEED = {
  towns: { "al-mobile": { Mobile: { city: "Mobile", county: "Mobile" } }, "la-nola": { "Uptown New Orleans": { city: "New Orleans", county: "Orleans" } } },
  skip: ["Mardi Gras Indians"],
  names: { "Joe CainSociety": "Joe Cain Society" },
};

function fixture() {
  return {
    version: 1,
    regions: {
      "al-mobile": { name: "Mobile", slug: "mobile", counties: ["Mobile", "Baldwin"] },
      "la-nola": { name: "New Orleans", slug: "nola", counties: ["Orleans", "Jefferson"] },
    },
    sources: {},
    parades: [{ id: "order-of-inca", name: "Order of Inca parade", region: "ms-coast", city: "Biloxi", counties: ["Harrison"], slot: { type: "offset", days: -11 }, years: {} }],
  };
}

const c = (name, date, fields = {}) => ({ name, date, time: null, place: "Mobile", route: null, follows: null, note: null, region: "al-mobile", ...fields });
const src = (id, candidates, fields = {}) => ({ id, name: id, kind: "tourism", region: "al-mobile", url: `https://${id}.example/`, state: "read", seed: 2, candidates, ...fields });

test("slotFor: Twelfth Night keeps January 6; other dates count from Fat Tuesday", () => {
  assert.deepEqual(slotFor("2027-01-06"), { type: "date", month: 1, day: 6 });
  assert.deepEqual(slotFor("2027-02-09"), { type: "offset", days: 0 });
  assert.deepEqual(slotFor("2027-01-22"), { type: "offset", days: -18 });
  assert.equal(resolveSlot(slotFor("2027-01-22"), 2027), "2027-01-22");
});

test("a date slot resolves to that day each season; December belongs to the season after", () => {
  assert.equal(resolveSlot({ type: "date", month: 1, day: 6 }, 2028), "2028-01-06");
  assert.equal(resolveSlot({ type: "date", month: 12, day: 31 }, 2028), "2027-12-31");
  assert.throws(() => resolveSlot({ type: "date", month: 2, day: 30 }, 2027));
});

test("ids and titles", () => {
  assert.equal(slugOf("Krewe of Saint Jüdë Parade"), "krewe-of-saint-jude");
  assert.equal(slugOf("'tit Rəx"), "tit-rex");
  assert.equal(slugOf("The Sparta Society"), "sparta-society");
  assert.equal(slugOf("King Felix III & Floral Parade"), "king-felix-iii-and-floral");
  assert.equal(displayName("Conde Cavaliers Parade"), "Conde Cavaliers parade");
  assert.equal(displayName("Order of Isis"), "Order of Isis parade");
  assert.equal(displayName("King Elexis I Motorcade"), "King Elexis I Motorcade");
});

test("a schedule seeds one parade per name, with town, county, slot, time and day or night", () => {
  const out = seedParades({
    data: fixture(),
    results: [src("vm", [c("Conde Cavaliers Parade", "2027-01-22", { time: "18:30", route: "A" }), c("Conde Explorers Parade", "2027-01-23", { time: "19:00" }), c("Floral Parade", "2027-02-06", { time: "12:00" })])],
    seed: SEED,
  });
  assert.deepEqual(out.added.map((a) => a.id), ["conde-cavaliers", "conde-explorers", "floral"]);
  const p = out.data.parades.find((x) => x.id === "conde-cavaliers");
  assert.deepEqual(
    { name: p.name, region: p.region, city: p.city, counties: p.counties, tags: p.tags, slot: p.slot, usualTime: p.usualTime, years: p.years },
    { name: "Conde Cavaliers parade", region: "al-mobile", city: "Mobile", counties: ["Mobile"], tags: ["night"], slot: { type: "offset", days: -18 }, usualTime: "18:30", years: {} },
  );
  assert.deepEqual(p.route, { status: "none", group: null, note: "Route A on the published schedule. Not drawn here yet." });
  assert.deepEqual(out.data.parades.find((x) => x.id === "floral").tags, ["day"]);
});

test("names sharing a word are not taken for each other inside one schedule", () => {
  const out = seedParades({ data: fixture(), results: [src("vm", [c("Mobile Mystics Parade", "2027-01-30"), c("Mobile Mystical Revelers Parade", "2027-01-30"), c("Mobile Mystical Friends Parade", "2027-01-30"), c("Infant Mystics Parade", "2027-02-08")])], seed: SEED });
  assert.equal(out.added.length, 4);
});

test("a later source matches into what an earlier one seeded; the stronger source's time and route win", () => {
  const proj = src("proj", [c("Krewe of Druids", "2027-02-03", { time: "17:00", place: "Uptown New Orleans", region: "la-nola" })], { region: "la-nola", seed: 1, projected: true });
  const city = src("city", [c("Druids", "2026-02-11", { time: "18:15", place: "New Orleans", route: "Uptown C", region: "la-nola" })], { region: "la-nola", kind: "city", seed: 2 });
  const out = seedParades({ data: fixture(), results: [city, proj], seed: SEED });
  assert.deepEqual(out.added.map((a) => a.id), ["krewe-of-druids"]);
  const p = out.data.parades.find((x) => x.id === "krewe-of-druids");
  assert.equal(p.usualTime, "18:15");
  assert.match(p.route.note, /^The Uptown C route/);
  assert.deepEqual(p.slot, { type: "offset", days: -6 });
});

test("follows and day or night from the parade followed", () => {
  const out = seedParades({ data: fixture(), results: [src("vm", [c("Krewe of Hermes", "2027-02-05", { time: "17:30" }), c("Krewe of Morpheus", "2027-02-05", { follows: "Hermes" })])], seed: SEED });
  const m = out.data.parades.find((x) => x.id === "krewe-of-morpheus");
  assert.equal(m.follows, "krewe-of-hermes");
  assert.deepEqual(m.tags, ["night"]);
});

test("held, not guessed: an unknown place, a county outside the region, an ambiguous name; skipped names and fixed spellings", () => {
  const seed = { ...SEED, towns: { "al-mobile": { Mobile: { city: "Mobile", county: "Mobile" }, Pensacola: { city: "Pensacola", county: "Escambia" } } } };
  const out = seedParades({
    data: fixture(),
    results: [src("vm", [c("Krewe of Westbank", "2027-02-01", { place: "Westbank" }), c("Krewe of Florida", "2027-02-01", { place: "Pensacola" }), c("Mardi Gras Indians", "2027-02-09"), c("Joe CainSociety", "2027-02-07")])],
    seed,
  });
  assert.deepEqual(out.added.map((a) => a.id), ["joe-cain-society"]);
  assert.match(out.held[0].why, /"Westbank" is not in data\/seed\.json/);
  assert.match(out.held[1].why, /Escambia is not in the region's counties/);
});

test("an id already taken in another region gets the region's slug", () => {
  const out = seedParades({ data: fixture(), results: [src("vm", [c("Order of Inca Parade", "2027-01-29")])], seed: SEED });
  assert.deepEqual(out.added.map((a) => a.id), ["order-of-inca-mobile"]);
});

test("the data passed in is not changed; sources without `seed` or with no date add nothing", () => {
  const data = fixture();
  const before = JSON.stringify(data);
  const out = seedParades({ data, results: [src("vm", [c("Pharaohs Parade", "2027-01-23")], { seed: null }), src("vm2", [c("Krewe of Nobody", null)])], seed: SEED });
  assert.equal(JSON.stringify(data), before);
  assert.equal(out.added.length, 0);
});

test("editData appends new parades whole, keeping the rest of the file", () => {
  const file = `{\n  "version": 1,\n  "sources": {\n    "a": { "name": "A", "kind": "news", "url": "https://a.example/" }\n  },\n  "parades": [\n    {\n      "id": "x",\n      "years": {}\n    }\n  ]\n}\n`;
  const next = JSON.parse(file);
  next.parades.push({ id: "y", years: { 2027: { date: "2027-02-09" } } });
  const out = editData(file, next, { newParadeIds: ["y"], paradeIds: ["y"] });
  assert.deepEqual(JSON.parse(out), next);
  assert.match(out, /"a": \{ "name": "A", "kind": "news", "url": "https:\/\/a\.example\/" \}/);
  assert.match(out, /\n    \},\n    \{\n      "id": "y",/);
});

test("editData appends new notices whole", () => {
  const file = `{\n  "version": 1,\n  "notices": [\n    { "id": "a", "kind": "rule" }\n  ]\n}\n`;
  const next = JSON.parse(file);
  next.notices.push({ id: "b", kind: "tow", cities: ["Mobile"] });
  const out = editData(file, next, { newNoticeIds: ["b"] });
  assert.deepEqual(JSON.parse(out), next);
  assert.match(out, /\{ "id": "a", "kind": "rule" \},\n    \{\n      "id": "b",/);
});

test("a name a small slip from an existing parade is held with the match named, not added", () => {
  const data = fixture();
  // "Bogue" is in two names, so it alone picks no parade and only the slip is left to catch.
  data.parades.push(
    { id: "krewe-of-bogue-falaya", name: "Krewe of Bogue Falaya parade", region: "al-mobile", city: "Mobile", counties: ["Mobile"], slot: { type: "offset", days: -10 }, years: {} },
    { id: "bogue-riders", name: "Bogue Riders parade", region: "al-mobile", city: "Mobile", counties: ["Mobile"], slot: { type: "offset", days: -9 }, years: {} },
  );
  const out = seedParades({ data, results: [src("vm", [c("Krewe of Bogue Fayala", "2027-01-30"), c("Floral Parade", "2027-02-06")])], seed: SEED });
  assert.deepEqual(out.added.map((a) => a.id), ["floral"]);
  assert.deepEqual(out.held, [
    {
      source: "vm",
      name: "Krewe of Bogue Fayala",
      why: 'close to krewe-of-bogue-falaya ("Krewe of Bogue Falaya parade"): add an alias in data/aliases.json if it is the same parade, or put the name in skip in data/seed.json if it is not',
    },
  ]);
});

test("an alias for the slipped spelling makes it the same parade, and a skip clears it", () => {
  const data = fixture();
  // "Bogue" is in two names, so it alone picks no parade and only the slip is left to catch.
  data.parades.push(
    { id: "krewe-of-bogue-falaya", name: "Krewe of Bogue Falaya parade", region: "al-mobile", city: "Mobile", counties: ["Mobile"], slot: { type: "offset", days: -10 }, years: {} },
    { id: "bogue-riders", name: "Bogue Riders parade", region: "al-mobile", city: "Mobile", counties: ["Mobile"], slot: { type: "offset", days: -9 }, years: {} },
  );
  const results = [src("vm", [c("Krewe of Bogue Fayala", "2027-01-30")])];
  const aliased = seedParades({ data, results, seed: SEED, aliases: { "krewe-of-bogue-falaya": ["Krewe of Bogue Fayala"] } });
  assert.deepEqual([aliased.added, aliased.held], [[], []]);
  const skipped = seedParades({ data, results, seed: { ...SEED, skip: ["Krewe of Bogue Fayala"] } });
  assert.deepEqual([skipped.added, skipped.held], [[], []]);
});
