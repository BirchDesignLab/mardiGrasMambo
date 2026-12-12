import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../worker/src/v1/index.mjs";
import { memoryStore } from "../worker/src/v1/store.mjs";

const HOST = "https://worker.example.test";
const ORIGIN = "https://parade.example.test";

function rig({ store = memoryStore(), env = {} } = {}) {
  const logged = [];
  const handler = makeHandler({ storeFor: () => store, cache: null, rules: {}, now: () => 0, log: (l) => logged.push(l) });
  return { logged, send: () => handler(new Request(`${HOST}/v1/health`), { ALLOWED_ORIGIN: ORIGIN, ...env }, {}) };
}

test("health: ok, the commit from the environment and a database that answers", async () => {
  const res = await rig({ env: { COMMIT: "abc1234" } }).send();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { ok: true, commit: "abc1234", db: true });
});

test("health: the commit is unknown when none is set, or the variable is empty", async () => {
  assert.equal((await (await rig().send()).json()).commit, "unknown");
  assert.equal((await (await rig({ env: { COMMIT: "" } }).send()).json()).commit, "unknown");
});

test("health: a store that throws is 503 with db false, not resting, no-store, and logged once", async () => {
  const store = { ...memoryStore(), ping: async () => { throw new Error("database is gone"); } };
  const r = rig({ store, env: { COMMIT: "abc1234" } });
  const res = await r.send();
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { ok: false, commit: "abc1234", db: false });
  assert.equal(r.logged.length, 1);
  assert.equal(r.logged[0].route, "/v1/health");
});

test("health: no database bound is 503 with db false", async () => {
  const handler = makeHandler({ storeFor: () => null, cache: null, rules: {}, now: () => 0, log: () => {} });
  const res = await handler(new Request(`${HOST}/v1/health`), {}, {});
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { ok: false, commit: "unknown", db: false });
});

test("health answers any caller: no origin check, and a POST is 405", async () => {
  const handler = makeHandler({ storeFor: () => memoryStore(), cache: null, rules: {}, now: () => 0, log: () => {} });
  assert.equal((await handler(new Request(`${HOST}/v1/health`, { headers: { origin: "https://elsewhere.example.test" } }), {}, {})).status, 200);
  assert.equal((await handler(new Request(`${HOST}/v1/health`, { method: "POST" }), {}, {})).status, 405);
});
