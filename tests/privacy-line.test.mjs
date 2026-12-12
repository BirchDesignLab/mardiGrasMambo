// The About privacy line is generated from lib/wire.mjs, and the page can send nothing the line does not list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aboutView, esc } from "../lib/views.mjs";
import { CALLS, OUTSIDE, outsideHosts, pack, privacyLine } from "../lib/wire.mjs";
import { readFlagList, resolveFlags } from "../lib/flags.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const config = JSON.parse(read("data/edition.json"));
const names = readFlagList(JSON.parse(read("data/flags.json")));
const about = (privacy) => aboutView({ config, build: { built: "2026-11-23" }, counts: { total: 1, confirmed: 1, expected: 0 }, privacy });

test("the About page shows exactly the generated line, for every flag on and every flag off", () => {
  for (const mode of ["all", "none"]) {
    for (const botCheck of [false, true]) {
      const line = privacyLine({ flags: resolveFlags(names, mode), botCheck });
      assert.ok(about(line).includes(`<p>${esc(line)}</p>`), `${mode}, bot check ${botCheck}`);
    }
  }
});

test("the line follows the reports flag and the bot check", () => {
  const all = privacyLine({ flags: resolveFlags(names, "all") });
  const none = privacyLine({ flags: resolveFlags(names, "none") });
  assert.match(all, /A correction sends the parade, the kind of mistake, your words and your link/);
  assert.doesNotMatch(none, /correction/);
  assert.match(none, /A sighting sends only which parade/);
  assert.doesNotMatch(all, /bot check/);
  assert.match(privacyLine({ flags: resolveFlags(names, "all"), botCheck: true }), /a one-time token from the bot check/);
});

test("the page asks the wire for the line, from the flags it runs with", () => {
  const app = read("site/app.mjs");
  assert.match(app, /privacy: privacyLine\(\{ flags: state\.flags, botCheck: Boolean\(state\.config\.turnstileSiteKey\) \}\)/);
});

test("the policy and the line name the same outside hosts, each only under its condition", () => {
  const words = (o) => new RegExp(o.words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  for (const o of OUTSIDE) {
    const cases = [{ flags: { [o.flag]: true }, botCheck: true }, { flags: { [o.flag]: true }, botCheck: false }, { flags: { [o.flag]: false }, botCheck: true }];
    for (const opts of cases) {
      const allowed = outsideHosts(opts).includes(o.origin);
      assert.equal(words(o).test(privacyLine(opts)), allowed, `${o.origin} ${JSON.stringify(opts)}`);
    }
    assert.ok(outsideHosts(cases[0]).includes(o.origin), `${o.origin} is reachable under its own condition`);
  }
});

test("About leaves out the privacy paragraph rather than drawing an empty one", () => {
  assert.doesNotMatch(about(""), /<p>\s*<\/p>/);
  assert.match(about("Your position never leaves your phone."), /<p>Your position never leaves your phone\.<\/p>/);
});

// Everything the page sends to the backend goes through `pack`: no body from JSON.stringify and no query written by hand next to a call.
const SCANNED = ["site/live.mjs", "site/report.mjs", "site/status.mjs", "lib/sightings.mjs", "lib/live-words.mjs", "lib/live-fetch.mjs", "lib/live-outbox.mjs", "lib/live-poll.mjs", "lib/route-geometry.mjs", "lib/parking-reports.mjs", "lib/status.mjs"];
const CALL = /\b(?:fetch|callLive)\(/;
const HAND = /JSON\.stringify\(|URLSearchParams\(|["'`][^"'`\n]*\?[A-Za-z_]+=|\+\s*["'`]\?|["'`]\?["'`]/;
const REACH = 4;

// The lines of `text` with comment-only lines blanked (line numbers stay).
const code = (text) => text.split("\n").map((l) => (/^\s*\/\//.test(l) ? "" : l));

export function handBuilt(text, file) {
  const lines = code(text);
  const found = [];
  lines.forEach((l, i) => {
    if (!CALL.test(l)) return;
    for (let n = Math.max(0, i - REACH); n <= Math.min(lines.length - 1, i + REACH); n++) {
      if (HAND.test(lines[n]) && !found.includes(`${file}:${n + 1}`)) found.push(`${file}:${n + 1}`);
    }
  });
  return found;
}

test("the scan finds a hand-built body or query next to a backend call, and names the line", () => {
  const bad = ["const init = {", "  method: \"POST\",", "  body: JSON.stringify({ o }),", "};", "const res = await callLive(url, init, fetchFn, 1000);"].join("\n");
  assert.deepEqual(handBuilt(bad, "x.mjs"), ["x.mjs:3"]);
  assert.deepEqual(handBuilt("await fetch(`${base}/v1/live?o=${o}`);", "y.mjs"), ["y.mjs:1"]);
  assert.deepEqual(handBuilt("const q = new URLSearchParams({ o });\nawait fetch(base + q);", "z.mjs"), ["z.mjs:1"]);
  assert.deepEqual(handBuilt("// JSON.stringify(x) is never sent\nawait fetch(url, { body: pack(\"live\", { o }) });", "w.mjs"), []);
  assert.deepEqual(handBuilt(`localStorage.setItem(k, JSON.stringify(v));\n${"\n".repeat(20)}await fetch(url);`, "v.mjs"), [], "far from a call: a local save");
});

test("no scanned file builds a body or query by hand beside a backend call", () => {
  for (const file of SCANNED) assert.deepEqual(handBuilt(read(file), file), [], file);
});

test("every backend path a scanned file names is one the wire declares, and its fields go through pack", () => {
  const seen = new Set();
  for (const file of SCANNED) {
    const text = code(read(file)).join("\n");
    for (const [, path] of text.matchAll(/\/v1\/([a-z]+)\b/g)) {
      assert.ok(Object.hasOwn(CALLS, path) && !CALLS[path].auth, `${file} names /v1/${path}`);
      seen.add(path);
      if (CALLS[path].body || CALLS[path].query) assert.ok(text.includes(`pack("${path}"`), `${file} sends /v1/${path} without pack`);
    }
  }
  assert.deepEqual([...seen].sort(), ["live", "parking", "report", "sighting", "status"]);
});

test("pack refuses a field the call does not declare", () => {
  assert.throws(() => pack("report", { event: "a", parade: "a" }), /no field parade/);
  assert.equal(pack("report", { event: "a", kind: "route", text: "t", source: "", trap: "" }), JSON.stringify({ event: "a", kind: "route", text: "t" }));
});
