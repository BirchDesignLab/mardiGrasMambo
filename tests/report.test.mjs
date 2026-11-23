import { test } from "node:test";
import assert from "node:assert/strict";
import { REPORT_KINDS, LIMITS, validateReport, addToQueue, removeFromQueue, sendOutcome, sameReport } from "../lib/report.mjs";

const good = { parade: "os-night", kind: "route", text: "  The turn is wrong.  ", source: "", trap: "", token: "t" };

test("kinds and limits", () => {
  assert.deepEqual(REPORT_KINDS.map((k) => k.id), ["date-time", "route", "parking", "cancelled", "other"]);
  assert.deepEqual(REPORT_KINDS.map((k) => k.label), ["The date or time", "The route", "Closures, bus or parking", "It is cancelled or moved", "Something else"]);
  assert.deepEqual(LIMITS, { text: 600, source: 300, queue: 5, body: 8192 });
});

test("a good report", () => {
  const r = validateReport(good);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.report, { parade: "os-night", kind: "route", text: "The turn is wrong.", source: "", trapped: false, token: "t" });
});

test("parade and kind", () => {
  for (const parade of ["", "Bad", "a_b", "x".repeat(41), 5, undefined]) {
    const r = validateReport({ ...good, parade });
    assert.equal(r.ok, false, String(parade));
    assert.ok(r.errors.parade);
  }
  assert.equal(validateReport({ ...good, parade: "x".repeat(40) }).ok, true);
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
  const mk = (i) => ({ parade: "a", kind: "other", text: String(i), source: "", token: "secret" });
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

test("sameReport: parade, kind, text and source decide; token and trap do not", () => {
  const a = { parade: "p", kind: "route", text: "t", source: "" };
  assert.equal(sameReport(a, { ...a, token: "x", trapped: true }), true);
  for (const k of ["parade", "kind", "text", "source"]) assert.equal(sameReport(a, { ...a, [k]: "other" }), false, k);
});
