import { test } from "node:test";
import assert from "node:assert/strict";
import { readSources } from "../lib/read-sources.mjs";
import { flat } from "../lib/data-files.mjs";
import { model, region, series } from "./fixtures/build.mjs";

const data = flat(model({ regions: [region({ id: "ms-coast" })], events: [series({ id: "neptune", name: "Krewe of Neptune", region: "ms-coast", place: "Biloxi" })] }));
const source = {
  id: "made-up", name: "Made-up list", kind: "news", publisher: "made-up-news", region: "ms-coast", format: "html", url: "https://news.example/list",
  parse: () => [{ name: "Krewe of Neptune", region: "ms-coast", date: "2027-02-06", time: null, place: null, note: null }],
};

test("each reading carries its source's publisher and matches names against the flat model", async () => {
  const [r] = await readSources({ sources: [source], data, aliases: {}, today: "2026-12-20", fetcher: async () => "<html></html>" });
  assert.equal(r.state, "read");
  assert.equal(r.publisher, "made-up-news");
  assert.deepEqual(r.candidates[0].match, { id: "neptune", how: "name" });
});

test("a source not read still says who publishes it", async () => {
  const [r] = await readSources({ sources: [{ ...source, parse: null, why: "Posted as a picture." }], data, aliases: {}, today: "2026-12-20" });
  assert.deepEqual([r.state, r.publisher], ["not read", "made-up-news"]);
});

const timedOut = () => Object.assign(new Error("timed out"), { name: "TimeoutError" });

test("a page that times out is read once more before the source counts as failed", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    if (calls === 1) throw timedOut();
    return "<html></html>";
  };
  const [r] = await readSources({ sources: [source], data, aliases: {}, today: "2026-12-20", fetcher, pause: async () => {} });
  assert.equal(calls, 2);
  assert.equal(r.state, "read");
});

test("a page that times out twice fails, and an HTTP refusal is not tried again", async () => {
  let calls = 0;
  const [slow] = await readSources({ sources: [source], data, aliases: {}, today: "2026-12-20", fetcher: async () => { calls += 1; throw timedOut(); }, pause: async () => {} });
  assert.deepEqual([calls, slow.state, slow.why], [2, "failed", "timed out"]);
  calls = 0;
  const [refused] = await readSources({ sources: [source], data, aliases: {}, today: "2026-12-20", fetcher: async () => { calls += 1; throw new Error("HTTP 403"); }, pause: async () => {} });
  assert.deepEqual([calls, refused.state], [1, "failed"]);
});
