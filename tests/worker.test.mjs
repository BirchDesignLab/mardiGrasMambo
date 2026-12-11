import { test } from "node:test";
import assert from "node:assert/strict";
import { handleReport } from "../worker/src/handle.mjs";
import worker from "../worker/src/index.mjs";
import rules from "../worker/src/rules.json" with { type: "json" };
import { memoryStore, d1Store } from "../worker/src/store.mjs";

const ORIGIN = "https://parade.example.test";
const EM = String.fromCharCode(0x2014);
const NOW = Date.UTC(2027, 0, 2, 15, 0, 0);
const GOOD = { parade: "os-night", kind: "route", text: "The turn is wrong.", source: "https://example.org/a", trap: "", token: "tok" };
const TS_OK = () => Response.json({ success: true, action: "report", hostname: "parade.example.test" });

// Fakes record every call. `github` and `turnstile` are the answers the fake fetch gives.
function rig({ env = {}, github = () => new Response("{}", { status: 201 }), turnstile = TS_OK, limited = false, store = {} } = {}) {
  const calls = { fetch: [], limit: [], get: [], put: [] };
  const fakeFetch = async (url, init) => {
    calls.fetch.push({ url: String(url), init });
    if (String(url).startsWith("https://api.github.com/")) return github(init);
    if (String(url).startsWith("https://challenges.cloudflare.com/")) return turnstile(init);
    throw new Error("unexpected " + url);
  };
  const fullEnv = {
    ALLOWED_ORIGIN: ORIGIN, INBOX_REPO: "owner/inbox", DAILY_CAP: "50", TURNSTILE_HOSTNAMES: "parade.example.test,other.example.test",
    GITHUB_TOKEN: "ghp_faketoken",
    SENDER_LIMIT: { limit: async (o) => { calls.limit.push(o); return { success: !limited }; } },
    COUNTS: { get: async (k) => { calls.get.push(k); return store[k] ?? null; }, put: async (k, v, o) => { calls.put.push({ k, v, o }); store[k] = v; } },
    ...env,
  };
  const run = (req) => handleReport(req, fullEnv, { fetch: fakeFetch, now: () => NOW });
  return { calls, run, store };
}

function post(body, { origin = ORIGIN, type = "application/json", ip = "203.0.113.9", method = "POST" } = {}) {
  const headers = new Headers();
  if (origin !== null) headers.set("origin", origin);
  if (type !== null) headers.set("content-type", type);
  headers.set("cf-connecting-ip", ip);
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://worker.example.test/", { method, headers, body: method === "POST" ? text : undefined });
}
const json = (r) => r.json();

test("1. OPTIONS answers 204 with CORS for the allowed origin only; other methods get 405", async () => {
  const { run, calls } = rig();
  const r = await run(post("", { method: "OPTIONS" }));
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  assert.match(r.headers.get("access-control-allow-methods"), /POST/);
  assert.match(r.headers.get("access-control-allow-headers"), /content-type/i);
  const g = await run(post("", { method: "GET" }));
  assert.equal(g.status, 405);
  assert.equal(g.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(calls.limit.length, 0);
});

test("2. a wrong origin is refused before the limiter; wrong type, big or bad body too", async () => {
  const { run, calls } = rig();
  for (const origin of ["https://evil.example.test", null]) {
    const r = await run(post(GOOD, { origin }));
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  }
  assert.equal(calls.limit.length, 0);
  assert.equal(calls.fetch.length, 0);
  assert.equal((await run(post(GOOD, { type: "text/plain" }))).status, 415);
  assert.equal((await run(post(GOOD, { type: null }))).status, 415);
  assert.equal((await run(post("x".repeat(8193)))).status, 413);
  assert.equal((await run(post("{not json"))).status, 400);
  assert.equal((await run(post("[1]"))).status, 400);
  assert.equal(calls.limit.length, 0);
});

test("2. the size limit counts bytes, not characters", async () => {
  const { run } = rig();
  const r = await run(post(JSON.stringify({ ...GOOD, text: "é".repeat(4200) })));
  assert.equal(r.status, 413);
});

test("3. invalid reports give 400 with the sentences", async () => {
  const { run, calls } = rig();
  const r = await run(post({ ...GOOD, text: "", source: "http://x.test" }));
  assert.equal(r.status, 400);
  const out = await json(r);
  assert.equal(out.error, "invalid");
  assert.deepEqual(Object.keys(out.errors).sort(), ["source", "text"]);
  assert.equal(calls.limit.length, 0);
});

test("4. a trapped report files nothing and still answers 200", async () => {
  const { run, calls } = rig();
  const r = await run(post({ ...GOOD, trap: "http://spam.test" }));
  assert.equal(r.status, 200);
  assert.deepEqual(await json(r), { ok: true });
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.limit.length, 0);
  assert.equal(calls.put.length, 0);
});

test("5. the sender limit uses the connecting address as its key; over it gives 429 busy", async () => {
  const { run, calls } = rig({ limited: true });
  const r = await run(post(GOOD));
  assert.equal(r.status, 429);
  assert.deepEqual(await json(r), { ok: false, error: "busy" });
  assert.deepEqual(calls.limit, [{ key: "203.0.113.9" }]);
  assert.equal(calls.fetch.length, 0);
});

test("6. the bot check is skipped without the secret", async () => {
  const { run, calls } = rig();
  assert.equal((await run(post(GOOD))).status, 201);
  assert.ok(!calls.fetch.some((c) => c.url.includes("challenges.cloudflare.com")));
});

test("6. with the secret: missing token is 403 check; a good token passes", async () => {
  const { run, calls } = rig({ env: { TURNSTILE_SECRET: "sek" } });
  const noToken = { ...GOOD };
  delete noToken.token;
  const r = await run(post(noToken));
  assert.equal(r.status, 403);
  assert.deepEqual(await json(r), { ok: false, error: "check" });
  assert.equal(calls.fetch.length, 0);
  const ok = await run(post(GOOD));
  assert.equal(ok.status, 201);
  const call = calls.fetch.find((c) => c.url === "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.ok(call);
  assert.equal(call.init.method, "POST");
  assert.ok(call.init.signal, "has a time limit");
  const sent = String(call.init.body);
  assert.match(sent, /sek/);
  assert.match(sent, /tok/);
  assert.ok(!sent.includes("203.0.113.9"), "the sender's address is not sent");
});

test("6. with the secret: wrong action, wrong hostname, success false, unreachable, bad status", async () => {
  const answers = {
    action: () => Response.json({ success: true, action: "login", hostname: "parade.example.test" }),
    hostname: () => Response.json({ success: true, action: "report", hostname: "evil.example.test" }),
    success: () => Response.json({ success: false, action: "report", hostname: "parade.example.test" }),
    unreachable: () => { throw new Error("down"); },
    notjson: () => new Response("<html>", { status: 200 }),
    status: () => new Response("{}", { status: 500 }),
  };
  for (const [name, turnstile] of Object.entries(answers)) {
    const { run, calls } = rig({ env: { TURNSTILE_SECRET: "sek" }, turnstile });
    const r = await run(post(GOOD));
    assert.equal(r.status, 403, name);
    assert.equal((await json(r)).error, "check", name);
    assert.ok(!calls.fetch.some((c) => c.url.includes("github")), name);
    assert.equal(calls.put.length, 0, name);
  }
});

test("7. the daily cap counts per UTC day with a two day expiry, and refuses at the limit", async () => {
  const { run, calls } = rig();
  await run(post(GOOD));
  assert.deepEqual(calls.get, ["count:2027-01-02"]);
  assert.equal(calls.put[0].k, "count:2027-01-02");
  assert.equal(String(calls.put[0].v), "1");
  assert.equal(calls.put[0].o.expirationTtl, 172800);
  const full = rig({ env: { DAILY_CAP: "2" }, store: { "count:2027-01-02": "2" } });
  const r = await full.run(post(GOOD));
  assert.equal(r.status, 429);
  assert.equal((await json(r)).error, "busy");
  assert.equal(full.calls.fetch.length, 0);
  assert.equal(full.calls.put.length, 0);
  const under = rig({ env: { DAILY_CAP: "2" }, store: { "count:2027-01-02": "1" } });
  assert.equal((await under.run(post(GOOD))).status, 201);
  assert.equal(String(under.store["count:2027-01-02"]), "2");
  const dflt = rig({ env: { DAILY_CAP: undefined }, store: { "count:2027-01-02": "50" } });
  assert.equal((await dflt.run(post(GOOD))).status, 429);
});

test("8. the issue request: address, token, headers, title, labels", async () => {
  const { run, calls } = rig();
  const r = await run(post(GOOD));
  assert.equal(r.status, 201);
  assert.deepEqual(await json(r), { ok: true });
  const c = calls.fetch.find((x) => x.url.startsWith("https://api.github.com/"));
  assert.equal(c.url, "https://api.github.com/repos/owner/inbox/issues");
  assert.equal(c.init.method, "POST");
  const h = new Headers(c.init.headers);
  assert.equal(h.get("authorization"), "Bearer ghp_faketoken");
  assert.ok(h.get("user-agent"));
  assert.equal(h.get("accept"), "application/vnd.github+json");
  const body = JSON.parse(c.init.body);
  assert.equal(body.title, "os-night: The route");
  assert.deepEqual(body.labels, ["report"]);
  assert.match(body.body, /os-night/);
  assert.match(body.body, /The turn is wrong\./);
  assert.match(body.body, /https:\/\/example\.org\/a/);
});

test("8. a mention, a markdown link and a run of tildes stay inside one unbroken fence", async () => {
  const { run, calls } = rig();
  const text = "@someone [click](https://evil.test) ~~~~~~ \n~~~~\n# heading";
  await run(post({ ...GOOD, text }));
  const body = JSON.parse(calls.fetch.find((x) => x.url.includes("github")).init.body).body;
  const lines = body.split("\n");
  const fences = lines.filter((l) => /^~{4}$/.test(l));
  assert.equal(fences.length, 2, "exactly one opening and one closing fence");
  assert.ok(!/~{3,}/.test(body.replace(/^~{4}$/gm, "")), "no run of three tildes left inside");
  const open = lines.indexOf("~~~~");
  const close = lines.lastIndexOf("~~~~");
  const inside = lines.slice(open + 1, close).join("\n");
  assert.match(inside, /@someone/);
  assert.match(inside, /\[click\]\(https:\/\/evil\.test\)/);
  const outside = lines.slice(0, open).concat(lines.slice(close + 1)).join("\n");
  assert.ok(!outside.includes("@someone") && !outside.includes("evil.test"));
});

test("8. nothing about the sender reaches the issue or the bot check", async () => {
  const { run, calls } = rig({ env: { TURNSTILE_SECRET: "sek" } });
  const req = post(GOOD, { ip: "198.51.100.77" });
  req.headers.set("user-agent", "SecretAgent/9");
  await run(req);
  assert.ok(calls.fetch.length >= 2);
  for (const c of calls.fetch) {
    const all = JSON.stringify([c.url, [...new Headers(c.init.headers)], String(c.init.body)]);
    assert.ok(!all.includes("198.51.100.77"));
    assert.ok(!all.includes("SecretAgent"));
  }
  assert.deepEqual(calls.limit, [{ key: "198.51.100.77" }]);
  assert.ok(!JSON.stringify(calls.put).includes("198.51.100.77"));
  assert.ok(!JSON.stringify(calls.get).includes("198.51.100.77"));
});

test("8. a failing repository gives 502 upstream and the count is not given back", async () => {
  const bad = [() => new Response("{}", { status: 500 }), () => new Response("{}", { status: 200 }), () => { throw new Error("down"); }];
  for (const github of bad) {
    const { run, calls } = rig({ github });
    const r = await run(post(GOOD));
    assert.equal(r.status, 502);
    assert.deepEqual(await json(r), { ok: false, error: "upstream" });
    assert.equal(calls.put.length, 1, "counted once, not undone");
  }
});

test("9. nothing is logged", async () => {
  const seen = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(orig)) console[k] = (...a) => seen.push(a);
  try {
    const { run } = rig({ github: () => { throw new Error("down"); } });
    await run(post(GOOD));
    await run(post("{bad"));
  } finally {
    Object.assign(console, orig);
  }
  assert.deepEqual(seen, []);
});

test("every answer is JSON with CORS for the allowed origin only, and has no em dash", async () => {
  const { run } = rig({ limited: true });
  for (const req of [post(GOOD), post(GOOD, { origin: "https://x.test" }), post("{bad"), post({ ...GOOD, text: "" })]) {
    const r = await run(req);
    assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
    assert.match(r.headers.get("content-type"), /application\/json/);
    assert.ok(!(await r.text()).includes(EM));
  }
});

test("index.mjs hands the request and the global fetch to handleReport", async () => {
  const r = await worker.fetch(post("", { method: "GET" }), { ALLOWED_ORIGIN: ORIGIN });
  assert.equal(r.status, 405);
});

test("a daily cap of 0 pauses intake", async () => {
  const paused = rig({ env: { DAILY_CAP: "0" } });
  const res = await paused.run(post(GOOD));
  assert.equal(res.status, 429);
  assert.equal(paused.calls.fetch.length, 0);
});

// /health is for scripts: no Origin needed, nothing about the request comes back.
function healthDb({ fail = false } = {}) {
  const sql = [];
  return { sql, prepare: (q) => ({ bind: () => ({ all: async () => { sql.push(q); if (fail) throw new Error("db down"); return { results: [{ ok: 1 }] }; } }) }) };
}
const health = (path, env, init) => worker.fetch(new Request("https://api.example.test" + path, init), env);

test("GET /health pings the database and answers 200 with the commit, uncached, without an Origin", async () => {
  const db = healthDb();
  const r = await health("/health", { DB: db, COMMIT: "abc123" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(r.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(await r.json(), { ok: true, commit: "abc123" });
  assert.deepEqual(db.sql, ["SELECT 1"]);
});

test("/health gives commit null when COMMIT is empty or unset", async () => {
  for (const COMMIT of ["", undefined]) {
    const r = await health("/health", { DB: healthDb(), COMMIT });
    assert.deepEqual(await r.json(), { ok: true, commit: null });
  }
});

test("/health is 503 { ok: false } with no database or when the ping throws, still uncached", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const env of [{ COMMIT: "abc123" }, { DB: healthDb({ fail: true }), COMMIT: "abc123" }]) {
    const r = await health("/health", env);
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.deepEqual(await r.json(), { ok: false });
  }
});

test("a failed /health ping is logged with console.error, and the error stays out of the response", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const r = await health("/health", { DB: healthDb({ fail: true }), COMMIT: "abc123" });
  assert.equal(r.status, 503);
  assert.doesNotMatch(await r.text(), /db down/);
  assert.equal(logged.mock.callCount(), 1);
  assert.match(logged.mock.calls[0].arguments.map(String).join(" "), /db down/);
});

test("/health with no database is 503 without trying a ping and without an error log", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const r = await health("/health", { COMMIT: "abc123" });
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false });
  assert.equal(logged.mock.callCount(), 0);
});

test("POST /health is 405, and /health/ behaves as /health", async () => {
  const db = healthDb();
  const post405 = await health("/health", { DB: db }, { method: "POST", body: "{}" });
  assert.equal(post405.status, 405);
  assert.equal(post405.headers.get("cache-control"), "no-store");
  assert.deepEqual(db.sql, []);
  const slash = await health("/health/", { DB: db, COMMIT: "c1" });
  assert.equal(slash.status, 200);
  assert.deepEqual(await slash.json(), { ok: true, commit: "c1" });
});

test("both stores have ping()", async () => {
  assert.equal(await memoryStore().ping(), true);
  const db = healthDb();
  assert.equal(await d1Store(db).ping(), true);
  assert.deepEqual(db.sql, ["SELECT 1"]);
});

test("the worker bundles the rules: a series in them is known to the live route, one that is not is refused", async () => {
  const [id] = Object.keys(rules.events);
  const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) };
  const env = { ALLOWED_ORIGIN: ORIGIN, DB: db };
  const get = (parade) => worker.fetch(new Request(`https://api.example.test/sightings?parade=${parade}`, { headers: { origin: ORIGIN } }), env);
  assert.equal((await get(id)).status, 200);
  assert.equal((await get("nobody")).status, 400);
});
