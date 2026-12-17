import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { takeover } from "../lib/links.mjs";

test("printed addresses keep their target without a redirect to a trailing slash", () => {
  for (const path of ["/p/x", "/coast"]) {
    assert.deepEqual(takeover(path, ""), takeover(path + "/", ""));
  }
});

test("the classic script alone gives a cached hash-only app the right screen", () => {
  const script = readFileSync(new URL("../site/address.js", import.meta.url), "utf8");
  for (const [pathname, hash, search = ""] of [
    ["/p/x/", "#at=30.4,-88.9"], ["/p/x", "#seen=end/1.25/29000000"], ["/coast", ""], ["/coast/", ""],
    ["/p/x/", "#/about"], ["/p/x/", "#/admin/key/test"], ["/", "#/r/coast", "?ref=x"], ["/", "#/today"],
    ["/p/x/", "#at=30.38969,-88.5354"], ["/p/x/", "#at=999,0"], ["/p/x/", "#seen=end/1.2/42"],
    ["/p/BAD/", ""], ["/p/x/card", ""],
  ]) {
    const calls = [];
    const location = { pathname, hash, search };
    runInNewContext(script, { location, history: { replaceState: (...args) => calls.push(args) } });
    const { replaceWith } = takeover(pathname, hash, search);
    assert.deepEqual(calls, replaceWith === null ? [] : [[null, "", replaceWith]], pathname + hash);
  }
});

test("takeover: a parade page address becomes its hash address", () => {
  assert.deepEqual(takeover("/p/os-night/", ""), { route: { view: "parade", id: "os-night" }, replaceWith: "/#/p/os-night" });
});

test("takeover: a shared spot and a sighting keep their detail", () => {
  assert.deepEqual(takeover("/p/os-night/", "#at=30.4112,-88.8278"), {
    route: { view: "parade", id: "os-night", spot: { lat: 30.4112, lon: -88.8278 } },
    replaceWith: "/#/p/os-night/at/30.4112,-88.8278",
  });
  const seen = takeover("/p/os-night/", "#seen=front/1.25/29000000");
  assert.equal(seen.replaceWith, "/#/p/os-night/seen/front/1.25/29000000");
  assert.deepEqual(seen.route.seen, { kind: "front", miles: 1.25, atMinutes: 29000000 });
});

test("takeover: a short region address selects the region", () => {
  assert.deepEqual(takeover("/mississippi/coast/", ""), { route: { view: "list", region: "mississippi/coast" }, replaceWith: "/#/r/mississippi/coast" });
  assert.deepEqual(takeover("/mississippi/", ""), { route: { view: "regions", state: "mississippi" }, replaceWith: "/#/s/mississippi" });
});

test("takeover: a hash route in the address wins", () => {
  assert.deepEqual(takeover("/p/x/", "#/about"), { route: { view: "about" }, replaceWith: "/#/about" });
  assert.equal(takeover("/p/x/", "#/admin/key/abc").replaceWith, "/#/admin/key/abc");
});

test("takeover: the root with any hash and no query changes nothing", () => {
  for (const h of ["", "#/", "#/about", "#/p/os-night/at/30.4,-88.8", "#junk"]) {
    assert.equal(takeover("/", h).replaceWith, null, h);
  }
  assert.deepEqual(takeover("/", "#/r/coast").route, { view: "list", region: "coast" });
});

test("takeover: a query string at the root is dropped, the hash kept", () => {
  assert.equal(takeover("/", "", "?utm_source=x").replaceWith, "/");
  assert.equal(takeover("/", "#/r/coast", "?utm_source=x").replaceWith, "/#/r/coast");
  assert.equal(takeover("/", "", "").replaceWith, null);
});

test("takeover: a query string on a page address is dropped too", () => {
  assert.equal(takeover("/p/os-night/", "", "?fbclid=1").replaceWith, "/#/p/os-night");
});

test("takeover: an unknown path gives the list at the root", () => {
  assert.deepEqual(takeover("/nope/deep/deeper/", ""), { route: { view: "list" }, replaceWith: "/#/" });
});
