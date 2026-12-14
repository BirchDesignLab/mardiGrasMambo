import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { BROWSER_LIBS, planBuild } from "../lib/build-site.mjs";
import { checkDist } from "../lib/check-dist.mjs";
import { flat } from "../lib/data-files.mjs";
import { appendOnlyProblems } from "../lib/ids-ledger.mjs";
import { parseHash, paradeHash } from "../lib/links.mjs";
import { regionChoice } from "../lib/regions.mjs";
import { addId, edition, model, series } from "./fixtures/build.mjs";

const appeared = "2026-11-23";
const old = { kind: "series", id: "old", appeared };
const problem = "series old (in the ledger since 2026-11-23) was removed or rewritten";

test("without visibility information every ledger series needs a page", () => {
  const files = new Map([["index.html", ""], ["p/p1/index.html", ""]]);
  const ids = model().ids.concat({ ...old, resolves: "p1" }, { ...old, id: "retired" });
  const check = () => checkDist({ files, config: edition(), ids }).map((p) => p.problem);
  assert.deepEqual(check(), ["series old has no page at /p/old/", "series retired has no page at /p/retired/"]);
  files.set("p/old/index.html", "");
  files.set("p/retired/index.html", "");
  assert.deepEqual(check(), []);
});

for (const enabled of [false, true]) {
  test(`ledger pages follow the built events flag (${enabled}) for current, former and retired series`, () => {
    const m = model({
      edition: edition({ kinds: ["parade", "talk"] }),
      events: [
        series({ was: ["old"] }),
        series({ id: "retired", retired: { since: "2028", note: "Ended.", sources: ["org"], checked: appeared } }),
        series({ id: "talk", kind: "talk", was: ["earlier"] }),
        series({ id: "civil", calendar: "civil" }),
      ],
    });
    addId(m, old);
    addId(m, { ...old, id: "first", resolves: "p1" });
    addId(m, { ...old, id: "earlier" });
    addId(m, { ...old, id: "older", resolves: "talk" });
    const files = new Map([["index.html", ""], ["build.json", JSON.stringify({ flags: { events: enabled } })]]);
    const check = () => checkDist({ files, config: m.edition, ids: m.ids, events: flat(m).events }).map((p) => p.problem);
    const required = ["first", "old", "p1", "retired"];
    if (enabled) required.push("civil", "earlier", "older", "talk");
    assert.deepEqual(check(), required.sort().map((id) => `series ${id} has no page at /p/${id}/`));
    for (const id of required) files.set(`p/${id}/index.html`, "");
    assert.deepEqual(check(), []);
  });
}

function build() {
  const m = model({ events: [series({ was: ["old"] }), series({ id: "hidden", calendar: "civil", was: ["earlier"] })] });
  addId(m, old);
  addId(m, { ...old, id: "first", resolves: "p1" });
  addId(m, { ...old, id: "older", resolves: "hidden" });
  addId(m, { ...old, kind: "group", id: "group", resolves: "p1" });
  return planBuild({
    siteFiles: { "index.html": "<title>{{name}}</title>", "app.css": "", "app.mjs": "", "sw.js": "", "manifest.webmanifest": "{}", "icon.svg": "" },
    libFiles: Object.fromEntries(BROWSER_LIBS.map((name) => [name, ""])),
    model: { ...flat(m), ids: m.ids }, edition: m.edition, routeFeatures: {}, flags: { events: false },
    builtIso: "2026-11-23T12:00:00.000Z",
  }).files;
}

test("former ids from was and the ledger get permanent redirects and script-free fallback pages", () => {
  const files = build();
  for (const id of ["old", "first"]) {
    const html = files.get(`p/${id}/index.html`);
    assert.ok(html?.includes('<link rel="canonical" href="https://example.test/p/p1/">'), id);
    assert.ok(html.includes('<meta http-equiv="refresh" content="0; url=/p/p1/">'));
    assert.ok(html.includes('<a href="/p/p1/">This parade moved to a new address</a>'));
    assert.doesNotMatch(html, /<script/i);
  }
  assert.deepEqual(files.get("_redirects").trim().split("\n").sort(), ["/p/first/ /p/p1/ 301", "/p/old/ /p/p1/ 301"]);
  for (const id of ["earlier", "older", "group"]) assert.ok(!files.has(`p/${id}/index.html`));
});

test("the region list points former ids to visible series and keeps the region index intact", () => {
  const { index, former } = JSON.parse(build().get("data/regions.json"));
  assert.deepEqual(index, { p1: "r" });
  assert.deepEqual(former, { first: "p1", old: "p1" });
});

test("render replaces a former hash before choosing the region and keeps the spot or sighting", () => {
  const app = readFileSync(new URL("../site/app.mjs", import.meta.url), "utf8");
  assert.match(app, /state.former = list.former/);
  const start = app.indexOf("function render() {");
  const beforeLoad = app.slice(start, app.indexOf("if (choice) noteChoice", start));
  const state = JSON.parse(build().get("data/regions.json"));
  for (const [id, tail] of [["old", ""], ["old", "/at/30.40,-88.91"], ["first", "/seen/front/1.20/29999999"], ["p1", ""]]) {
    const calls = [];
    const result = runInNewContext(`${beforeLoad}return { route, choice }; } render()`, {
      state, location: { hash: paradeHash(id) + tail }, history: { replaceState: (...args) => calls.push(args) },
      parseHash, paradeHash, regionChoice, readSaved: () => "home", REGION_KEY: "region",
      readyKey: null, pickedSlug: null, quietInvite() {},
    });
    assert.deepEqual(calls, id === "p1" ? [] : [[null, "", "#/p/p1" + tail]]);
    assert.deepEqual(result.route, parseHash("#/p/p1" + tail));
    assert.deepEqual(result.choice, { id: "r", via: "link" });
  }
});

for (const [change, current] of [
  ["deleting an entry", []],
  ["changing the id", [{ ...old, id: "other" }]],
  ["changing the kind", [{ ...old, kind: "group" }]],
  ["changing the appeared date", [{ ...old, appeared: "2026-11-24" }]],
  ["adding any other field", [{ ...old, note: "extra" }]],
]) {
  test(`the ledger rejects ${change}`, () => {
    assert.deepEqual(appendOnlyProblems([old], current), [problem]);
  });
}

test("the ledger allows adding resolves, but not changing or removing it", () => {
  const resolved = { ...old, resolves: "p1" };
  assert.deepEqual(appendOnlyProblems([old], [resolved]), []);
  assert.deepEqual(appendOnlyProblems([resolved], [{ ...resolved, resolves: "p2" }]), [problem]);
  assert.deepEqual(appendOnlyProblems([resolved], [old]), [problem]);
});

test("the ledger allows adding gone, but not changing or removing it", () => {
  const notice = { ...old, kind: "notice" };
  const gone = { ...notice, gone: "2026-12-01" };
  assert.deepEqual(appendOnlyProblems([notice], [gone]), []);
  assert.equal(appendOnlyProblems([gone], [{ ...gone, gone: "2026-12-02" }]).length, 1);
  assert.equal(appendOnlyProblems([gone], [notice]).length, 1);
});

test("new entries can sort before old ones, even with the same id in another kind", () => {
  assert.deepEqual(appendOnlyProblems([old], [{ ...old, kind: "group" }, old]), []);
});

test("the current ledger is append-only against itself", () => {
  const { ids } = JSON.parse(readFileSync(new URL("../data/ids.json", import.meta.url), "utf8"));
  assert.deepEqual(appendOnlyProblems(ids, ids), []);
});
