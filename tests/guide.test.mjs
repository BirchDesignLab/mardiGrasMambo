import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { draftSign, readSign } from "../lib/sign.mjs";
import { series, run } from "./fixtures/build.mjs";
import { dayInfo, paradeRows, routeInfo } from "../lib/view-model.mjs";
import { dayView, paradeView, guideView, signFace, meetView, streetView, routeView, cardView, posterView, programView } from "../lib/views.mjs";

test("a stalled or missing guide offers a retry even when storage is unavailable", () => {
  const script = readFileSync(new URL("../site/theme.js", import.meta.url), "utf8");
  let delay, failure, retries = 0;
  const line = { parentNode: {}, lastChild: {} };
  runInNewContext(script, {
    document: { querySelector: s => s === "#boot p" ? line : null },
    setTimeout(fn) { delay = fn; },
    clearTimeout() { delay = null; },
    addEventListener(type, fn, capture) { if (type === "error" && capture) failure = fn; },
    location: { reload() { retries++; } },
  });
  failure({ target: { type: "image" } });
  assert.equal(line.innerHTML, undefined);
  delay();
  assert.match(line.innerHTML, /Still loading.*Try again/);
  line.lastChild.onclick();
  failure({ target: { type: "module" } });
  assert.equal(delay, null);
  assert.match(line.innerHTML, /Could not load.*Try again/);
  line.lastChild.onclick();
  assert.equal(retries, 2);
});

test("a pre-rendered ticket keeps working links and brings unavailable actions back to retry", () => {
  const script = readFileSync(new URL("../site/theme.js", import.meta.url), "utf8");
  const preview = {};
  const parentNode = { hidden: true, nextElementSibling: preview };
  const calls = [];
  const line = {
    parentNode,
    lastChild: { focus() { calls.push("focus"); } },
    scrollIntoView({ block }) { calls.push(block); },
  };
  let failure;
  runInNewContext(script, {
    document: { querySelector: () => line },
    setTimeout() {}, clearTimeout() {},
    addEventListener(type, fn) { if (type === "error") failure = fn; },
  });
  assert.equal(parentNode.hidden, true);
  failure({ target: { type: "module" } });
  assert.equal(parentNode.hidden, false);
  const tap = match => preview.onclick({
    target: { closest: selector => selector === 'button,a[href^="#/"]' && match },
    preventDefault() { calls.push("prevent"); },
  });
  tap(false);
  assert.deepEqual(calls, []);
  tap(true);
  assert.deepEqual(calls, ["prevent", "focus", "center"]);
});

test("a failed retry keeps the pre-rendered guide until the app answers", async () => {
  const script = readFileSync(new URL("../site/theme.js", import.meta.url), "utf8");
  const line = { parentNode: { nextElementSibling: {} }, firstChild: {}, lastChild: { isConnected: true } };
  let delay, finish, retries = 0, requests = 0;
  runInNewContext(script, {
    document: { querySelector: () => line },
    setTimeout(fn) { delay = fn; },
    clearTimeout() {}, addEventListener() {}, AbortSignal,
    fetch(url, { method }) {
      requests++;
      assert.equal(url, "app.mjs");
      assert.equal(method, "HEAD");
      return new Promise(resolve => { finish = resolve; });
    },
    location: { reload() { retries++; } },
  });
  delay();
  const click = line.lastChild.onclick;
  const waiting = click();
  await click();
  assert.equal(requests, 1);
  finish({ ok: false });
  await waiting;
  assert.match(line.firstChild.data, /Try again/);
  assert.equal(retries, 0);
  const again = click();
  finish({ ok: true });
  await again;
  assert.equal(retries, 1);
});

const corner = {
  parade: "second-liners", n: 4, street: "Howard Avenue", to: "Bellman Street",
  place: "Biloxi", season: "2027",
};
const saved = { v: 1, symbol: 1, number: "08", side: "Balcony", landmark: "Blue umbrella", corner };
const row = {
  id: corner.parade, season: corner.season, name: "Parade", city: corner.place,
  dateText: "Sat, Feb 6", status: "confirmed", statusLabel: "Confirmed",
  time: "12:00", timeText: "12:00 pm", sourceLinks: [{ name: "City" }],
};

test("meeting sign validates storage and preserves leading zeros", () => {
  assert.deepEqual(readSign(saved), saved);
  for (const bad of [null, {}, { v: 2 }, { symbol: -1 }, { symbol: 4 },
    { number: "10a" }, { number: "" }, { number: 8 }, { landmark: "x".repeat(29) },
    { side: null }, { corner: { ...corner, n: 0 } }, { corner: { ...corner, parade: "../" } }]) {
    assert.equal(readSign(bad && Object.keys(bad).length ? { ...saved, ...bad } : bad), null);
  }
  const fresh = draftSign(null);
  assert.equal(fresh.corner, null);
  assert.equal(readSign(fresh).number, fresh.number);
});

test("a new corner keeps the symbol but cannot carry the old directions", () => {
  assert.deepEqual(draftSign(saved, { ...corner }), saved);
  const other = draftSign(saved, { ...corner, n: 1, to: "Washington Loop" });
  assert.equal(other.side, "");
  assert.equal(other.landmark, "");
  assert.equal(other.symbol, saved.symbol);
  assert.equal(saved.side, "Balcony");
  assert.equal(saved.corner.n, 4);
});

test("the two faces keep the agreed symbol and escape visitor text", () => {
  const f = { ...saved, landmark: '"><img src=x>' };
  const front = signFace(f, true);
  assert.match(front, /Saxophone 08/);
  assert.doesNotMatch(front, /Balcony|Bellman|umbrella/);
  const back = signFace(f, true, true);
  assert.match(back, /Howard Avenue.*Bellman Street/s);
  assert.match(back, /Balcony.*&lt;img/s);
  assert.doesNotMatch(back + meetView({ sign: f }), /<img/);
  assert.match(meetView({ sign: f, saved }), /sign-restore/);
  assert.match(meetView({ sign: f, undo: true }), /sign-undo/);
});

test("street results and route cannot suggest an order when direction is unknown", () => {
  const step = { n: 1, street: corner.street, to: corner.to, corner: true };
  const steps = { steps: [step], directionKnown: false, year: "2026", current: false, reviewed: false };
  const info = { kind: "line", legs: [], lines: [], heading: "Route" };
  const street = streetView({ street: corner.street, matches: [{ row, steps, hits: [1] }] });
  const route = routeView({ row, info, steps });
  for (const page of [street, route]) {
    assert.match(page, /2026 route.*Unconfirmed for 2027.*Direction unknown/);
    assert.match(page, /data-map-host/);
    assert.doesNotMatch(page, /data-step|Meet at this corner|Bellman Street|First pass|Later pass/);
  }
  const directed = routeView({ row, info, steps: { ...steps, directionKnown: true } });
  assert.doesNotMatch(directed, /Meet at this corner/);
});

test("only enabled tools are advertised and size choices expose the selection", () => {
  const closed = guideView({});
  assert.doesNotMatch(closed, /#\/(?:near|block|saved)/);
  assert.match(guideView({ links: { near: "#/near" } }), /href="#\/near"/);
  assert.match(guideView({ sizes: true, size: 200 }), /data-size="200" aria-pressed="true"/);
});

test("the date program and undrawn poster use public evidence without a fabricated route", () => {
  const config = { name: "Mambo", origin: "https://example.org" };
  const poster = posterView({ row, config, feature: null });
  const day = { timed: [row], untimed: [], dateText: row.dateText, date: "2027-02-06", summaryText: "1 parade" };
  const program = programView({ day, config });
  assert.match(poster, /Schedule only/);
  assert.doesNotMatch(poster, /data-map-host/);
  for (const page of [poster, program]) {
    assert.match(page, /12:00 pm/);
    assert.match(page, /City/);
    assert.match(page, /data-action="print"/);
    assert.doesNotMatch(page, /Blue umbrella|Balcony|Saxophone 08|#at=/);
  }
  assert.match(cardView({ row, config }), /data-map-host="card"[^>]+data-print="clean"/);
});


test("mixed schedules count events and keep civil parades distinct from talks", () => {
  const date = "2027-02-06", config = { name: "Mambo" };
  const events = ["talk", "parade"].map(kind => series({
    id: kind, kind, calendar: "civil", name: kind === "talk" ? "Music talk" : "Winter procession",
    region: "r", place: "Biloxi", slot: { type: "offset", from: "02-06", days: 0 },
    seasons: { 2027: { runs: [run({ date, time: "12:00", evidence: "confirmed", sources: [] })] } },
  }));
  const rows = paradeRows({ events, sources: {} }, 2027, "2027-01-01");
  const talk = rows.find(r => r.id === "talk"), parade = rows.find(r => r.id === "parade");
  const detail = row => paradeView({ row, routeInfo: routeInfo(row, null, 2027), config });
  const html = detail(talk);
  assert.match(html, /Back to all events/);
  assert.match(html, /Share this event/);
  assert.match(html, /Event poster/);
  assert.doesNotMatch(html, /this parade|parade poster|point on the route/i);
  assert.match(detail(parade), /Share this parade/);
  assert.match(dayView({ day: dayInfo(rows, date), config }), /2 events in 1 town/);
  assert.match(dayView({ day: dayInfo([parade], date), config }), /1 parade in 1 town/);
  assert.doesNotMatch(posterView({ row: talk, feature: null, config }), /parade day/i);
});

test("a printed route keeps its public start caveat and omits personal markers", () => {
  const feature = JSON.parse(readFileSync(new URL("../data/routes/second-liners.geojson", import.meta.url)));
  const config = { name: "Mambo", origin: "https://example.org" };
  const ticket = { ...row, routeNote: "The line begins at Main & Oak. Actual start <unknown>.", spot: { lat: 30, lon: -88 } };
  const html = posterView({ row: ticket, info: routeInfo(ticket, feature, 2027), feature, config });
  assert.match(html, /miles\. The line begins at Main &amp; Oak\. Actual start &lt;unknown&gt;\./);
  assert.doesNotMatch(html, /#at=|c-spot|c-car|c-meet|<unknown>/);
});
