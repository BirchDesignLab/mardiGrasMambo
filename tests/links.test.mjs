import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHash, dayHash, paradeHash, spotHash, fixHash, savedHash, absolute, correctionsLink } from "../lib/links.mjs";

test("parseHash: list cases", () => {
  for (const h of ["", "#", "#/", "#/nope", "#/p/", "#/p/Bad_Id", undefined]) {
    assert.deepEqual(parseHash(h), { view: "list" }, String(h));
  }
});

test("parseHash: parade, spot, about", () => {
  assert.deepEqual(parseHash("#/p/os-night"), { view: "parade", id: "os-night" });
  assert.deepEqual(parseHash("#/p/os-night/at/30.4112,-88.8278"), {
    view: "parade", id: "os-night", spot: { lat: 30.4112, lon: -88.8278 },
  });
  assert.deepEqual(parseHash("#/about"), { view: "about" });
});

test("parseHash: fix view, and fixHash", () => {
  assert.deepEqual(parseHash("#/p/os-night/fix"), { view: "fix", id: "os-night" });
  assert.deepEqual(parseHash("#/p/os-night/fixx"), { view: "list" });
  assert.equal(fixHash("os-night"), "#/p/os-night/fix");
});

test("parseHash: bad spots are dropped, parade still opens", () => {
  for (const s of ["91,0", "-91,0", "0,181", "0,-181", "a,b", "1", "1,2,3", ","]) {
    assert.deepEqual(parseHash(`#/p/x1/at/${s}`), { view: "parade", id: "x1" }, s);
  }
});

test("paradeHash and spotHash", () => {
  assert.equal(paradeHash("os-night"), "#/p/os-night");
  assert.equal(spotHash("os-night", 30.41123456, -88.82789), "#/p/os-night/at/30.4112,-88.8279");
});

test("absolute", () => {
  assert.equal(absolute({ origin: null }, "#/about"), "#/about");
  assert.equal(absolute({ origin: "https://example.test" }, "#/about"), "https://example.test/#/about");
  assert.equal(absolute({ origin: "https://example.test/" }, "#/about"), "https://example.test/#/about");
});

test("correctionsLink: the form link shows only when a backend is set", () => {
  const row = { id: "os-night", name: "Night <Parade>" };
  assert.equal(correctionsLink(null, row), null);
  assert.equal(correctionsLink(undefined, row), null);
  assert.equal(correctionsLink("https://api.example.test", row), "#/p/os-night/fix");
});

test("parseHash: #/admin/key/<anything> is the admin view and carries nothing else", () => {
  assert.deepEqual(parseHash("#/admin"), { view: "admin" });
  for (const h of ["#/admin/key/abc", "#/admin/key/mk_AbC-123_xyz", "#/admin/key/", "#/admin/key/a/b?c=d"]) assert.deepEqual(parseHash(h), { view: "admin" }, h);
  for (const h of ["#/admin/other", "#/admin/keys/abc", "#/administer"]) assert.deepEqual(parseHash(h), { view: "list" }, h);
});

test("parseHash: day view and pair", () => {
  assert.deepEqual(parseHash("#/day/2027-01-30"), { view: "day", date: "2027-01-30" });
  assert.deepEqual(parseHash("#/day/2027-01-30/jcca+gemini"), { view: "day", date: "2027-01-30", pair: ["jcca", "gemini"] });
  assert.deepEqual(parseHash("#/day/2027-01-30/jcca+Bad_Id"), { view: "day", date: "2027-01-30" });
  assert.deepEqual(parseHash("#/day/2027-01-30/jcca"), { view: "day", date: "2027-01-30" });
  assert.deepEqual(parseHash("#/day/2027-01-30/a+b+c"), { view: "day", date: "2027-01-30" });
  for (const h of ["#/day/", "#/day/2027-1-30", "#/day/2027-02-30", "#/day/2027-13-01", "#/day/nope", "#/day/2027-01-30x"]) {
    assert.deepEqual(parseHash(h), { view: "list" }, h);
  }
});

test("dayHash", () => {
  assert.equal(dayHash("2027-01-30"), "#/day/2027-01-30");
  assert.equal(dayHash("2027-01-30", ["a", "b"]), "#/day/2027-01-30/a+b");
});

test("parseHash: today", () => {
  assert.deepEqual(parseHash("#/today"), { view: "today" });
});

test("#/saved is the screen of what this phone has saved", () => {
  assert.deepEqual(parseHash("#/saved"), { view: "saved" });
  assert.equal(savedHash(), "#/saved");
  assert.deepEqual(parseHash(savedHash()), { view: "saved" });
  for (const h of ["#/saved/", "#/saved/x", "#/Saved", "#/savedx"]) assert.deepEqual(parseHash(h), { view: "list" }, h);
});
