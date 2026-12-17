import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { privacyLine } from "../lib/wire.mjs";

const dir = mkdtempSync(join(tmpdir(), "weather-"));
after(() => rmSync(dir, { recursive: true, force: true }));
cpSync("lib", join(dir, "lib"), { recursive: true });
for (const name of ["weather.mjs", "status.mjs"]) cpSync("site/" + name, join(dir, name));
const { attach } = await import(pathToFileURL(join(dir, "weather.mjs")));
const { fetchStatuses } = await import(pathToFileURL(join(dir, "status.mjs")));
const date = "2027-02-06";
const row = { id: "p", key: "p@" + date, date, time: "18:30", timeText: "6:30 pm", routeGroup: "g", rolling: true };
const entry = { fetchedAt: Date.now() - 4 * 3600000, timeWord: "the published time", startTime: date + "T18:00:00-06:00", rainChance: 40 };

function setup(t) {
  const slot = { hidden: true, innerHTML: "", insertAdjacentHTML(_, html) { this.innerHTML += html; } };
  let saved, calls = 0, body = { region: "r", date, statuses: {} };
  const ctx = { data: { events: [{ id: "p", usualTime: "18:30" }] }, app: { querySelector: () => slot, querySelectorAll: () => [slot] }, region: "r", today: "2027-02-05",
    config: { live: "https://api.example", timeZone: "America/Chicago" },
    routes: { g: { geometry: { type: "LineString", coordinates: [[-89, 30], [-90, 31]] } } },
    load: () => saved, save: (key, value) => { assert.equal(key, "weather"); saved = value; } };
  t.mock.method(globalThis, "fetch", async () => { calls++; return body ? Response.json(body) : null; });
  return { ctx, slot, calls: () => calls, forecast() { body.weather = { source: "National Weather Service", at: { [row.key]: entry } }; }, down() { body = null; } };
}

test("outside the week, no roll time or no signal and no saved entry stays hidden", async t => {
  const r = setup(t);
  for (const today of ["2027-01-29", "2027-02-07"]) await attach({ ...r.ctx, today }, row);
  await attach(r.ctx, { ...row, time: null });
  assert.equal(r.calls(), 0);
  r.down();
  await attach(r.ctx, row);
  assert.equal(r.slot.hidden, true);
});

test("the point link, forecast and saved age share one fact row", async t => {
  const r = setup(t);
  await attach(r.ctx, row);
  assert.match(r.slot.innerHTML, /No forecast yet\./);
  assert.match(r.slot.innerHTML, /forecast.weather.gov.*30.000.*-89.000.*Check the National Weather Service/);
  r.forecast();
  await attach(r.ctx, row);
  assert.match(r.slot.innerHTML, /40% chance of rain. National Weather Service, fetched/);
  r.down();
  r.slot.innerHTML = "";
  await attach(r.ctx, row);
  assert.match(r.slot.innerHTML, /4 hours ago/);
});

test("a historical time is labeled and a stale hour is never relabeled", async t => {
  const r = setup(t);
  r.forecast();
  await attach(r.ctx, { ...row, time: "20:30", timeText: "8:30 pm" });
  assert.match(r.slot.innerHTML, /No forecast yet/);
  entry.timeWord = "the time it historically rolled";
  try {
    await attach(r.ctx, { ...row, time: null, historicTimeText: "6:30 pm" });
    assert.match(r.slot.innerHTML, /6:30 pm \(the time it historically rolled\)/);
  } finally {
    entry.timeWord = "the published time";
  }
});

test("Today consumes the existing status read", async t => {
  const r = setup(t);
  r.forecast();
  await fetchStatuses({ live: r.ctx.config.live, date, region: "r" });
  await attach({ ...r.ctx, today: date }, [row]);
  assert.equal(r.calls(), 1);
  assert.match(r.slot.innerHTML, /National Weather Service, fetched/);
});

test("About keeps the original privacy line byte for byte", () => {
  assert.equal(createHash("sha256").update(privacyLine()).digest("hex"), "a11363e152bad95bb3542c6d9617dd37ddfd11f5ade4a0f58c5f155c4450f802");
});
