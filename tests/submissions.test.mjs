import { test } from "node:test";
import assert from "node:assert/strict";
import { composeSubmission, validateReport, SUBMIT_FIELDS, PLACE_OFFERS, kindLabel, isSubmitKind } from "../lib/report.mjs";
import { parseHash, fixHash } from "../lib/links.mjs";
import { checkData } from "../lib/check-data.mjs";
import { model, series, source } from "./fixtures/build.mjs";
import { kreweCardInfo, placesInfo } from "../lib/view-model.mjs";
import { fixView } from "../lib/live-views.mjs";
import { validate as wireValidate } from "../lib/wire.mjs";
import { handleReport } from "../worker/src/handle.mjs";
import { frozenModel } from "./fixtures/model.mjs";

const frozen = frozenModel();
const EM = String.fromCharCode(0x2014);

test("composeSubmission: a krewe card becomes labeled lines; at least one line is needed", () => {
  const { errors, text } = composeSubmission("krewe-card", { theme: "  Under   the sea ", floats: "24", signatureThrow: "", join: "Ask at the den in March." });
  assert.deepEqual(errors, {});
  assert.equal(text, "This year's theme: Under the sea\nHow many floats: 24\nHow to join or ride: Ask at the den in March.");
  assert.ok(composeSubmission("krewe-card", {}).errors.theme);
  assert.equal(composeSubmission("krewe-card", { floats: "two dozen" }).errors.floats, "A number, like 24.");
  assert.equal(composeSubmission("krewe-card", { theme: "x".repeat(81) }).errors.theme, "Up to 80 characters.");
});

test("composeSubmission: a business needs a name, where, and at least one thing offered", () => {
  const ok = composeSubmission("open-place", { name: "Corner Cafe", where: "Howard Avenue at Lameuse Street", hours: "" }, ["restroom", "open", "nope"]);
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.text, "Name of the business: Corner Cafe\nWhere it is (street and corner): Howard Avenue at Lameuse Street\nOffers: Open during the parade, Restroom for customers");
  const bad = composeSubmission("open-place", {}, []);
  assert.deepEqual(Object.keys(bad.errors).sort(), ["name", "offers", "where"]);
  assert.equal(bad.errors.name, "Name of the business is needed.");
  for (const f of Object.values(SUBMIT_FIELDS).flat()) assert.ok(f.max > 0 && !f.label.includes(EM));
  const longest = composeSubmission("open-place", { name: "n".repeat(80), where: "w".repeat(120), hours: "h".repeat(80) }, PLACE_OFFERS.map((o) => o.id));
  assert.ok(longest.text.length <= 600, "the longest business fits the report's text limit");
  const card = composeSubmission("krewe-card", { theme: "t".repeat(80), signatureThrow: "s".repeat(80), floats: "9999", join: "j".repeat(200) });
  assert.ok(card.text.length <= 600, "the longest card fits");
});

test("validateReport takes the new kinds and needs their link; labels and kinds", () => {
  assert.equal(validateReport({ event: "gcca", kind: "krewe-card", text: "Theme: x", source: "https://example.org/k" }).ok, true);
  assert.match(validateReport({ event: "gcca", kind: "open-place", text: "Name: x", source: "" }).errors.source, /link is needed/);
  assert.equal(validateReport({ event: "gcca", kind: "route", text: "x", source: "" }).ok, true, "a report's link stays optional");
  assert.equal(kindLabel("open-place"), "Open during the parade");
  assert.equal(kindLabel("nope"), null);
  assert.ok(isSubmitKind("krewe-card") && !isSubmitKind("route"));
});

test("links: the two forms have their own addresses", () => {
  assert.equal(fixHash("gcca"), "#/p/gcca/fix");
  assert.equal(fixHash("gcca", "krewe-card"), "#/p/gcca/krewe-card");
  assert.equal(fixHash("gcca", "open-place"), "#/p/gcca/add-place");
  assert.deepEqual(parseHash("#/p/gcca/krewe-card"), { view: "fix", id: "gcca", form: "krewe-card" });
  assert.deepEqual(parseHash("#/p/gcca/add-place"), { view: "fix", id: "gcca", form: "open-place" });
  assert.deepEqual(parseHash("#/p/gcca/fix"), { view: "fix", id: "gcca" });
});

test("a submission and a correction are both a call the wire accepts, so the page can send them", () => {
  const body = { event: "gcca", kind: "krewe-card", text: "Theme: Under the sea", source: "https://example.org/k" };
  assert.equal(validateReport(body).ok, true);
  assert.equal(wireValidate("report", { body }).ok, true);
  assert.equal(wireValidate("report", { body: { ...body, kind: "open-place" } }).ok, true);
});

test("worker: a submission is labeled apart from a report, and needs its link", async () => {
  const ORIGIN = "https://parade.example.test";
  const sent = [];
  const env = {
    ALLOWED_ORIGIN: ORIGIN, INBOX_REPO: "owner/inbox", DAILY_CAP: "50", GITHUB_TOKEN: "not-a-token",
    SENDER_LIMIT: { limit: async () => ({ success: true }) },
    COUNTS: { get: async () => null, put: async () => {} },
  };
  const fetchFn = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 201 }); };
  const post = (body) => handleReport(new Request("https://worker.example.test/", {
    method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body),
  }), env, { fetch: fetchFn });
  assert.equal((await post({ parade: "gcca", kind: "krewe-card", text: "Theme: Under the sea", source: "https://example.org/k" })).status, 201);
  assert.deepEqual(sent[0].labels, ["submission", "krewe-card"]);
  assert.equal(sent[0].title, "gcca: A card from the krewe");
  assert.equal((await post({ parade: "gcca", kind: "route", text: "The turn is wrong." })).status, 201);
  assert.deepEqual(sent[1].labels, ["report"]);
  assert.equal((await post({ parade: "gcca", kind: "open-place", text: "Name: A shop", source: "" })).status, 400);
  assert.equal(sent.length, 2);
});

const withSubmitted = (over = {}) => {
  const d = structuredClone(frozen);
  d.sources["gcca-card"] = { name: "Gulf Coast Carnival Association card", kind: "krewe", url: "https://example.org/gcca" };
  d.sources["cafe-listing"] = { name: "Corner Cafe listing", kind: "business", url: "https://example.org/cafe" };
  d.kreweCards = [{ event: "gcca", season: "2027", theme: "Under the sea", floats: 24, sources: ["gcca-card"], checked: "2026-12-01" }];
  d.openDuring = [{ id: "corner-cafe-2027", name: "Corner Cafe", season: "2027", events: ["gcca"], where: "Howard Avenue at Lameuse Street", offers: ["open", "restroom"], sources: ["cafe-listing"], checked: "2026-12-01" }];
  return Object.assign(d, over);
};

function withSubmittedModel(over = {}) {
  const sources = {
    org: source(), news: source({ name: "News", kind: "news", url: "https://example.com/" }),
    card: source({ name: "Krewe card", kind: "krewe", url: "https://example.org/card" }),
    cafe: source({ name: "Cafe listing", kind: "business", url: "https://example.org/cafe" }),
  };
  return model({
    events: [series()],
    sources,
    submitted: {
      kreweCards: [{ event: "p1", season: "2027", theme: "Under the sea", floats: 24, sources: ["card"], checked: "2026-12-01" }],
      openDuring: [{ id: "corner-cafe-2027", name: "Corner Cafe", season: "2027", events: ["p1"], where: "Howard Avenue at Lameuse Street", offers: ["open", "restroom"], sources: ["cafe"], checked: "2026-12-01" }],
      ...over,
    },
  });
}

test("submissions: good cards and businesses pass; each bad shape is named", () => {
  assert.deepEqual(checkData(withSubmittedModel()), []);
  const bad = withSubmittedModel({
    kreweCards: [
      { event: "nope", season: "27", floats: 0, sources: ["nope"], checked: "2026-13-01" },
      { event: "p1", season: "2027", theme: "a", sources: ["card"], checked: "2026-12-01" },
      { event: "p1", season: "2027", theme: "b", sources: ["card"], checked: "2026-12-01" },
    ],
    openDuring: [{ id: "Bad Id", name: "", season: "2027", events: ["nope"], where: "x".repeat(121), offers: ["free-beer"], sources: [], checked: "x" }],
  });
  const got = checkData(bad).map((p) => `${p.where}: ${p.problem}`).filter((s) => /^(kreweCards|openDuring)/.test(s));
  for (const want of ["unknown event: nope", "season must be four digits", "floats must be", "unknown source: nope", "checked is not", "a second card", "needs at least one of",
    "id must be", "name must be", "where must be", "unknown offer: free-beer", "needs at least one source"]) {
    assert.ok(got.some((s) => s.includes(want)), want);
  }
  assert.ok(checkData(withSubmittedModel({ openDuring: "x" })).some((p) => p.where === "openDuring" && p.problem === "must be a list"));
});

const row = { id: "gcca", name: "Gulf Coast Carnival Association parade" };

test("kreweCardInfo: newest card up to the season; an older one says its season", () => {
  const d = withSubmitted();
  const k = kreweCardInfo(d, row, "2027");
  assert.deepEqual(k.lines, [["Theme", "Under the sea"], ["Floats", "24"]]);
  assert.equal(k.lastSeasonYear, null);
  assert.equal(k.checkedText, "Tue, Dec 1, 2026");
  const later = kreweCardInfo(d, row, "2028");
  assert.equal(later.lastSeasonYear, 2027);
  assert.deepEqual(later.lines, [["Theme", "Under the sea (2027)"], ["Floats", "24 in 2027"]]);
  assert.equal(kreweCardInfo(d, row, "2026"), null, "a card from a later season is not shown early");
  assert.equal(kreweCardInfo(frozen, row, "2027"), null);
});

test("placesInfo: this season only, sorted, offers in words", () => {
  const d = withSubmitted();
  const p = placesInfo(d, row, "2027");
  assert.equal(p.year, 2027);
  assert.equal(p.items[0].offers, "Open during the parade, Restroom for customers");
  assert.equal(placesInfo(d, row, "2028"), null, "a place goes stale after its season");
  assert.equal(placesInfo(d, { id: "neptune" }, "2027"), null);
});

const config = { name: "Mardi Gras Mambo", origin: "https://example.test", timeZone: "America/Chicago" };

test("fixView: the krewe and business forms ask for their fields and a link that is needed", () => {
  const k = fixView({ row, config, form: "krewe-card" });
  assert.match(k, /<h1>Your krewe&#39;s card<\/h1>/);
  for (const n of ["theme", "signatureThrow", "floats", "join"]) assert.match(k, new RegExp(`name="${n}"`));
  assert.match(k, /name="source"[^>]*required/);
  assert.doesNotMatch(k, /name="kind"/);
  assert.match(k, />Send the card<\/button>/);
  const p = fixView({ row, config, form: "open-place", draft: { offers: ["food"], name: "<b>" }, errors: { offers: "Tick at least one." } });
  assert.match(p, /<legend>What you offer on parade day<\/legend>/);
  assert.match(p, /value="food" checked/);
  assert.match(p, /value="&lt;b&gt;"/);
  assert.match(p, /Tick at least one\./);
  assert.match(fixView({ row, config, form: "open-place", status: "sent" }), /checks the link before anything is added/);
  assert.match(fixView({ row, config, form: "krewe-card", status: "saved" }), /Your message is saved on this phone/);
  const queued = fixView({ row, config, draft: { kind: "krewe-card", text: "Theme: x" } });
  assert.match(queued, /<option value="krewe-card" selected>A card from the krewe<\/option>/, "a queued card reopened in the report form keeps its kind");
  assert.doesNotMatch(fixView({ row, config }), /krewe-card/);
});
