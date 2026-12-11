import { test } from "node:test";
import assert from "node:assert/strict";
import { checkData } from "../lib/check-data.mjs";
import { mutateLikeTheBot } from "../scripts/ci/data-change-check.mjs";
import { frozenData } from "./fixtures/data.mjs";

const entries = (data) => data.parades.map((p) => [p.id, p.years["2027"]]);

test("the bot-like change confirms one reported date, adds one, and moves every checked date", () => {
  const before = frozenData();
  const after = mutateLikeTheBot(before);
  const was = new Map(entries(before));
  const changed = entries(after).filter(([id, e]) => JSON.stringify(e) !== JSON.stringify(was.get(id)));
  assert.equal(changed.length, entries(before).filter(([, e]) => e).length + 1, "every 2027 entry moves, plus the one added");

  const confirmed = after.parades.filter((p) => p.years["2027"]?.sources.includes("ci-fixture-city"));
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].region, "ms-coast");
  assert.equal(was.get(confirmed[0].id).status, "reported");
  assert.deepEqual({ ...confirmed[0].years["2027"] }, { ...was.get(confirmed[0].id), status: "confirmed", sources: ["ci-fixture-city"], checked: "2026-12-17" });
  assert.deepEqual(after.sources["ci-fixture-city"], { name: "Fixture city page", kind: "city", url: "https://example.test/city" });

  const added = after.parades.filter((p) => p.years["2027"]?.sources.includes("ci-fixture-news"));
  assert.equal(added.length, 1);
  assert.equal(was.get(added[0].id), undefined);
  assert.deepEqual(added[0].years["2027"], { date: added[0].years["2027"].date, time: null, status: "reported", sources: ["ci-fixture-news"], checked: "2026-12-17" });
  assert.equal(after.sources["ci-fixture-news"].kind, "news");

  for (const [id, e] of entries(after)) if (e && !e.sources.some((s) => s.startsWith("ci-fixture"))) {
    assert.equal(e.checked, "2026-12-17", id);
    assert.deepEqual({ ...e, checked: null }, { ...was.get(id), checked: null }, id);
  }
});

test("the bot-like change leaves its input alone and the checker finds nothing", () => {
  const before = frozenData();
  const snapshot = JSON.stringify(before);
  const after = mutateLikeTheBot(before);
  assert.equal(JSON.stringify(before), snapshot);
  assert.deepEqual(checkData(after), []);
});
