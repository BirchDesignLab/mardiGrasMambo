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
