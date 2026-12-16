import assert from "node:assert/strict";
import { test } from "node:test";
import { byHandLayer, entryProblems, geocodeQuery } from "../lib/by-hand.mjs";

const ok = { name: "Corner Tavern", kinds: ["bar", "poker"], where: "East Carroll Parish", address: "1 Main Street, Lake Providence", added: "2026-12-15" };

test("an entry needs a name, a known kind, a parish or town, and an address or a pin", () => {
  assert.deepEqual(entryProblems([ok]), []);
  assert.match(entryProblems([{ ...ok, name: "" }]).join(), /no name/);
  assert.match(entryProblems([{ ...ok, kinds: ["pool"] }]).join(), /unknown kind pool/);
  assert.match(entryProblems([{ ...ok, kinds: [] }]).join(), /no kinds/);
  assert.match(entryProblems([{ ...ok, where: "" }]).join(), /"where"/);
  assert.match(entryProblems([{ ...ok, address: undefined }]).join(), /needs an address or a pin/);
});

test("a pin outside Louisiana is refused, and a pin in Louisiana is accepted without an address", () => {
  assert.match(entryProblems([{ ...ok, address: undefined, lat: 40, lon: -75 }]).join(), /outside Louisiana/);
  assert.deepEqual(entryProblems([{ ...ok, address: undefined, lat: 32.8, lon: -91.2 }]), []);
});

test("the address search is asked only the address and the parish", () => {
  assert.equal(geocodeQuery(ok), "1 Main Street, Lake Providence, East Carroll Parish, Louisiana");
  assert.equal(geocodeQuery({ ...ok, address: "1 Main Street, Lake Providence, Louisiana" }), "1 Main Street, Lake Providence, Louisiana");
});

test("when the exact number has no match, the nearest matched number on the same road is searched instead", () => {
  assert.equal(geocodeQuery({ ...ok, address: "1817 Highland Road, Lake Providence", positionAddress: "1800 Highland Road, Lake Providence, Louisiana" }), "1800 Highland Road, Lake Providence, Louisiana");
});

test("one point per kind on the same spot, labeled added by hand; an entry with no position is left out", () => {
  const l = byHandLayer([ok, { ...ok, name: "Pinned", address: undefined, lat: 32.8, lon: -91.2 }, { ...ok, name: "Lost" }], { "Corner Tavern": [-91.17, 32.8] });
  assert.equal(l.features.length, 4, "two kinds for each of the two placed entries; the third has no position");
  assert.deepEqual(l.features.filter((f) => f.properties.name === "Corner Tavern").map((f) => f.properties.kind), ["bar", "poker"]);
  const f = l.features[0].properties;
  assert.equal(f.source, "hand");
  assert.match(f.note, /by hand/i);
  assert.match(f.lookup, /google\.com\/maps/);
  assert.deepEqual(l.features[0].geometry.coordinates, [-91.17, 32.8]);
});
