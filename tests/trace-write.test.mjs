// What trace-routes does with a traced line (lib/trace-write.mjs), and that preview-routes still runs on the
// model as it is. These replace two tests that read the scripts' source text.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeTracedRoute } from "../lib/trace-write.mjs";
import { defHash } from "../lib/street-data.mjs";

const base = join(tmpdir(), `mambo-trace-write-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const root = () => {
  const dir = join(base, `t${++n}`);
  mkdirSync(join(dir, "data", "routes"), { recursive: true });
  return dir;
};
const file = (dir) => join(dir, "data", "routes", "made-up.geojson");
const def = (year, extra = {}) => ({ town: "Nowhere", year, review: "unreviewed", ...extra });
const line = (second) => ({ coordinates: [[-89.1, 30.2], second], lengthMiles: 1.234, legs: [{ street: "Main", lengthMiles: 1.234 }] });
const BOXED = { streets: ["Elm"], reviewed: false };

test("a re-trace of an unchanged definition keeps boxedIn, and writes no history", () => {
  const dir = root();
  const d = def(2026);
  writeFileSync(file(dir), JSON.stringify({ type: "Feature", properties: { group: "made-up", year: 2026, defHash: defHash(d), boxedIn: BOXED }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } }));
  const { feature, kept } = writeTracedRoute({ root: dir, group: "made-up", def: d, line: line([-89.0, 30.3]), now: "2027-01-05T10:00:00Z" });
  assert.equal(kept, null);
  assert.deepEqual(feature.properties.boxedIn, BOXED);
  assert.deepEqual(JSON.parse(readFileSync(file(dir), "utf8")).properties.boxedIn, BOXED, "the written file carries it");
  assert.equal(existsSync(join(dir, "data", "routes", "history")), false);
});

test("a changed definition drops boxedIn: it is for the old line", () => {
  const dir = root();
  writeFileSync(file(dir), JSON.stringify({ type: "Feature", properties: { group: "made-up", year: 2026, defHash: "old", boxedIn: BOXED }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } }));
  const { feature } = writeTracedRoute({ root: dir, group: "made-up", def: def(2026, { note: "now different" }), line: line([-89.0, 30.3]), now: "2027-01-05T10:00:00Z" });
  assert.equal(feature.properties.boxedIn, undefined);
});

test("a newer season's different line is kept under history and noted once in that season's ledger", () => {
  const dir = root();
  writeFileSync(file(dir), JSON.stringify({ type: "Feature", properties: { group: "made-up", year: 2026, defHash: "aaa" }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } }));
  const { kept, earlier } = writeTracedRoute({ root: dir, group: "made-up", def: def(2027, { "read from": ["src-one"] }), line: line([-89.0, 30.3]), now: "2027-01-05T10:00:00Z" });
  assert.equal(kept, join(dir, "data", "routes", "history", "made-up.2026.geojson"));
  assert.equal(earlier.year, 2026);
  assert.equal(JSON.parse(readFileSync(file(dir), "utf8")).properties.year, 2027);
  const ledger = join(dir, "data", "ledger");
  const lines = readdirSync(ledger).flatMap((f) => readFileSync(join(ledger, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].kind, lines[0].id, lines[0].by, lines[0].sources], ["group", "made-up", "trace-routes", ["src-one"]]);
});

test("preview-routes runs on the model as it is and draws every route file", () => {
  const repo = fileURLToPath(new URL("../", import.meta.url));
  const said = execFileSync(process.execPath, [join(repo, "scripts", "preview-routes.mjs")], { cwd: repo, encoding: "utf8" });
  const files = readdirSync(join(repo, "data", "routes")).filter((f) => f.endsWith(".geojson")).length;
  assert.match(said, new RegExp(`wrote out/route-preview.html with ${files} routes`));
});
