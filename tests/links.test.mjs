import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseHash, resolveHash, routeDecision, dayHash, paradeHash, spotHash, fixHash, savedHash, absolute, correctionsLink,
  pagePath, pageUrl, spotUrl, seenUrl, regionUrl, feedUrl, webcalUrl, routeFromLocation, hashFor,
} from "../lib/links.mjs";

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

const config = { origin: "https://example.test/" };
const local = { origin: null };
const id = "moss-point-kings";

test("pagePath is relative and pageUrl joins the origin with one slash", () => {
  assert.equal(pagePath(id), "p/moss-point-kings/");
  for (const origin of ["https://example.test", "https://example.test/"]) {
    assert.equal(pageUrl({ origin }, id), "https://example.test/p/moss-point-kings/");
  }
  assert.equal(pageUrl(local, id), "#/p/moss-point-kings");
});

test("spotUrl and seenUrl put shared details in the fragment and fall back to hash routes", () => {
  assert.equal(spotUrl(config, id, 30.41123456, -88.82789), "https://example.test/p/moss-point-kings/#at=30.4112,-88.8279");
  assert.equal(spotUrl(local, id, 30.39, -88.88), "#/p/moss-point-kings/at/30.39,-88.88");
  assert.equal(seenUrl(config, id, "front", 0.8, 29012345), "https://example.test/p/moss-point-kings/#seen=front/0.80/29012345");
  assert.equal(seenUrl(local, id, "end", 1.236, 29012345), "#/p/moss-point-kings/seen/end/1.24/29012345");
});

test("regionUrl takes a slug and the season calendar uses the region id", () => {
  assert.equal(regionUrl(config, "coast"), "https://example.test/coast/");
  assert.equal(regionUrl(local, "coast"), "#/r/coast");
  assert.equal(feedUrl(config, "ms-coast/season.ics"), "https://example.test/feed/v1/ms-coast/season.ics");
  assert.equal(webcalUrl(config, "ms-coast"), "webcal://example.test/feed/v1/ms-coast/season.ics");
});

test("routeFromLocation reads parade pages and shared spots and sightings", () => {
  const path = "/p/moss-point-kings/";
  assert.deepEqual(routeFromLocation(path, ""), { view: "parade", id });
  assert.deepEqual(routeFromLocation(path, "#at=30.39,-88.88"), {
    view: "parade", id, spot: { lat: 30.39, lon: -88.88 },
  });
  assert.deepEqual(routeFromLocation(path, "#seen=front/0.80/29012345"), {
    view: "parade", id, seen: { kind: "front", miles: 0.8, atMinutes: 29012345 },
  });
});

test("routeFromLocation reads region slugs and gives hash routes priority", () => {
  assert.deepEqual(routeFromLocation("/mississippi/coast/", ""), { view: "list", region: "mississippi/coast" });
  assert.deepEqual(routeFromLocation("/mississippi", ""), { view: "regions", state: "mississippi" });
  assert.deepEqual(routeFromLocation("/mississippi/", ""), { view: "regions", state: "mississippi" });
  assert.deepEqual(parseHash("#/r/louisiana/north"), { view: "list", region: "louisiana/north" });
  assert.deepEqual(parseHash("#/s/alabama"), { view: "regions", state: "alabama" });
  assert.deepEqual(parseHash("#/display/alabama/mobile"), { view: "display", region: "alabama/mobile" });
  assert.deepEqual(parseHash("#/r/a/b/c"), { view: "list" });
  assert.equal(hashFor({ view: "regions", state: "alabama" }), "#/s/alabama");
  assert.equal(hashFor({ view: "list", region: "alabama/mobile" }), "#/r/alabama/mobile");
  assert.deepEqual(routeFromLocation("/p/x/", "#/about"), { view: "about" });
  assert.deepEqual(routeFromLocation("/", "#/p/x"), parseHash("#/p/x"));
});

test("routeFromLocation rejects malformed paths and drops only invalid shared details", () => {
  for (const path of ["/p/BAD/", "/p/a/b/", "/p/x/card/", "/p/a%2Fb/", "/1coast/"]) {
    assert.deepEqual(routeFromLocation(path, ""), { view: "list" }, path);
  }
  for (const hash of ["#at=91,0", "#at=1e1,0", "#seen=side/0.80/1", "#seen=end/0.8/1", "#seen=front/0.80/1234567890"]) {
    assert.deepEqual(routeFromLocation("/p/x/", hash), { view: "parade", id: "x" }, hash);
  }
});

test("hashFor restores the app address for a page or an overriding hash route", () => {
  assert.equal(hashFor({ view: "parade", id }), "#/p/moss-point-kings");
  assert.equal(hashFor({ view: "parade", id, spot: { lat: 30.39, lon: -88.88 } }), "#/p/moss-point-kings/at/30.39,-88.88");
  assert.equal(hashFor({ view: "parade", id, seen: { kind: "end", miles: 0.8, atMinutes: 29012345 } }),
    "#/p/moss-point-kings/seen/end/0.80/29012345");
  assert.equal(hashFor({ view: "list", region: "coast" }), "#/r/coast");
  for (const hash of ["#/", "#/about", "#/day/2027-01-30/a+b", "#/p/x/card", "#/p/x/add-place", "#/p/x/sign/30,-88"]) {
    assert.equal(hashFor(parseHash(hash)), hash);
  }
});

const coast = { events: [{ id: "waves", region: "coast" }], former: { old: "waves" } };
const city = { events: [{ id: "lights", region: "city" }], former: { early: "lights" } };

test("resolveHash: a loaded parade or former id needs neither saved packs nor the online index", async () => {
  for (const id of ["waves", "old"]) {
    const got = await resolveHash(paradeHash(id), { loaded: coast, online: false });
    assert.equal(got.paradeRegion, "coast");
    assert.equal(got.route.id, "waves");
    assert.equal(got.replaceWith, id === "old" ? "#/p/waves" : null);
  }
  assert.deepEqual((await resolveHash("#/today", {})).route, { view: "today" });
});

test("resolveHash: a saved division opens offline, even on first load, and keeps a former link's suffix", async () => {
  for (const [id, loaded] of [["lights", null], ["early", coast]]) {
    const reads = [];
    const got = await resolveHash(paradeHash(id) + "/at/30.40,-88.91", {
      loaded, saved: async () => ["broken", "city", "other"], online: false,
      read: async (path) => {
        reads.push(path);
        if (path === "data/r/broken/events.json") throw new Error("missing");
        return city;
      },
    });
    assert.deepEqual(reads, ["data/r/broken/events.json", "data/r/city/events.json"]);
    assert.deepEqual(got.route, { view: "parade", id: "lights", spot: { lat: 30.4, lon: -88.91 } });
    assert.equal(got.replaceWith, id === "early" ? "#/p/lights/at/30.40,-88.91" : null);
    assert.equal(got.paradeRegion, "city");
    assert.equal(got.savedData, city, "use the saved events without reading them twice");
  }
});

test("resolveHash: another division's parade opens as a link through the online index after saved places", async () => {
  const reads = [];
  const got = await resolveHash("#/p/early/card", {
    saved: async () => ["coast"], online: true,
    read: async (path) => {
      reads.push(path);
      return path === "data/index.json" ? { index: { lights: "city" }, former: city.former } : coast;
    },
  });
  assert.deepEqual(reads, ["data/r/coast/events.json", "data/index.json"]);
  assert.equal(got.replaceWith, "#/p/lights/card");
  const regions = [{ id: "coast", count: 1 }, { id: "city", count: 1 }];
  const decision = routeDecision(got.route, () => true, { paradeRegion: got.paradeRegion, home: "coast", regions });
  assert.deepEqual(decision.choice, { id: "city", via: "link" });
  assert.deepEqual(decision.displayed, { view: "card", region: "city" });
});

test("resolveHash: offline with no saved match fails to load instead of falling back to home", async () => {
  const reads = [];
  const result = await resolveHash("#/p/unknown", {
    saved: async () => ["coast"], online: false,
    read: async (path) => { reads.push(path); return coast; },
  });
  assert.equal(result, null);
  assert.deepEqual(reads, ["data/r/coast/events.json"]);
});

test("resolveHash: a failed request differs from an online index with no match", async () => {
  const options = { saved: async () => [], online: true };
  const failed = await resolveHash("#/p/unknown", { ...options, read: async () => { throw new Error("no signal"); } });
  assert.equal(failed, null);
  const missing = await resolveHash("#/p/constructor", { ...options, read: async () => ({ index: {}, former: {} }) });
  assert.deepEqual(missing, { route: { view: "parade", id: "constructor" }, replaceWith: null, paradeRegion: null });
});
