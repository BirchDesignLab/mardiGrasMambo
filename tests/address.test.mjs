// The chosen public address: edition.json, the share links it feeds, and the worker config.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { absolute } from "../lib/links.mjs";
import { paradeIcs } from "../lib/ics.mjs";
import { cardSnippet, signView } from "../lib/views.mjs";
import { checkDist } from "../lib/check-dist.mjs";

const ORIGIN = "https://mardigrasmambo.app";
const site = JSON.parse(readFileSync(new URL("../data/edition.json", import.meta.url), "utf8"));
const wrangler = readFileSync(new URL("../worker/wrangler.jsonc", import.meta.url), "utf8");

test("edition.json holds the real origin and the backend address", () => {
  assert.equal(site.origin, ORIGIN);
  assert.equal(site.live, "https://api.mardigrasmambo.app");
  assert.equal(site.corrections, null, "the key stays in the edition; the form posts to the backend");
  assert.equal(site.turnstileSiteKey, null, "the form's bot check stays off until a key is set");
  const flags = (reports) => JSON.stringify({ flags: { reports } });
  for (const reports of [true, false]) {
    const files = new Map([["index.html", "<p>x</p>"], ["build.json", flags(reports)]]);
    assert.deepEqual(checkDist({ files, patterns: [], config: site }), [], `the real edition passes with reports ${reports}`);
  }
});

test("share links, calendar file, route card text and sign code use the real origin", () => {
  assert.equal(absolute(site, "#/about"), `${ORIGIN}/#/about`);
  const row = { id: "os-night", name: "Night Parade", city: "Ocean Springs", date: "2027-02-06", time: "18:30",
    status: "confirmed", statusLabel: "Confirmed", statusMeaning: "Read on the organiser's page.",
    sourceLinks: [], checkedText: "Mon, Jan 4, 2027", season: "2027", index: 0, dateText: "Sat, Feb 6, 2027", timeText: "6:30 pm", timeIsUsual: false, tags: [], followedBy: [] };
  const ics = paradeIcs(row, site, { stamp: "2027-01-05T12:30:45Z" }).replace(/\r\n /g, "");
  assert.ok(ics.includes(`${ORIGIN}/#/p/os-night`));
  const snippet = cardSnippet(site, row);
  assert.ok(snippet.includes(`href="${ORIGIN}/#/p/os-night"`));
  assert.ok(snippet.includes(`src="${ORIGIN}/card/os-night.svg"`));
  const sign = signView({ row, config: site, spot: { lat: 30.36, lon: -88.55 }, door: "Near the start." });
  assert.match(sign, /<div class="sign-code"><svg/);
  assert.doesNotMatch(sign, /once this page has its public address/);
});

test("worker config is filled from the origin; ids stay placeholders", () => {
  assert.match(wrangler, new RegExp(`"ALLOWED_ORIGIN": "${ORIGIN}"`));
  assert.match(wrangler, /"TURNSTILE_HOSTNAMES": "mardigrasmambo\.app"/);
  assert.match(wrangler, /REPLACE-WITH-THE-NAMESPACE-ID/);
  assert.match(wrangler, /REPLACE-OWNER/);
});
