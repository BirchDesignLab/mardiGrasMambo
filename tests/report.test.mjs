import assert from "node:assert/strict";
import { test, after } from "node:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REPORT_KINDS, LIMITS, validateReport, addToQueue, removeFromQueue, sendOutcome, sameReport, queueFrom } from "../lib/report.mjs";
import { validate } from "../lib/wire.mjs";

// site/report.mjs imports "./lib/...", the layout of dist/, so it is run from a copy laid out that way.
const dist = mkdtempSync(join(tmpdir(), "report-"));
cpSync(new URL("../lib", import.meta.url), join(dist, "lib"), { recursive: true });
writeFileSync(join(dist, "report.mjs"), readFileSync(new URL("../site/report.mjs", import.meta.url)));
const page = await import(pathToFileURL(join(dist, "report.mjs")).href);
after(() => rmSync(dist, { recursive: true, force: true }));

const good = { event: "os-night", kind: "route", text: "  The turn is wrong.  ", source: "", trap: "", token: "t" };

test("kinds and limits", () => {
  assert.deepEqual(REPORT_KINDS.map((k) => k.id), ["date-time", "route", "parking", "cancelled", "other"]);
  assert.deepEqual(REPORT_KINDS.map((k) => k.label), ["The date or time", "The route", "Closures, bus or parking", "It is cancelled or moved", "Something else"]);
  assert.deepEqual(LIMITS, { text: 600, source: 300, queue: 5, body: 8192 });
});

test("a good report", () => {
  const r = validateReport(good);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.report, { event: "os-night", parade: "os-night", kind: "route", text: "The turn is wrong.", source: "", trapped: false, token: "t" });
});

test("event and kind", () => {
  for (const event of ["", "Bad", "a_b", "x".repeat(41), 5, undefined]) {
    const r = validateReport({ ...good, event });
    assert.equal(r.ok, false, String(event));
    assert.ok(r.errors.event);
  }
  assert.equal(validateReport({ ...good, event: "x".repeat(40) }).ok, true);
  assert.equal(validateReport({ ...good, event: undefined, parade: "os-night" }).report.event, "os-night", "a saved entry from before the rename still reads");
  assert.ok(validateReport({ ...good, kind: "nope" }).errors.kind);
  assert.ok(validateReport({ ...good, kind: undefined }).errors.kind);
});

test("text", () => {
  const r = validateReport({ ...good, text: "   " });
  assert.equal(r.errors.text, "Say what is wrong, in up to 600 characters.");
  assert.ok(validateReport({ ...good, text: "a".repeat(601) }).errors.text);
  assert.ok(validateReport({ ...good, text: 5 }).errors.text);
  assert.equal(validateReport({ ...good, text: "a".repeat(600) }).ok, true);
});

test("source", () => {
  assert.equal(validateReport({ ...good, source: "https://example.org/a" }).report.source, "https://example.org/a");
  assert.equal(validateReport({ ...good, source: undefined }).ok, true);
  for (const source of ["http://example.org", "example.org", "https://", "javascript:alert(1)", "https://" + "a".repeat(300), 5]) {
    const r = validateReport({ ...good, source });
    assert.equal(r.ok, false, String(source));
    assert.equal(r.errors.source, "The link must start with https://");
  }
});

test("trap stays ok but is flagged", () => {
  const r = validateReport({ ...good, trap: "http://spam" });
  assert.equal(r.ok, true);
  assert.equal(r.report.trapped, true);
});

test("token passes through only when a short string", () => {
  assert.equal(validateReport({ ...good, token: "a".repeat(2048) }).report.token, "a".repeat(2048));
  assert.ok(!("token" in validateReport({ ...good, token: "a".repeat(2049) }).report));
  assert.ok(!("token" in validateReport({ ...good, token: 5 }).report));
});

test("other keys are ignored; bad input does not throw", () => {
  const r = validateReport({ ...good, extra: "x", ip: "1.2.3.4" });
  assert.ok(!("extra" in r.report) && !("ip" in r.report));
  for (const bad of [null, undefined, "x", 5, []]) assert.equal(validateReport(bad).ok, false);
});

test("queue helpers", () => {
  const mk = (i) => ({ event: "a", kind: "other", text: String(i), source: "", token: "secret" });
  let q = [];
  const frozen = Object.freeze([]);
  addToQueue(frozen, mk(0));
  for (let i = 0; i < 7; i++) q = addToQueue(q, mk(i));
  assert.equal(q.length, 5);
  assert.deepEqual(q.map((r) => r.text), ["2", "3", "4", "5", "6"]);
  assert.ok(q.every((r) => !("token" in r) && !("trapped" in r)));
  const before = [...q];
  const q2 = removeFromQueue(q, 1);
  assert.deepEqual(q2.map((r) => r.text), ["2", "4", "5", "6"]);
  assert.deepEqual(q, before);
  assert.equal(removeFromQueue(q, 9).length, 5);
});

test("sendOutcome: what an answer from the worker means for the form", () => {
  for (const status of [200, 201, 204, 299]) assert.equal(sendOutcome({ status }), "sent", String(status));
  assert.equal(sendOutcome({ status: 429 }), "busy");
  assert.equal(sendOutcome({ status: 429, error: "check" }), "busy");
  for (const status of [400, 403, 404, 413, 499]) assert.equal(sendOutcome({ status }), "refused", String(status));
  assert.equal(sendOutcome({ status: 400, error: "bad" }), "refused");
  assert.equal(sendOutcome({ status: 403, error: "check" }), "check");
  for (const status of [500, 502, 503, 0, null, undefined]) assert.equal(sendOutcome({ status }), "saved", String(status));
  assert.equal(sendOutcome({ status: 503, error: "check" }), "saved");
  assert.equal(sendOutcome({}), "saved");
});

test("sameReport: event, kind, text and source decide; token and trap do not", () => {
  const a = { event: "p", kind: "route", text: "t", source: "" };
  assert.equal(sameReport(a, { ...a, token: "x", trapped: true }), true);
  for (const k of ["event", "kind", "text", "source"]) assert.equal(sameReport(a, { ...a, [k]: "other" }), false, k);
});

test("queueFrom: an entry saved with parade becomes one with event, and only once", () => {
  const old = [{ parade: "os-night", kind: "route", text: "The turn is wrong.", source: "" }, { event: "gcca", kind: "other", text: "Hi", source: "https://example.org/a" }, { kind: "route" }];
  const first = queueFrom(old);
  assert.deepEqual(first.list, [{ event: "os-night", kind: "route", text: "The turn is wrong.", source: "" }, { event: "gcca", kind: "other", text: "Hi", source: "https://example.org/a" }]);
  assert.equal(first.changed, true);
  const again = queueFrom(JSON.parse(JSON.stringify(first.list)));
  assert.deepEqual(again.list, first.list);
  assert.equal(again.changed, false, "nothing is rewritten the second time");
  for (const bad of [null, undefined, "x", 5, {}]) assert.deepEqual(queueFrom(bad), { list: [], changed: false });
});

// The page: site/report.mjs with a fake phone around it (storage, a backend that keeps what it is sent).
function phone({ flags = { reports: true }, live = "https://api.example.test", saved } = {}) {
  const store = new Map(saved === undefined ? [] : [["t-unsent", JSON.stringify(saved)]]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); return new Response("{}", { status: 200 }); };
  const bar = [];
  const notices = { querySelector: () => null };
  const app = { innerHTML: "", querySelector: () => null };
  const state = { config: { live, storagePrefix: "t-", turnstileSiteKey: null }, on: (n) => flags[n] === true, rows: [{ id: "os-night", name: "Night" }], notRolling: [] };
  page.mount({ app, notices, state, say: () => {}, render: () => {}, addNotice: (html) => bar.push(html) });
  return { store, sent, bar, app };
}

test("the form opens only with the reports flag on and the backend set", () => {
  phone();
  assert.equal(page.open({ id: "os-night" })?.row.id, "os-night");
  assert.equal(page.open({ id: "nope" }), null);
  phone({ flags: {} });
  assert.equal(page.open({ id: "os-night" }), null, "flag off");
  phone({ live: null });
  assert.equal(page.open({ id: "os-night" }), null, "no backend");
  assert.equal(page.enabled(), false);
});

test("a queued report goes to /v1/report with event, never parade, and no trap, token or empty link", async () => {
  const { sent, store, bar } = phone({ saved: [{ parade: "os-night", kind: "route", text: "The turn is wrong.", source: "" }] });
  page.showUnsent();
  assert.equal(bar.length, 1, "the unsent bar shows");
  assert.deepEqual(JSON.parse(store.get("t-unsent")), [{ event: "os-night", kind: "route", text: "The turn is wrong.", source: "" }], "rewritten once, under the edition's prefix");
  await page.sendQueued();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.example.test/v1/report");
  assert.equal(sent[0].init.method, "POST");
  assert.deepEqual(sent[0].body, { event: "os-night", kind: "route", text: "The turn is wrong." });
  assert.equal(validate("report", { body: sent[0].body }).ok, true, "the wire accepts what the page sent");
  assert.equal(store.get("t-unsent"), "[]", "sent, so it leaves the queue");
});

test("the body: a link and a token go when there are some; trap only when the trap was filled", () => {
  const base = { event: "os-night", kind: "other", text: "Hi", source: "https://example.org/a" };
  assert.deepEqual(JSON.parse(page.reportBody(base)), base);
  assert.deepEqual(JSON.parse(page.reportBody({ ...base, trapped: false, token: undefined })), base);
  assert.deepEqual(JSON.parse(page.reportBody({ ...base, trapped: true, token: "one-time" })), { ...base, trap: "1", token: "one-time" });
  assert.equal(JSON.parse(page.reportBody({ ...base, parade: "os-night" })).parade, undefined, "an old field never travels");
});

// Timers held until the test fires them; a real one bounds the wait so a stuck send fails, not hangs.
async function withHeldTimers(run) {
  const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const held = new Map();
  let n = 0;
  globalThis.setTimeout = (fn) => (held.set(++n, fn), n);
  globalThis.clearTimeout = (id) => held.delete(id);
  const fire = () => { for (const [id, fn] of [...held]) { held.delete(id); fn(); } };
  try { return await run(fire, (p) => Promise.race([p, new Promise((_, no) => real.set(() => no(new Error("still waiting after the time limit")), 500))])); }
  finally { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; }
}

// A 400 whose body never arrives, ignoring the abort signal as a stalled stream might.
const stalledRefusal = (seen) => async (url, init) => { seen.push(init.signal); return { status: 400, ok: false, json: () => new Promise(() => {}) }; };

test("a refusal whose body never arrives: the time limit still ends the send and the form is not left busy", async () => {
  const { app } = phone();
  const signals = [];
  globalThis.fetch = stalledRefusal(signals);
  page.open({ id: "os-night" });
  const values = { kind: "route", text: "The turn is wrong.", source: "", website: "" };
  const realFormData = globalThis.FormData;
  globalThis.FormData = class { get(k) { return values[k] ?? null; } getAll() { return []; } };
  const button = { disabled: false };
  const form = { isConnected: true, querySelector: () => button };
  try {
    await withHeldTimers(async (fire, bounded) => {
      const sending = page.submitFix(form);
      await new Promise((ok) => setImmediate(ok));
      assert.equal(page.busy(), true, "busy while it sends");
      fire();
      await bounded(sending);
    });
  } finally { globalThis.FormData = realFormData; }
  assert.equal(page.busy(), false, "busy is reset");
  assert.ok(signals[0]?.aborted, "the request is cancelled");
  assert.match(app.innerHTML, /The report could not be accepted/, "a 4xx with no readable body is a plain refusal");
});

test("a queued send whose refusal body never arrives ends at the time limit", async () => {
  const { store } = phone({ saved: [{ event: "os-night", kind: "route", text: "x", source: "" }] });
  globalThis.fetch = stalledRefusal([]);
  await withHeldTimers(async (fire, bounded) => {
    const sending = page.sendQueued();
    await new Promise((ok) => setImmediate(ok));
    fire();
    await bounded(sending);
  });
  assert.equal(store.get("t-unsent"), "[]", "refused, so it leaves the queue");
});

test("no unsent bar, and nothing sent, while the form is off", async () => {
  const { sent, bar } = phone({ flags: {}, saved: [{ event: "os-night", kind: "route", text: "x", source: "" }] });
  page.showUnsent();
  assert.equal(bar.length, 0);
  await page.sendQueued();
  assert.equal(sent.length, 0);
});
