import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readMecListing, mecListingPageLimit } from "../lib/mec-listing.mjs";
import { compareParade, extractFacts, normaliseText } from "../lib/source-watch.mjs";

const fixture = (name) => readFile(new URL(`./fixtures/source-watch/${name}`, import.meta.url), "utf8");

test("MEC list Load More reads short day-first dates from its reply", async () => {
  const [page, reply] = await Promise.all([fixture("mec-listing.html"), fixture("mec-load-more.json")]);
  const full = await readMecListing(page, {
    pageUrl: "https://events.example.test/events",
    fetchPage: async () => ({ ok: true, text: async () => reply }),
  });
  const text = normaliseText(full);
  assert.match(text, /Cankton Courir de Mardi Gras 06 Feb/);
  assert.match(text, /Eunice Lil Mardi Gras Parade 06 Feb/);
  assert.match(text, /Opelousas Mardi Gras parade 09 Feb/);
  const facts = extractFacts(text);
  assert.deepEqual(facts.dates.map(({ month, day }) => [month, day]), [[2, 6], [2, 6], [2, 9]]);
  for (const [name, date] of [["Cankton Courir de Mardi Gras", "2027-02-06"], ["Eunice Lil Mardi Gras Parade", "2027-02-06"], ["Opelousas Mardi Gras parade", "2027-02-09"]]) {
    const entry = normaliseText(full.match(new RegExp(`<article>[^<]*${name}[^<]*<span>[^<]*</span></article>`))[0]);
    assert.deepEqual(compareParade({ text: entry, facts: extractFacts(entry), parade: { name, organiser: null }, row: { date }, year: 2027, shared: false }), {
      found: true, dateMatch: true, dates: [], times: [],
    });
  }
});

test("MEC Load More sends the plugin's own request, then follows the reply's start date and offset", async () => {
  const page = await fixture("mec-listing.html");
  const bodies = [];
  await readMecListing(page, {
    pageUrl: "https://events.example.test/events",
    fetchPage: async (url, options) => {
      assert.equal(url, "https://events.example.test/wp-admin/admin-ajax.php");
      assert.equal(options.method, "POST");
      bodies.push(options.body);
      const more = bodies.length === 1;
      return { ok: true, text: async () => JSON.stringify({ html: more ? "<article>x</article>" : "", end_date: "2027-02-26", offset: 3, count: more ? 1 : 0 }) };
    },
  });
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], "action=mec_list_load_more&mec_start_date=2027-02-08&mec_offset=2&atts%5Bcategory%5D=478&atts%5Bid%5D=204234&atts%5Binstance_id%5D=mec2&current_month_divider=202702&apply_sf_date=0");
  assert.match(bodies[1], /mec_start_date=2027-02-26&mec_offset=3&/);
});

test("non-MEC pages stay unchanged and MEC reads stop at the page cap", async () => {
  const plain = "<p>Ordinary February 6 page</p>";
  let calls = 0;
  assert.equal(await readMecListing(plain, { pageUrl: "https://example.test", fetchPage: async () => { calls += 1; } }), plain);
  const page = await fixture("mec-listing.html");
  await readMecListing(page, { pageUrl: "https://events.example.test/events", fetchPage: async () => {
    calls += 1;
    return { ok: true, text: async () => JSON.stringify({ html: `<article>page ${calls}</article>`, end_date: `2027-03-0${calls}`, offset: calls, count: 1 }) };
  } });
  assert.equal(calls, mecListingPageLimit);
});

test("a day-first date needs the month to end there", () => {
  assert.deepEqual(extractFacts("Top 10 Mardi Gras parades, 06 Feb. and 9 February 2027").dates.map(({ month, day, year }) => [month, day, year]), [[2, 6, null], [2, 9, 2027]]);
  assert.deepEqual(extractFacts("we may roll 3 may 2 mar").dates, []);
});
