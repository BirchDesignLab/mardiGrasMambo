import { test } from "node:test";
import assert from "node:assert/strict";
import { seedParades, slotFor, slugOf, displayName } from "../lib/seed.mjs";
import { resolveSlot } from "../lib/calendars/slots.mjs";
import { model, region, series } from "./fixtures/build.mjs";

const READ = "2026-12-20";
const SEED = {
  towns: { "al-mobile": { Mobile: { city: "Mobile", county: "Mobile" } }, "la-nola": { "Uptown New Orleans": { city: "New Orleans", county: "Orleans" } } },
  skip: ["Mardi Gras Indians"],
  names: { "Joe CainSociety": "Joe Cain Society" },
};

function fixture() {
  return model({
    regions: [
      region({ id: "al-mobile", slug: "mobile", name: "Mobile", counties: ["Mobile", "Baldwin"], places: ["Daphne"] }),
      region({ id: "la-nola", slug: "nola", name: "New Orleans", counties: ["Orleans", "Jefferson"], places: [] }),
      region({ id: "ms-coast", slug: "coast", name: "Coast", counties: ["Harrison"] }),
    ],
    events: [series({ id: "order-of-inca", name: "Order of Inca parade", region: "ms-coast", place: "Biloxi", counties: ["Harrison"], slot: { type: "offset", days: -11 }, seasons: {} })],
  });
}

const c = (name, date, fields = {}) => ({ name, date, time: null, place: "Mobile", route: null, follows: null, note: null, region: "al-mobile", ...fields });
const src = (id, candidates, fields = {}) => ({ id, name: id, kind: "tourism", region: "al-mobile", url: `https://${id}.example/`, state: "read", seed: 2, candidates, ...fields });
const seedOn = (m, results, seed = SEED) => seedParades({ model: m, results, seed, read: READ });
const eventsOf = (m) => Object.values(m.regions).flatMap((r) => r.events);
const find = (m, id) => eventsOf(m).find((s) => s.id === id);

test("slotFor: Twelfth Night keeps January 6; other dates count from Fat Tuesday", () => {
  assert.deepEqual(slotFor("2027-01-06"), { type: "date", month: 1, day: 6 });
  assert.deepEqual(slotFor("2027-02-09"), { type: "offset", days: 0 });
  assert.deepEqual(slotFor("2027-01-22"), { type: "offset", days: -18 });
  assert.deepEqual(slotFor("2026-12-31"), { type: "offset", days: -40 });
  assert.equal(resolveSlot(slotFor("2027-01-22"), "2027", "carnival"), "2027-01-22");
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

test("a schedule seeds one series per name, in the S3 template with no seasons", () => {
  const out = seedOn(fixture(), [src("vm", [c("Conde Cavaliers Parade", "2027-01-22", { time: "18:30", route: "A" }), c("Conde Explorers Parade", "2027-01-23", { time: "19:00" }), c("Floral Parade", "2027-02-06", { time: "12:00" })])]);
  assert.deepEqual(out.added.map((a) => a.id), ["conde-cavaliers", "conde-explorers", "floral"]);
  const s = find(out.model, "conde-cavaliers");
  assert.deepEqual(s, {
    id: "conde-cavaliers", was: [], kind: "parade", shape: "route", calendar: "carnival", name: "Conde Cavaliers parade",
    region: "al-mobile", place: "Mobile", counties: ["Mobile"], organiser: null, tags: ["night"], slot: { type: "offset", days: -18 },
    usualTime: "18:30", route: { status: "none", group: null, note: "Route A on the published schedule. Not drawn here yet." },
    follows: null, retired: null, seasons: {},
  });
  assert.deepEqual(find(out.model, "floral").tags, ["day"]);
  assert.deepEqual(out.model.regions["al-mobile"].events.map((e) => e.id), ["conde-cavaliers", "conde-explorers", "floral"]);
});

test("seeding a new town adds it to its region's places, sorted, and each new id to the ledger", () => {
  const m = fixture();
  const out = seedOn(m, [src("vm", [c("Conde Cavaliers Parade", "2027-01-22")])]);
  assert.deepEqual(out.model.regions["al-mobile"].region.places, ["Daphne", "Mobile"]);
  assert.deepEqual(out.model.ids.filter((e) => e.kind === "series").map((e) => e.id), ["conde-cavaliers", "order-of-inca"]);
  assert.deepEqual(out.model.ids.find((e) => e.id === "conde-cavaliers"), { kind: "series", id: "conde-cavaliers", appeared: READ });
  const again = seedOn(out.model, [src("vm", [c("Conde Explorers Parade", "2027-01-23")])]);
  assert.deepEqual(again.model.regions["al-mobile"].region.places, ["Daphne", "Mobile"], "a known town is not added twice");
});

test("names sharing a word are not taken for each other inside one schedule", () => {
  const out = seedOn(fixture(), [src("vm", [c("Mobile Mystics Parade", "2027-01-30"), c("Mobile Mystical Revelers Parade", "2027-01-30"), c("Mobile Mystical Friends Parade", "2027-01-30"), c("Infant Mystics Parade", "2027-02-08")])]);
  assert.equal(out.added.length, 4);
});

test("a later source matches into what an earlier one seeded; the stronger source's time and route win", () => {
  const proj = src("proj", [c("Krewe of Druids", "2027-02-03", { time: "17:00", place: "Uptown New Orleans", region: "la-nola" })], { region: "la-nola", seed: 1, projected: true });
  const city = src("city", [c("Druids", "2026-02-11", { time: "18:15", place: "New Orleans", route: "Uptown C", region: "la-nola" })], { region: "la-nola", kind: "city", seed: 2 });
  const out = seedOn(fixture(), [city, proj]);
  assert.deepEqual(out.added.map((a) => a.id), ["krewe-of-druids"]);
  const s = find(out.model, "krewe-of-druids");
  assert.equal(s.usualTime, "18:15");
  assert.match(s.route.note, /^The Uptown C route/);
  assert.deepEqual(s.slot, { type: "offset", days: -6 });
  assert.deepEqual(out.model.regions["la-nola"].region.places, ["New Orleans"]);
});

test("follows and day or night from the parade followed", () => {
  const out = seedOn(fixture(), [src("vm", [c("Krewe of Hermes", "2027-02-05", { time: "17:30" }), c("Krewe of Morpheus", "2027-02-05", { follows: "Hermes" })])]);
  const s = find(out.model, "krewe-of-morpheus");
  assert.equal(s.follows, "krewe-of-hermes");
  assert.deepEqual(s.tags, ["night"]);
});

test("held, not guessed: an unknown place, a county outside the region, an ambiguous name; skipped names and fixed spellings", () => {
  const seed = { ...SEED, towns: { "al-mobile": { Mobile: { city: "Mobile", county: "Mobile" }, Pensacola: { city: "Pensacola", county: "Escambia" } } } };
  const out = seedOn(fixture(), [src("vm", [c("Krewe of Westbank", "2027-02-01", { place: "Westbank" }), c("Krewe of Florida", "2027-02-01", { place: "Pensacola" }), c("Mardi Gras Indians", "2027-02-09"), c("Joe CainSociety", "2027-02-07")])], seed);
  assert.deepEqual(out.added.map((a) => a.id), ["joe-cain-society"]);
  assert.match(out.held[0].why, /"Westbank" is not in data\/seed\.json/);
  assert.match(out.held[1].why, /Escambia is not in the region's counties/);
});

test("an id already taken in another region, or once in the ledger, gets the region's slug", () => {
  let out = seedOn(fixture(), [src("vm", [c("Order of Inca Parade", "2027-01-29")])]);
  assert.deepEqual(out.added.map((a) => a.id), ["order-of-inca-mobile"]);
  const m = fixture();
  m.ids.push({ kind: "series", id: "pharaohs", appeared: "2025-01-01" });
  out = seedOn(m, [src("vm", [c("Pharaohs Parade", "2027-01-23")])]);
  assert.deepEqual(out.added.map((a) => a.id), ["pharaohs-mobile"]);
});

test("the model passed in is not changed; sources without `seed` or with no date add nothing", () => {
  const m = fixture();
  const before = JSON.stringify(m);
  const out = seedOn(m, [src("vm", [c("Pharaohs Parade", "2027-01-23")], { seed: null }), src("vm2", [c("Krewe of Nobody", null)])]);
  assert.equal(JSON.stringify(m), before);
  assert.equal(out.added.length, 0);
  assert.deepEqual(out.model, m);
});

// Two Mobile series share "Bogue", so that word alone picks no parade and only the slip is left to catch.
function withBogue() {
  const m = fixture();
  const mobile = (id, name, days) => series({ id, name, region: "al-mobile", place: "Mobile", counties: ["Mobile"], slot: { type: "offset", days }, seasons: {} });
  m.regions["al-mobile"].events.push(mobile("krewe-of-bogue-falaya", "Krewe of Bogue Falaya parade", -10), mobile("bogue-riders", "Bogue Riders parade", -9));
  return m;
}

test("a name a small slip from an existing parade is held with the match named, not added", () => {
  const m = withBogue();
  const out = seedOn(m, [src("vm", [c("Krewe of Bogue Fayala", "2027-01-30"), c("Floral Parade", "2027-02-06")])]);
  assert.deepEqual(out.added.map((a) => a.id), ["floral"]);
  assert.deepEqual(out.held, [
    {
      source: "vm",
      name: "Krewe of Bogue Fayala",
      why: 'close to krewe-of-bogue-falaya ("Krewe of Bogue Falaya parade"): add an alias in data/aliases.json if it is the same parade, or put the name in skip in data/seed.json if it is not. If it is a real, separate parade, put its normalized name in distinct in data/seed.json.',
    },
  ]);
});

test("seeding holds Morpheus near Orpheus unless Morpheus is listed as distinct", () => {
  const m = fixture();
  m.regions["la-nola"].events.push(series({ id: "krewe-of-orpheus", name: "Krewe of Orpheus parade", region: "la-nola", place: "New Orleans", counties: ["Orleans"] }));
  const results = [src("list", [c("Krewe of Morpheus", "2027-02-05", { place: "Uptown New Orleans", region: "la-nola" })], { region: "la-nola" })];

  const held = seedOn(m, results);
  assert.deepEqual(held.added, []);
  assert.match(held.held[0].why, /^close to krewe-of-orpheus /);

  const accepted = seedOn(m, results, { ...SEED, distinct: ["morpheus"] });
  assert.deepEqual(accepted.held, []);
  assert.deepEqual(accepted.added.map((a) => a.id), ["krewe-of-morpheus"]);
});

test("an alias for the slipped spelling makes it the same parade, and a skip clears it", () => {
  const m = withBogue();
  const results = [src("vm", [c("Krewe of Bogue Fayala", "2027-01-30")])];
  const aliased = seedParades({ model: m, results, seed: SEED, aliases: { "krewe-of-bogue-falaya": ["Krewe of Bogue Fayala"] }, read: READ });
  assert.deepEqual([aliased.added, aliased.held], [[], []]);
  const skipped = seedOn(m, results, { ...SEED, skip: ["Krewe of Bogue Fayala"] });
  assert.deepEqual([skipped.added, skipped.held], [[], []]);
});
