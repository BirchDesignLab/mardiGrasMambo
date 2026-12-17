// Name matching (lib/parsers/match.mjs) against the real parades and alias table, plus a tiny
// made-up data set for the edge cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../lib/data-files.mjs";
import { normaliseName, buildIndex, matchName, matchCandidates, checkAliases, nearNames, nearWhy } from "../lib/parsers/match.mjs";

const data = flat(readModel(fileURLToPath(new URL("..", import.meta.url))));
const aliasFile = JSON.parse(readFileSync(new URL("../data/aliases.json", import.meta.url), "utf8"));
const aliases = aliasFile.aliases;

test("the alias table is version 1 and every key is a parade id", () => {
  assert.equal(aliasFile.version, 1);
  assert.deepEqual(checkAliases(aliases, data), []);
  assert.deepEqual(checkAliases({ "no-such-parade": ["X"], gcca: [] }, data), ['aliases: "no-such-parade" is not a series id', 'aliases: "gcca" needs a non-empty list of names']);
});

test("normaliseName drops filler words, accents, apostrophes, ordinals and brackets", () => {
  assert.equal(normaliseName("58th annual Krewe of Nereids Parade"), "nereids");
  assert.equal(normaliseName("Krewe Unique\u2019s Mardi Gras Parade (follow same route)"), "unique");
  assert.equal(normaliseName("Soci\u00e9t\u00e9 Des Champs"), "societe champs");
  assert.equal(normaliseName("St. Paul's Carnival Association"), "st paul carnival association");
});

test("names from the Coast lists match the right parades", () => {
  const index = buildIndex(data, aliases);
  const cases = {
    "Krewe of Neptune": ["neptune", "name"],
    "The Kings Parade": ["moss-point-kings", "alias"],
    "MKOPI Annual Mardi Gras Parade": ["pine-island", "alias"],
    "22nd Annual Lizana Parade": ["lizana", "words"],
    "North Bay Mardi Gras Association Parade": ["north-bay", "words"],
    "Paul's Carnival Association Parade": ["st-pauls", "words"],
    "Mystic Krewe of the Seahorse Lundi Gras Parade": ["seahorse", "word"],
    "Second Liners Mardi Gras Club Parade": ["second-liners", "name"],
  };
  for (const [name, [id, how]] of Object.entries(cases)) assert.deepEqual(matchName(name, "ms-coast", index), { id, how }, name);
  assert.deepEqual(matchName("OS Elks & Krewe Unique Day Mardi Gras Parade", "ms-coast", index), { id: null, ids: ["os-elks", "krewe-unique"], how: "split" });
});

test("a name is only matched inside its own region, and a town's name alone matches nothing", () => {
  const index = buildIndex(data, aliases);
  assert.deepEqual(matchName("Krewe of Neptune", "la-nola", index), { id: null });
  assert.deepEqual(matchName("Krewe of Gemini", "la-nola", index), { id: null });
  assert.deepEqual(matchName("Biloxi Lighted Boat Parade", "ms-coast", index), { id: null });
  assert.deepEqual(matchName("Gulfport", "ms-coast", index), { id: null });
  assert.deepEqual(matchName("Krewe of Pearl", "ms-coast", index), { id: "krewe-of-pearl", how: "name" });
});

test("two parades that fit equally well are reported, not picked", () => {
  const tiny = {
    events: [
      { id: "a", name: "Krewe of Example North parade", region: "x", place: "Town", organiser: null },
      { id: "b", name: "Krewe of Example South parade", region: "x", place: "Town", organiser: null },
    ],
    organisers: {},
  };
  const r = matchCandidates([{ name: "Krewe of Example", region: "x" }, { name: "Example South", region: "x" }, { name: "Krewe of Nobody", region: "x" }], tiny, {});
  assert.deepEqual(r.candidates[0].match, { id: null, how: "words", ambiguous: ["a", "b"] });
  assert.deepEqual(r.candidates[1].match, { id: "b", how: "name" });
  assert.equal(r.matched, 1);
  assert.deepEqual(r.unmatched, ["Krewe of Nobody"]);
  assert.deepEqual(r.ambiguous, [{ name: "Krewe of Example", parades: ["a", "b"] }]);
});

test("an organiser's name comes from the organisers file; a town's name from the series' place", () => {
  const tiny = {
    events: [
      { id: "a", name: "Night parade", region: "x", place: "Seahaven", organiser: "zephyr-club" },
      { id: "b", name: "Seahaven Lights parade", region: "x", place: "Seahaven", organiser: null },
    ],
    organisers: { "zephyr-club": { name: "Zephyr Carnival Club" } },
  };
  const index = buildIndex(tiny, {});
  assert.deepEqual(matchName("Zephyr Carnival Club", "x", index), { id: "a", how: "name" });
  assert.deepEqual(matchName("Seahaven Dancers", "x", index), { id: null });
});

test("nearNames: one long word a small slip away from a parade in the same region", () => {
  const tiny = {
    events: [
      { id: "bogue", name: "Krewe of Bogue Falaya parade", region: "x", place: "Town", organiser: null },
      { id: "cavaliers", name: "Conde Cavaliers parade", region: "x", place: "Town", organiser: null },
      { id: "iris", name: "Krewe of Iris parade", region: "x", place: "Town", organiser: null },
      { id: "isis", name: "Krewe of Isis parade", region: "x", place: "Town", organiser: null },
      { id: "elsewhere", name: "Krewe of Mystic Harbor parade", region: "y", place: "Town", organiser: null },
    ],
    organisers: {},
  };
  const index = buildIndex(tiny, {});
  assert.deepEqual(nearNames("Krewe of Bogue Fayala", "x", index), [{ id: "bogue", word: "fayala", near: "falaya" }]);
  assert.deepEqual(nearNames("Conde Explorers", "x", index), []);
  assert.deepEqual(nearNames("Krewe of Ises", "x", index), []);
  assert.deepEqual(nearNames("Krewe of Mystic Harbour", "x", index), []);
  assert.deepEqual(nearNames("Krewe of Bogue Falaya", "x", index), []);
  assert.deepEqual(nearNames("Krewe of Bogue Falaya", "nowhere", index), []);
});

test("nearNames: insert, delete, substitute or swap neighbours; two slips is the limit, and the word count must agree", () => {
  const tiny = { events: [{ id: "p", name: "Krewe of Sample Harbor parade", region: "x", place: "Town", organiser: null }], organisers: {} };
  const index = buildIndex(tiny, {});
  const near = (n) => nearNames(n, "x", index).length > 0;
  assert.ok(near("Sample Harbour"));
  assert.ok(near("Sample Harbr"));
  assert.ok(near("Sample Harbro"));
  assert.ok(near("Sample Hrabor"));
  assert.ok(!near("Sample Hxxxor"));
  assert.ok(!near("Sample Harbor Point"));
  assert.ok(!near("Sampel Harbro"));
});

test("nearNames also measures against a parade's aliases; nearWhy names every parade it is close to", () => {
  const tiny = { events: [{ id: "p", name: "Krewe of Sample Harbor parade", region: "x", place: "Town", organiser: null }], organisers: {} };
  const index = buildIndex(tiny, { p: ["Pelican Society"] });
  const hit = nearNames("Pelicon Society", "x", index);
  assert.deepEqual(hit, [{ id: "p", word: "pelicon", near: "pelican" }]);
  assert.equal(nearWhy(hit, "x", index), 'close to p ("Krewe of Sample Harbor parade"): add an alias in data/aliases.json if it is the same parade, or put the name in skip in data/seed.json if it is not. If it is a real, separate parade, put its normalized name in distinct in data/seed.json.');
});
