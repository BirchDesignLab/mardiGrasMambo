import { test } from "node:test";
import assert from "node:assert/strict";
import { checkData } from "../lib/check-data.mjs";
import { readModel } from "../lib/data-files.mjs";
import { slotDate, writtenRuns } from "../lib/occurrences.mjs";
import { ledgerText } from "../lib/runs-edit.mjs";
import { mutateLikeTheBot } from "../scripts/ci/data-change-check.mjs";
import { MODEL_ROOT } from "./fixtures/model.mjs";
import { idsOf } from "./fixtures/build.mjs";

const AT = "2026-12-17T12:00:00Z";
const CHECKED = "2026-12-17";
const eventsOf = (m) => Object.values(m.regions).flatMap((r) => r.events);
// The frozen model, with an ids ledger that holds every id it has (its folder has no ids.json).
const frozen = () => {
  const m = readModel(MODEL_ROOT);
  m.ids = idsOf(m);
  return m;
};
const runs2027 = (m) => new Map(eventsOf(m).map((s) => [s.id, writtenRuns(s, "2027")]));

test("the bot-like change confirms one reported Coast run, adds one on its slot date, and moves every other checked date", () => {
  const before = frozen();
  const { model: after, lines } = mutateLikeTheBot(before, AT);
  const was = runs2027(before);
  const now = runs2027(after);
  const changed = [...now].filter(([id, r]) => JSON.stringify(r) !== JSON.stringify(was.get(id)));
  assert.equal(changed.length, [...was.values()].filter((r) => r.length).length + 1, "every 2027 run moves, plus the one added");

  const coast = after.regions["ms-coast"];
  assert.deepEqual(coast.sources["ci-fixture-city"], { name: "Fixture city page", kind: "city", url: "https://example.test/city", publisher: "ci-fixture" });
  assert.deepEqual(after.publishers["ci-fixture"], { name: "Fixture publisher", url: "https://example.test" });
  for (const [kind, id] of [["publisher", "ci-fixture"], ["source", "ci-fixture-city"], ["source", "ci-fixture-news"]]) {
    assert.ok(after.ids.some((e) => e.kind === kind && e.id === id), `${kind} ${id} in the ids ledger`);
  }

  const confirmed = coast.events.filter((s) => now.get(s.id)[0]?.sources.includes("ci-fixture-city"));
  assert.equal(confirmed.length, 1);
  const [old] = was.get(confirmed[0].id);
  assert.equal(old.evidence, "reported");
  assert.deepEqual(now.get(confirmed[0].id), [{ ...old, evidence: "confirmed", sources: ["ci-fixture-city"], checked: CHECKED }]);

  const added = coast.events.filter((s) => now.get(s.id)[0]?.sources.includes("ci-fixture-news"));
  assert.equal(added.length, 1);
  assert.deepEqual(was.get(added[0].id), []);
  assert.deepEqual(now.get(added[0].id), [{ date: slotDate(added[0], "2027"), time: null, evidence: "reported", sources: ["ci-fixture-news"], checked: CHECKED }]);

  for (const [id, r] of now) if (r.length && !r[0].sources.some((s) => s.startsWith("ci-fixture"))) {
    assert.ok(r.every((x) => x.checked === CHECKED), id);
    assert.deepEqual(r.map((x) => ({ ...x, checked: null })), was.get(id).map((x) => ({ ...x, checked: null })), id);
  }

  // The ledger holds the two real changes only; moved checked dates leave no line.
  assert.deepEqual([...new Set(lines.map((l) => l.id))].sort(), [confirmed[0].id, added[0].id].sort());
  assert.ok(lines.every((l) => l.at === AT && l.by === "data-change-check"));
});

test("the bot-like change leaves its input alone and the checker finds nothing, ledger included", () => {
  const before = frozen();
  const snapshot = JSON.stringify(before);
  const { model: after, lines } = mutateLikeTheBot(before, AT);
  assert.equal(JSON.stringify(before), snapshot);
  assert.deepEqual(checkData(after, { seasonLedgers: { 2027: ledgerText(lines) } }), []);
});

// The scripts that write routes onto events load: every module they import exists (the old layout-keeping writer is gone).
test("the route-writing scripts import only modules that exist", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  for (const script of ["scripts/routes-from-blocks.mjs", "scripts/routes-from-maps.mjs"]) {
    const url = new URL(`../${script}`, import.meta.url);
    const specs = [...readFileSync(url, "utf8").matchAll(/^import [^;]*? from "(\.[^"]+)";/gms)].map((m) => m[1]);
    assert.ok(specs.length > 0, script);
    for (const s of specs) assert.ok(existsSync(new URL(s, url)), `${script} imports ${s}, which does not exist`);
  }
});
