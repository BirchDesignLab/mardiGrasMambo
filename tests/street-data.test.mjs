import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streetQuery, parseStreets, fetchStreets } from "../lib/street-data.mjs";

const BOX = [30.38, -88.86, 30.44, -88.76];

const CANNED = {
  elements: [
    {
      type: "way",
      id: 11,
      nodes: [1, 2, 3],
      geometry: [
        { lat: 30.4, lon: -88.8 },
        { lat: 30.41, lon: -88.8 },
        { lat: 30.42, lon: -88.8 },
      ],
      tags: { highway: "residential", name: "Porter Avenue", oneway: "yes" },
    },
    { type: "node", id: 99, lat: 30.4, lon: -88.8 },
    { type: "way", id: 12, nodes: [3, 4], geometry: [{ lat: 30.42, lon: -88.8 }, { lat: 30.43, lon: -88.8 }], tags: { highway: "primary" } },
  ],
};

const okResponse = (body = CANNED) => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
const badResponse = (status) => ({ ok: false, status, text: async () => "", json: async () => ({}) });

function harness() {
  const cacheDir = mkdtempSync(join(tmpdir(), "street-data-"));
  let clock = 1_000_000;
  const sleeps = [];
  return {
    cacheDir,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    sleeps,
    tick: (ms) => (clock += ms),
    done: () => rmSync(cacheDir, { recursive: true, force: true }),
  };
}

test("streetQuery asks for highway ways by name inside the box with geometry", () => {
  const q = streetQuery(["Porter Avenue", "Washington Avenue"], BOX);
  assert.match(q, /\[out:json\]/);
  assert.ok(q.includes('way["highway"]["name"="Porter Avenue"](30.38,-88.86,30.44,-88.76);'));
  assert.ok(q.includes('way["highway"]["name"="Washington Avenue"](30.38,-88.86,30.44,-88.76);'));
  assert.match(q, /out geom;/);
});

test("streetQuery escapes quotes and backslashes in a name", () => {
  const bs = String.fromCharCode(92);
  const q = streetQuery([`Bob "The Rd" ${bs} Way`], BOX);
  assert.ok(q.includes(`["name"="Bob ${bs}"The Rd${bs}" ${bs}${bs} Way"]`));
  assert.equal(q.split('["name"="').length, 2);
});

test("parseStreets turns Overpass JSON into the way list", () => {
  const ways = parseStreets(CANNED);
  assert.equal(ways.length, 2);
  assert.deepEqual(ways[0], {
    id: 11,
    name: "Porter Avenue",
    nodes: [1, 2, 3],
    geometry: [[-88.8, 30.4], [-88.8, 30.41], [-88.8, 30.42]],
  });
  assert.equal(ways[1].name, "");
  assert.deepEqual(parseStreets({}), []);
});

test("a cache hit makes no request", async () => {
  const h = harness();
  try {
    let calls = 0;
    const fetchFn = async () => (calls++, okResponse());
    const opts = { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep };
    const first = await fetchStreets(["Porter Avenue"], BOX, opts);
    const second = await fetchStreets(["Porter Avenue"], BOX, opts);
    assert.equal(calls, 1);
    assert.deepEqual(second, first);
    assert.equal(readdirSync(h.cacheDir).length, 1);
  } finally {
    h.done();
  }
});

test("the request is one POST to the Overpass service with the query", async () => {
  const h = harness();
  try {
    const seen = [];
    const fetchFn = async (url, init) => (seen.push({ url, init }), okResponse());
    await fetchStreets(["Porter Avenue"], BOX, { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "https://overpass-api.de/api/interpreter");
    assert.equal(seen[0].init.method, "POST");
    assert.ok(String(seen[0].init.body).includes(encodeURIComponent(streetQuery(["Porter Avenue"], BOX))));
    assert.ok(seen[0].init.signal);
    assert.match(seen[0].init.headers["user-agent"], /\S/);
  } finally {
    h.done();
  }
});

test("two failed tries then success returns the data, with a growing wait", async () => {
  const h = harness();
  try {
    const answers = [badResponse(504), badResponse(429), okResponse()];
    let calls = 0;
    const fetchFn = async () => answers[calls++];
    const ways = await fetchStreets(["Porter Avenue"], BOX, { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep });
    assert.equal(calls, 3);
    assert.equal(ways.length, 2);
    const waits = h.sleeps.filter((ms) => ms > 0);
    assert.ok(waits.length >= 2);
    assert.ok(waits.at(-1) > waits[0]);
  } finally {
    h.done();
  }
});

test("a timeout (aborted request) is retried", async () => {
  const h = harness();
  try {
    let calls = 0;
    const fetchFn = async () => {
      calls++;
      if (calls === 1) throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
      return okResponse();
    };
    await fetchStreets(["Porter Avenue"], BOX, { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep });
    assert.equal(calls, 2);
  } finally {
    h.done();
  }
});

test("three failures throw with the status and cache nothing", async () => {
  const h = harness();
  try {
    let calls = 0;
    const fetchFn = async () => (calls++, badResponse(503));
    await assert.rejects(
      fetchStreets(["Porter Avenue"], BOX, { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep }),
      /503/,
    );
    assert.equal(calls, 3);
    assert.equal(readdirSync(h.cacheDir).length, 0);
  } finally {
    h.done();
  }
});

test("a 200 with a server error remark is retried and never cached", async () => {
  const h = harness();
  try {
    let calls = 0;
    const remarkBody = { elements: [], remark: "runtime error: Query timed out in \"query\" at line 3 after 61 seconds." };
    const fetchFn = async () => (calls++, calls < 3 ? okResponse(remarkBody) : okResponse());
    const ways = await fetchStreets(["Porter Avenue"], BOX, { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep });
    assert.equal(calls, 3);
    assert.ok(ways.length > 0);
    assert.equal(readdirSync(h.cacheDir).length, 1);

    const h2 = harness();
    try {
      const failing = async () => okResponse(remarkBody);
      await assert.rejects(
        fetchStreets(["Porter Avenue"], BOX, { fetchFn: failing, cacheDir: h2.cacheDir, now: h2.now, sleep: h2.sleep }),
        /timed out/,
      );
      assert.equal(readdirSync(h2.cacheDir).length, 0);
    } finally {
      h2.done();
    }
  } finally {
    h.done();
  }
});

test("requests are spaced at least 1.5 seconds apart", async () => {
  const h = harness();
  try {
    const times = [];
    const fetchFn = async () => (times.push(h.now()), okResponse());
    const opts = { fetchFn, cacheDir: h.cacheDir, now: h.now, sleep: h.sleep };
    await fetchStreets(["Porter Avenue"], BOX, opts);
    h.tick(100);
    await fetchStreets(["Washington Avenue"], BOX, opts);
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= 1500, `gap was ${times[1] - times[0]} ms`);
    assert.ok(h.sleeps.some((ms) => ms > 0 && ms <= 1500));
  } finally {
    h.done();
  }
});

test("routeStreetNames lists each street once, and defHash tracks the definition", async () => {
  const { routeStreetNames, defHash } = await import("../lib/street-data.mjs");
  const def = {
    town: "X",
    start: { street: "A St", cross: "B St" },
    legs: [{ along: "A St", to: "C St" }, { along: "C St", point: [-88.8, 30.4] }],
  };
  assert.deepEqual(routeStreetNames(def).sort(), ["A St", "B St", "C St"]);
  assert.equal(defHash(def), defHash(JSON.parse(JSON.stringify({ legs: def.legs, start: def.start, town: "X" }))));
  assert.notEqual(defHash(def), defHash({ ...def, town: "Y" }));
});
