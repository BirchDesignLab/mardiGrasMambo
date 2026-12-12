import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";
import worker from "../worker/src/index.mjs";
import { CAPS } from "../lib/live.mjs";

const ORIGIN = "https://parade.example.test";
const HOST = "https://worker.example.test";
const NOW = Date.UTC(2027, 1, 7, 18, 0); // noon on 2027-02-07 in Chicago
const DAY = "2027-02-07";
const GOOD = { event: "os-night", kind: "route", text: "The turn is wrong.", source: "https://example.org/a" };
const TS_OK = () => Response.json({ success: true, action: "report", hostname: "parade.example.test" });

// The outside world is off limits unless a test turns it on: a call to fetch fails the test.
function rig({ env = {}, store = memoryStore(), outside = null } = {}) {
  const limits = [];
  const logged = [];
  const fetched = [];
  const limiter = { limit: async ({ key }) => (limits.push(key), { success: !env.limited }) };
  const full = { ALLOWED_ORIGIN: ORIGIN, TURNSTILE_HOSTNAMES: "parade.example.test,other.example.test", SENDER_LIMIT: limiter, ...env };
  const handler = makeHandler({ storeFor: () => store, cache: null, rules: { timeZone: "America/Chicago" }, now: () => NOW, log: (l) => logged.push(l) });
  const send = async (request) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      fetched.push({ url: String(url), init });
      if (!outside) throw new Error(`unexpected outside call to ${url}`);
      return outside(url, init);
    };
    try {
      return await handler(request, full, { waitUntil() {} });
    } finally {
      globalThis.fetch = real;
    }
  };
  return { store, limits, logged, fetched, env: full, send };
}

const post = (body, { path = "/v1/report", origin = ORIGIN, ip = "203.0.113.9" } = {}) => {
  const headers = { "content-type": "application/json", "cf-connecting-ip": ip };
  if (origin) headers.origin = origin;
  return new Request(`${HOST}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
};
const errorOf = async (res) => (await res.json()).error;

test("a correction is 201 and stored with an id, the event, kind, words, link and the time", async () => {
  const r = rig();
  const res = await r.send(post({ ...GOOD, trap: "" }));
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const [row, ...rest] = await r.store.reports();
  assert.equal(rest.length, 0);
  assert.match(row.id, /^[0-9a-f]{32}$/);
  assert.deepEqual({ ...row, id: null }, { id: null, event: "os-night", kind: "route", text: "The turn is wrong.", source: "https://example.org/a", received: NOW });
  assert.deepEqual(r.limits, ["203.0.113.9"], "the limiter is keyed by the sender's address, used nowhere else");
  assert.equal(r.fetched.length, 0);
  assert.doesNotMatch(JSON.stringify([row, r.logged]), /203\.0\.113/);
});

test("a link is optional on a correction, and stored as empty", async () => {
  const r = rig();
  assert.equal((await r.send(post({ event: "os-night", kind: "other", text: "Something." }))).status, 201);
  assert.equal((await r.store.reports())[0].source, "");
});

test("a submission is kept apart by its kind and needs its link", async () => {
  const r = rig();
  const bad = await r.send(post({ event: "os-night", kind: "krewe-card", text: "Theme: x" }));
  assert.equal(bad.status, 400);
  const body = await bad.json();
  assert.equal(body.error, "invalid");
  assert.match(body.errors.source, /link is needed/);
  assert.equal((await r.store.reports()).length, 0);
  const ok = await r.send(post({ event: "os-night", kind: "open-place", text: "Name: x", source: "https://example.org/k" }));
  assert.equal(ok.status, 201);
  assert.equal((await r.store.reports())[0].kind, "open-place");
});

test("a filled trap says ok and stores, counts and asks for nothing", async () => {
  const r = rig({ env: { TURNSTILE_SECRET: "s" } });
  const res = await r.send(post({ ...GOOD, trap: "gotcha" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal((await r.store.reports()).length, 0);
  assert.deepEqual(await r.store.counts(DAY), []);
  assert.equal(r.limits.length, 0);
  assert.equal(r.fetched.length, 0);
});

test("the day's cap is the corrections cap: the one after it is busy and is not stored", async () => {
  const r = rig();
  for (let i = 0; i < CAPS.report.day; i++) await r.store.bump(DAY, "", "report");
  const res = await r.send(post(GOOD));
  assert.equal(res.status, 429);
  assert.equal(await errorOf(res), "busy");
  assert.equal((await r.store.reports()).length, 0);
  const fresh = rig();
  for (let i = 0; i < CAPS.report.day; i++) assert.equal((await fresh.send(post(GOOD))).status, 201);
  assert.equal(await errorOf(await fresh.send(post(GOOD))), "busy", "the 51st of the day");
  assert.equal((await fresh.store.reports()).length, CAPS.report.day);
  assert.deepEqual(await fresh.store.counts(DAY), [{ scope: "", kind: "report", n: CAPS.report.day + 1 }]);
});

test("a sender over the limit is busy, and with no limiter bound the route rests rather than run uncapped", async () => {
  const r = rig({ env: { limited: true } });
  assert.equal(await errorOf(await r.send(post(GOOD))), "busy");
  assert.deepEqual(await r.store.counts(DAY), [], "a limited sender does not use up the day");
  const bare = rig({ env: { SENDER_LIMIT: undefined } });
  assert.equal(await errorOf(await bare.send(post(GOOD))), "resting");
});

test("the bot check is asked for only when a secret is set; without one nothing goes outside", async () => {
  const none = rig();
  assert.equal((await none.send(post({ ...GOOD, token: "tok" }))).status, 201);
  assert.equal(none.fetched.length, 0);

  const missing = rig({ env: { TURNSTILE_SECRET: "s" }, outside: TS_OK });
  assert.equal(await errorOf(await missing.send(post(GOOD))), "check");
  assert.equal(missing.fetched.length, 0, "no token, nothing to ask");

  const ok = rig({ env: { TURNSTILE_SECRET: "s" }, outside: TS_OK });
  assert.equal((await ok.send(post({ ...GOOD, token: "tok" }))).status, 201);
  assert.equal(ok.fetched.length, 1);
  assert.equal(ok.fetched[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.deepEqual(JSON.parse(ok.fetched[0].init.body), { secret: "s", response: "tok" });

  for (const answer of [
    () => Response.json({ success: false }),
    () => Response.json({ success: true, action: "other", hostname: "parade.example.test" }),
    () => Response.json({ success: true, action: "report", hostname: "elsewhere.example.test" }),
    () => new Response("{}", { status: 500 }),
    () => { throw new Error("offline"); },
  ]) {
    const bad = rig({ env: { TURNSTILE_SECRET: "s" }, outside: answer });
    const res = await bad.send(post({ ...GOOD, token: "tok" }));
    assert.equal(res.status, 403);
    assert.equal(await errorOf(res), "check");
    assert.equal((await bad.store.reports()).length, 0);
  }
});

test("a field the call does not declare is unknown-field; a bad value is invalid; neither stores", async () => {
  const r = rig();
  const extra = await r.send(post({ ...GOOD, parade: "os-night" }));
  assert.equal(extra.status, 400);
  assert.equal(await errorOf(extra), "unknown-field");
  const bad = await r.send(post({ ...GOOD, kind: "nope" }));
  assert.equal(await errorOf(bad), "invalid");
  assert.equal(await errorOf(await r.send(post({ ...GOOD, text: "" }))), "invalid");
  assert.equal((await r.store.reports()).length, 0);
  const raw = (body, type = "application/json") => new Request(`${HOST}/v1/report`, { method: "POST", headers: { origin: ORIGIN, "content-type": type }, body });
  assert.equal(await errorOf(await r.send(raw("{"))), "json");
  assert.equal(await errorOf(await r.send(raw("[]"))), "json");
  assert.equal(await errorOf(await r.send(raw("{}", "text/plain"))), "type");
  assert.equal(await errorOf(await r.send(raw(JSON.stringify({ ...GOOD, text: "x".repeat(9000) })))), "size");
});

test("the origin must be the allowed one", async () => {
  const r = rig();
  assert.equal(await errorOf(await r.send(post(GOOD, { origin: "https://evil.example.test" }))), "origin");
  assert.equal(await errorOf(await r.send(post(GOOD, { origin: null }))), "origin");
  assert.equal(await errorOf(await rig({ env: { ALLOWED_ORIGIN: undefined } }).send(post(GOOD))), "origin");
  assert.equal((await r.store.reports()).length, 0);
});

test("no store bound, or a store that fails, is resting and the failure is logged without the words", async () => {
  assert.equal(await errorOf(await rig({ store: null }).send(post(GOOD))), "resting");
  const down = new Proxy({}, { get: () => async () => { throw new Error("the store is resting for 203.0.113.9"); } });
  const r = rig({ store: down });
  const res = await r.send(post(GOOD));
  assert.equal(res.status, 503);
  assert.equal(await errorOf(res), "resting");
  assert.equal(r.logged.length, 1);
  assert.equal(r.logged[0].route, "/v1/report");
  assert.doesNotMatch(JSON.stringify(r.logged), /turn is wrong/);
});

test("a limiter that throws or rejects is resting, logged once, and stores nothing", async () => {
  for (const limit of [() => { throw new Error("limiter down"); }, async () => { throw new Error("limiter down"); }]) {
    const r = rig({ env: { SENDER_LIMIT: { limit } } });
    const res = await r.send(post(GOOD));
    assert.equal(res.status, 503);
    assert.equal(await errorOf(res), "resting");
    assert.equal(r.logged.length, 1);
    assert.equal(r.logged[0].route, "/v1/report");
    assert.deepEqual(await r.store.counts(DAY), []);
  }
});

test("the old paths are gone: the worker answers route for /report, / and the rest", async () => {
  const env = { ALLOWED_ORIGIN: ORIGIN };
  for (const [path, method] of [["/report", "POST"], ["/", "POST"], ["/", "GET"], ["/report", "OPTIONS"], ["/health", "GET"], ["/sighting", "POST"], ["/sightings", "GET"], ["/parking", "POST"], ["/admin/me", "GET"]]) {
    const res = await worker.fetch(new Request(`${HOST}${path}`, { method, headers: { origin: ORIGIN, "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(GOOD) : undefined }), env, {});
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.equal(await errorOf(res), "route", `${method} ${path}`);
  }
});

test("the worker takes a correction at /v1/report and rests when no database is bound", async () => {
  const res = await worker.fetch(post(GOOD), { ALLOWED_ORIGIN: ORIGIN, SENDER_LIMIT: { limit: async () => ({ success: true }) } }, {});
  assert.equal(res.status, 503);
  assert.equal(await errorOf(res), "resting");
});

test("a submission and a correction both land at /v1/report, each under its own kind; a submission without its link is refused", async () => {
  const r = rig();
  assert.equal((await r.send(post({ event: "gcca", kind: "krewe-card", text: "Theme: Under the sea", source: "https://example.org/k" }))).status, 201);
  assert.equal((await r.send(post({ event: "gcca", kind: "route", text: "The turn is wrong." }))).status, 201);
  assert.equal((await r.send(post({ event: "gcca", kind: "open-place", text: "Name: A shop", source: "" }))).status, 400);
  assert.deepEqual((await r.store.reports()).map((x) => x.kind).sort(), ["krewe-card", "route"]);
  assert.equal(r.fetched.length, 0);
});
