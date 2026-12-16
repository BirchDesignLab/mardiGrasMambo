import test from "node:test";
import assert from "node:assert/strict";
import * as links from "../lib/links.mjs";

const spot = { lat: 30.3956, lon: -88.8856 };
const dates = { from: "2027-02-05", to: "2027-02-07", walk: 10 };
const hash = "#at=30.3956,-88.8856&from=2027-02-05&to=2027-02-07&walk=10";

test("feature routes and malformed display slugs", () => {
  assert.deepEqual(links.parseHash("#/block"), { view: "block" });
  assert.deepEqual(links.parseHash("#/near"), { view: "near-make" });
  assert.deepEqual(links.parseHash("#/display/test-place"), { view: "display", region: "test-place" });
  for (const slug of ["", "../", "Bad", "a/b"]) assert.deepEqual(links.parseHash("#/display/" + slug), { view: "list" });
  assert.equal(links.blockHash(), "#/block");
  assert.equal(links.displayHash("town"), "#/display/town");
});

test("near link validates the spot, dates and walking time through takeover", () => {
  const near = { spot, ...dates };
  assert.deepEqual(links.parseNear(hash), near);
  assert.deepEqual(links.parseNear(hash.split("&walk")[0]), near);
  assert.deepEqual(links.parseNear(hash.replace("02-05", "02-09")), { spot, from: dates.to, to: "2027-02-09", walk: 10 });
  assert.equal(links.parseNear(hash.replace("02-07", "05-01")).to, "2027-03-08");
  for (const invalid of [hash + "&walk=5", hash.replace("10", "12"), hash.replace("30.", "91."), hash.replace("02-07", "02-29"), "", hash + "&bad=2"]) {
    assert.equal(links.parseNear(invalid), null);
  }
  const route = links.parseHash(links.takeover("/near/", hash).replaceWith.slice(1));
  assert.deepEqual(route, { view: "near", ...near });
});

test("addresses with and without an origin keep the spot in the fragment", () => {
  for (const origin of ["", "https://example.org"]) {
    const c = origin ? { origin: origin + "/" } : {};
    assert.equal(links.nearAddress(c, { ...spot, ...dates, lat: 30.395601 }), origin + "/near/" + hash);
    assert.equal(links.printAddress(c, "town", "square"), origin + "/print/town/#square");
    assert.equal(links.printAddress(c, "town"), origin + "/print/town/");
    assert.equal(links.changesAddress(c, "town"), origin + "/changes/town/");
    assert.equal(links.embedAddress(c, "town"), origin + "/embed/town/weekend/");
  }
});
