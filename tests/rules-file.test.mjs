import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RULES_FILE, readRouteFiles, rulesStale, rulesText, updateRules, writeRules } from "../lib/rules-file.mjs";
import { buildWorkerRules } from "../lib/worker-data.mjs";
import { withRuns, writtenRuns } from "../lib/occurrences.mjs";

const LINE = { properties: { lengthMiles: 2.31 }, geometry: { type: "LineString", coordinates: [[-89, 30.3], [-88.5, 30.5]] } };
const run = (date) => ({ date, time: null, evidence: "confirmed", sources: ["src"], checked: "2026-12-01" });
const DATA = {
  edition: { timeZone: "America/Chicago" },
  events: [{
    id: "a", was: [], kind: "parade", calendar: "carnival", name: "a", slot: { type: "offset", days: -3 }, usualTime: "14:00",
    route: { group: "g" }, retired: null, seasons: { 2027: { runs: [run("2027-02-06")] } },
  }],
};

function scratch({ routes = { g: LINE } } = {}) {
  const root = mkdtempSync(join(tmpdir(), "mambo-rules-"));
  if (routes) {
    mkdirSync(join(root, "data", "routes"), { recursive: true });
    for (const [name, line] of Object.entries(routes)) writeFileSync(join(root, "data", "routes", `${name}.geojson`), JSON.stringify(line));
    writeFileSync(join(root, "data", "routes", "notes.txt"), "not a route");
  }
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("readRouteFiles reads each data/routes/*.geojson by its name, and none when the folder is missing", () => {
  const { root, done } = scratch();
  try {
    assert.deepEqual(readRouteFiles(root), { g: LINE });
  } finally {
    done();
  }
  const bare = scratch({ routes: null });
  try {
    assert.deepEqual(readRouteFiles(bare.root), {});
  } finally {
    bare.done();
  }
});

test("rulesText is the worker's rules for the data and the checkout's routes, two-space JSON with a final newline", () => {
  const { root, done } = scratch();
  try {
    assert.equal(rulesText(root, DATA), `${JSON.stringify(buildWorkerRules(DATA, { g: LINE }), null, 2)}\n`);
  } finally {
    done();
  }
});

test("rulesStale: a missing or different file is stale; the same text with CRLF line ends is not", () => {
  const { root, done } = scratch();
  try {
    const text = rulesText(root, DATA);
    assert.equal(rulesStale(root, text), true, "missing");
    writeRules(root, text);
    assert.equal(readFileSync(join(root, RULES_FILE), "utf8"), text);
    assert.equal(rulesStale(root, text), false);
    writeFileSync(join(root, RULES_FILE), text.split("\n").join("\r\n"));
    assert.equal(rulesStale(root, text), false, "line ends do not count");
    writeFileSync(join(root, RULES_FILE), text.replace("America", "Amerika"));
    assert.equal(rulesStale(root, text), true);
  } finally {
    done();
  }
});

test("updateRules writes the file only when it changed, and says whether it did", () => {
  const { root, done } = scratch();
  try {
    assert.equal(updateRules(root, DATA), true);
    const first = readFileSync(join(root, RULES_FILE), "utf8");
    assert.equal(first, rulesText(root, DATA));
    assert.equal(updateRules(root, DATA), false);
    const moved = structuredClone(DATA);
    moved.events[0] = withRuns(moved.events[0], "2027", [{ ...writtenRuns(moved.events[0], "2027")[0], date: "2027-02-13" }]);
    assert.equal(updateRules(root, moved), true);
    assert.notEqual(readFileSync(join(root, RULES_FILE), "utf8"), first);
  } finally {
    done();
  }
});

test("the three scripts that change the data rebuild the rules through this module", () => {
  for (const script of ["scripts/add-run.mjs", "scripts/season-data-pr.mjs", "scripts/admin/pull-status.mjs", "scripts/build-worker-data.mjs"]) {
    const text = readFileSync(new URL(`../${script}`, import.meta.url), "utf8");
    assert.match(text, /lib\/rules-file\.mjs"/, script);
    assert.doesNotMatch(text, /buildWorkerRules|\.geojson/, script);
  }
});
