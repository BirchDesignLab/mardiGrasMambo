import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as links from "../lib/links.mjs";

const spot = { lat: 30.3956, lon: -88.8856 };
const dates = { from: "2027-02-05", to: "2027-02-07", walk: 10 };
const hash = "#at=30.3956,-88.8856&from=2027-02-05&to=2027-02-07&walk=10";

test("feature routes and malformed display slugs", () => {
  assert.deepEqual(links.parseHash("#/block"), { view: "block" });
  assert.deepEqual(links.parseHash("#/near"), { view: "near-make" });
  assert.deepEqual(links.parseHash("#/display/test-place"), { view: "display", region: "test-place" });
  assert.deepEqual(links.parseHash("#/display/state/place"), { view: "display", region: "state/place" });
  for (const slug of ["", "../", "Bad", "a/b/c", "a/"]) assert.deepEqual(links.parseHash("#/display/" + slug), { view: "list" });
  assert.equal(links.blockHash(), "#/block");
  assert.equal(links.displayHash("town"), "#/display/town");
});

test("near link validates the spot, dates and walking time through takeover", () => {
  const near = { spot, ...dates };
  assert.deepEqual(links.parseNear(hash), near);
  assert.deepEqual(links.parseNear(hash.split("&walk")[0]), near);
  assert.deepEqual(links.parseNear(hash.replace("02-05", "02-09")), { spot, from: dates.to, to: "2027-02-09", walk: 10 });
  assert.equal(links.parseNear(hash.replace("02-07", "05-01")).to, "2027-03-07");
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

test("near counts entries without URLSearchParams.size and caps at 31 inclusive days", (t) => {
  t.mock.getter(URLSearchParams.prototype, "size", () => undefined);
  assert.equal(links.parseNear(hash.replace("02-07", "03-07")).to, "2027-03-07");
  assert.equal(links.parseNear(hash.replace("02-07", "03-08")).to, "2027-03-07");
  assert.equal(links.parseNear(hash + "&walk=10"), null);
});

test("the cached shell hands a near address to the app, even without a region", () => {
  const script = readFileSync("site/address.js", "utf8");
  for (const fragment of [hash, "#at=bad", ""]) {
    let target;
    runInNewContext(script, {
      location: { pathname: "/near/", hash: fragment },
      history: { replaceState: (_, __, path) => { target = path; } },
    });
    const route = links.routeFromLocation("/near/", fragment);
    assert.deepEqual(links.parseHash(target.slice(1)), route);
    assert.deepEqual(route, fragment === hash ? { view: "near", spot, ...dates } : { view: "near" });
  }
});

test("route decisions honor device flags and skip region selection for near results", () => {
  const context = { regions: [{ id: "a", slug: "town", count: 1 }], home: "a" };
  const decide = (address, on = () => true) => links.routeDecision(links.parseHash(address), on, context);
  const off = () => false;
  for (const address of ["#/block", "#/near", "#/display/town", "#/saved"]) {
    assert.deepEqual(decide(address, off).route, { view: "list" });
  }
  assert.deepEqual(decide("#/display/unknown").route, { view: "list" });
  const display = decide("#/display/town", (flag) => flag === "display");
  assert.equal(links.hashFor(display.route), "#/display/town");
  assert.equal(display.choice.id, "a");
  assert.equal(decide("#/r/near", off).displayed.view, "missing");
  assert.equal(decide("#/r/town", off).displayed.view, "list");
  assert.equal(decide("#/near/at=bad").displayed.view, "missing");
  const address = "#/near/" + hash.slice(1);
  assert.equal(decide(address, off).displayed.view, "missing");
  assert.equal(decide(address).choice, null);
  assert.deepEqual(decide(address).displayed, { view: "near", region: null });
});
