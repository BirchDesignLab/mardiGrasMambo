import { test } from "node:test";
import assert from "node:assert/strict";
import { lotsNear, sameLots } from "../lib/lots.mjs";

// A route running east along lat 30.40; 0.001 deg lat is about 111 m.
const route = [[-88.80, 30.40], [-88.79, 30.40]];
const lot = (id, lat, lon = -88.795, extra = {}) => ({ id, at: [lon, lat], name: `Lot ${id}`, fee: "", capacity: null, access: "", ...extra });

test("lotsNear: nearest first, metres rounded to 10, far ones left out", () => {
  const lots = [lot(1, 30.404), lot(2, 30.402), lot(3, 30.42)];
  const out = lotsNear(lots, route);
  assert.deepEqual(out.map((l) => l.id), [2, 1]);
  assert.equal(out[0].metres, 220);
  assert.equal(out[1].metres, 450);
  assert.equal(out[0].boxedIn, undefined);
});

test("lotsNear: a lot read twice is one lot, and takes no other lot's place", () => {
  const lots = [lot(1, 30.401), lot(2, 30.402), lot(1, 30.401), lot(3, 30.403)];
  assert.deepEqual(lotsNear(lots, route, { limit: 3 }).map((l) => l.id), [1, 2, 3]);
});

test("lotsNear: a lot on the route itself is left out", () => {
  assert.deepEqual(lotsNear([lot(1, 30.40005), lot(2, 30.402)], route).map((l) => l.id), [2]);
});

test("lotsNear: limit and maxMetres", () => {
  const lots = [lot(1, 30.401), lot(2, 30.402), lot(3, 30.403)];
  assert.deepEqual(lotsNear(lots, route, { limit: 2 }).map((l) => l.id), [1, 2]);
  assert.deepEqual(lotsNear(lots, route, { maxMetres: 250 }).map((l) => l.id), [1, 2]);
});

test("lotsNear: boxedIn true on a lot beside a boxed-in street of the route", () => {
  const street = [[[-88.795, 30.4045], [-88.795, 30.4055]]];
  const out = lotsNear([lot(1, 30.405), lot(2, 30.402)], route, { boxedIn: street });
  assert.equal(out.find((l) => l.id === 1).boxedIn, true);
  assert.equal(out.find((l) => l.id === 2).boxedIn, undefined);
});

test("lotsNear: keeps name, fee, capacity, position", () => {
  const out = lotsNear([lot(1, 30.402, -88.795, { name: "City Lot", fee: "yes", capacity: 40 })], route);
  assert.deepEqual(out[0], { id: 1, at: [-88.795, 30.402], name: "City Lot", fee: "yes", capacity: 40, access: "", metres: 220 });
});

test("sameLots: compares by id", () => {
  assert.equal(sameLots([{ id: 1 }, { id: 2 }], [{ id: 1 }, { id: 2 }]), true);
  assert.equal(sameLots([{ id: 1 }], [{ id: 2 }]), false);
  assert.equal(sameLots(undefined, [{ id: 2 }]), false);
});

test("lotsNear: frontage lots under 75 m and small unnamed lots left out; named, then biggest, chosen", () => {
  const unnamed = (id, lat, area) => lot(id, lat, -88.795, { name: "", area });
  const out = lotsNear([unnamed(1, 30.4005, 5000), unnamed(2, 30.402, 200), unnamed(3, 30.403, 4000), unnamed(4, 30.404, 900), lot(5, 30.405)], route, { limit: 2 });
  assert.deepEqual(out.map((l) => l.id), [3, 5]);
  assert.equal(out[0].area, undefined);
});
