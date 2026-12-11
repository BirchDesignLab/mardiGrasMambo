import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepRouteVersion, routeChangeLedger } from "../lib/route-history.mjs";

const base = join(tmpdir(), `mambo-history-${process.pid}`);
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;

const line = (year, coordinates = [[-89.1, 30.2], [-89.0, 30.3]]) => ({
  type: "Feature",
  properties: { group: "made-up", town: "Nowhere", year, review: "unreviewed" },
  geometry: { type: "LineString", coordinates },
});
const text = (feature) => JSON.stringify(feature, null, 2) + "\n";

// A folder holding data/routes/made-up.geojson with the given line, or none.
function root(current) {
  const dir = join(base, `t${++n}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "data", "routes"), { recursive: true });
  if (current) writeFileSync(join(dir, "data", "routes", "made-up.geojson"), text(current));
  return dir;
}
const historyDir = (dir) => join(dir, "data", "routes", "history");
const kept = (dir) => (existsSync(historyDir(dir)) ? readdirSync(historyDir(dir)) : []);

test("a newer season's different line moves the old one under history, named by the old year", () => {
  const dir = root(line(2026));
  const at = keepRouteVersion(dir, "made-up", line(2027, [[-89.1, 30.2], [-89.05, 30.25], [-89.0, 30.3]]));
  assert.deepEqual(kept(dir), ["made-up.2026.geojson"]);
  assert.equal(at, join(historyDir(dir), "made-up.2026.geojson"));
  assert.equal(readFileSync(at, "utf8"), text(line(2026)));
  // The current file is the caller's to write.
  assert.equal(readFileSync(join(dir, "data", "routes", "made-up.geojson"), "utf8"), text(line(2026)));
});

test("the same season overwrites with no history", () => {
  const dir = root(line(2026));
  assert.equal(keepRouteVersion(dir, "made-up", line(2026, [[-89.1, 30.2], [-89.05, 30.25], [-89.0, 30.3]])), null);
  assert.deepEqual(kept(dir), []);
  assert.equal(existsSync(historyDir(dir)), false);
});

test("nothing is written when the newer season's line is the same line", () => {
  const dir = root(line(2026));
  assert.equal(keepRouteVersion(dir, "made-up", line(2027)), null);
  assert.equal(existsSync(historyDir(dir)), false);
});

test("an older season's line never replaces a newer one into history", () => {
  const dir = root(line(2027));
  assert.equal(keepRouteVersion(dir, "made-up", line(2026, [[-89.1, 30.2], [-89.0, 30.4]])), null);
  assert.equal(existsSync(historyDir(dir)), false);
});

test("a group with no line yet has nothing to keep", () => {
  const dir = root(null);
  assert.equal(keepRouteVersion(dir, "made-up", line(2027)), null);
  assert.equal(existsSync(historyDir(dir)), false);
});

test("an existing history file refuses, and is left as it was", () => {
  const dir = root(line(2026));
  mkdirSync(historyDir(dir), { recursive: true });
  writeFileSync(join(historyDir(dir), "made-up.2026.geojson"), "earlier\n");
  assert.throws(() => keepRouteVersion(dir, "made-up", line(2027, [[-89.1, 30.2], [-89.0, 30.4]])), /made-up\.2026\.geojson already exists/);
  assert.equal(readFileSync(join(historyDir(dir), "made-up.2026.geojson"), "utf8"), "earlier\n");
});

test("an existing history file does not refuse a write that keeps nothing", () => {
  const dir = root(line(2026));
  mkdirSync(historyDir(dir), { recursive: true });
  writeFileSync(join(historyDir(dir), "made-up.2026.geojson"), "earlier\n");
  assert.equal(keepRouteVersion(dir, "made-up", line(2026, [[-89.1, 30.2], [-89.0, 30.4]])), null);
  assert.equal(keepRouteVersion(dir, "made-up", line(2027)), null);
});

test("a group name that is not a file name is refused", () => {
  const dir = root(line(2026));
  assert.throws(() => keepRouteVersion(dir, "../made-up", line(2027)), /not a route group/);
});

test("a kept line appends one group ledger line for the new season, from the old line to the new", () => {
  const dir = root(line(2026));
  const old = { ...line(2026), properties: { ...line(2026).properties, defHash: "aaa" } };
  const next = { ...line(2027, [[-89.1, 30.2], [-89.0, 30.4]]), properties: { ...line(2027).properties, defHash: "bbb" } };
  const at = routeChangeLedger(dir, "made-up", old.properties, next.properties, ["src-one"], "2027-01-05T10:00:00Z");
  assert.equal(at, join(dir, "data", "ledger", "2027.jsonl"));
  const lines = readFileSync(at, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines, [{ at: "2027-01-05T10:00:00Z", kind: "group", id: "made-up", field: "line", from: { year: 2026, defHash: "aaa" }, to: { year: 2027, defHash: "bbb" }, sources: ["src-one"], by: "trace-routes" }]);
});

test("trace-routes writes the ledger line when it keeps a line", () => {
  const src = readFileSync(new URL("../scripts/trace-routes.mjs", import.meta.url), "utf8");
  assert.match(src, /routeChangeLedger\(/);
});

test("preview-routes reads seasons only through occurrences", () => {
  const src = readFileSync(new URL("../scripts/preview-routes.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\.seasons\b/);
  assert.match(src, /routeFor\(/);
});
