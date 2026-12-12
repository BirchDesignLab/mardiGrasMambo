import { test } from "node:test";
import assert from "node:assert/strict";
import { reply, readJson, failReply, corsHeaders } from "../worker/src/v1/http.mjs";

const ENV = { ALLOWED_ORIGIN: "https://parade.example.test" };
const post = (body, headers = { "content-type": "application/json" }) =>
  new Request("https://worker.example.test/v1/x", { method: "POST", headers, body });

test("readJson: a missing or other content type is a type error", async () => {
  assert.deepEqual(await readJson(post("{}", {}), 100), { error: "type" });
  assert.deepEqual(await readJson(post("{}", { "content-type": "text/plain" }), 100), { error: "type" });
  assert.deepEqual(await readJson(post("{}", { "content-type": "application/jsonx" }), 100), { error: "type" });
});

test("readJson: json with a charset suffix is accepted", async () => {
  const out = await readJson(post('{"a":1}', { "content-type": "Application/JSON; charset=utf-8" }), 100);
  assert.deepEqual(out, { input: { a: 1 } });
});

test("readJson: a declared length over the max is a size error before the body is read", async () => {
  const request = post("{}", { "content-type": "application/json", "content-length": "101" });
  request.text = async () => assert.fail("body must not be read");
  assert.deepEqual(await readJson(request, 100), { error: "size" });
});

test("readJson: a lying content-length cannot hide a body over the max", async () => {
  const request = post(JSON.stringify({ a: "x".repeat(200) }), { "content-type": "application/json", "content-length": "5" });
  assert.deepEqual(await readJson(request, 100), { error: "size" });
});

test("readJson: size counts bytes, not characters", async () => {
  const body = JSON.stringify({ a: "\u00e9".repeat(30) });
  assert.ok(body.length <= 40 && new TextEncoder().encode(body).length > 40);
  assert.deepEqual(await readJson(post(body), 40), { error: "size" });
  assert.deepEqual((await readJson(post(body), 200)).input.a.length, 30);
});

test("readJson: a body exactly at the max is accepted", async () => {
  const body = '{"a":"bb"}';
  assert.deepEqual(await readJson(post(body), body.length), { input: { a: "bb" } });
});

test("readJson: null, arrays, scalars and bad JSON are json errors", async () => {
  for (const body of ["null", "[]", "[1]", "1", '"s"', "true", "{", "", "not json"]) {
    assert.deepEqual(await readJson(post(body), 100), { error: "json" }, body);
  }
});

test("readJson: a good object comes back as input", async () => {
  assert.deepEqual(await readJson(post('{"a":[1],"b":{"c":2}}'), 100), { input: { a: [1], b: { c: 2 } } });
});

test("reply: 204 has no body and no content type, with CORS and no-store", async () => {
  const res = reply(ENV, 204, { ignored: true });
  assert.equal(res.status, 204);
  assert.equal(await res.text(), "");
  assert.equal(res.headers.get("content-type"), null);
  assert.equal(res.headers.get("access-control-allow-origin"), ENV.ALLOWED_ORIGIN);
  assert.equal(res.headers.get("vary"), "Origin");
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("reply: bytes pass through untouched with no JSON content type", async () => {
  const bytes = new Uint8Array([0, 1, 2, 255]);
  const res = reply(ENV, 200, bytes, { "content-type": "image/jpeg" });
  assert.equal(res.status, 200);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), bytes);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
});

test("reply: other bodies are JSON, and extra headers can replace no-store", async () => {
  const res = reply(ENV, 201, { ok: true }, { "cache-control": "public, max-age=60" });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.equal(res.headers.get("cache-control"), "public, max-age=60");
});

test("corsHeaders: an unset origin is empty, not undefined", () => {
  assert.equal(corsHeaders({})["access-control-allow-origin"], "");
});

test("failReply: carries the wire status and body", async () => {
  const res = failReply(ENV, "size");
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, "size");
});
