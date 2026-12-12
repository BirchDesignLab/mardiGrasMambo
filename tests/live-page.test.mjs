// The parade page's live reads, driven by a fake clock and a fake backend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { livePoller, keepPoller } from "../lib/sightings.mjs";
import { liveWindow, POLL } from "../lib/live.mjs";
import { writeIfChanged } from "../lib/live-views.mjs";

const ZONE = "America/Chicago";
// A 6:30 pm parade: the page polls from 5:00 pm until 12:30 am.
const WIN = liveWindow({ date: "2027-02-06", time: "18:30" }, ZONE);
const MIN = 60000;

// Timers run in order of when they are due; `advance` moves the clock and lets each answer settle.
function fakeClock(start) {
  let t = start;
  let id = 0;
  const timers = new Map();
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return {
    now: () => t,
    setTimer: (fn, ms) => { timers.set(++id, { fn, at: t + ms }); return id; },
    clearTimer: (k) => timers.delete(k),
    pending: () => timers.size,
    async advance(ms) {
      const end = t + ms;
      await settle();
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await settle();
      }
      t = end;
    },
  };
}

const answer = (over = {}) => ({ o: "p1@2027-02-06", status: null, front: null, end: null, parking: [], poll: POLL.busy, rest: null, ...over });

// A backend that answers with whatever `next` gives, and keeps the time of each call.
function setup({ start, visible = () => true, next = () => answer() }) {
  const clock = fakeClock(start);
  const calls = [];
  const got = [];
  const poller = livePoller({
    ask: async () => { calls.push(clock.now()); return { answer: next(calls.length) }; },
    win: WIN, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, visible, random: () => 0.5, onAnswer: (g) => got.push(g),
  });
  return { clock, calls, got, poller };
}

test("one read on open, even hours before the window; then nothing before pollFrom", async () => {
  const { clock, calls, poller } = setup({ start: WIN.pollFrom - 6 * 60 * MIN, next: () => answer({ poll: POLL.closed }) });
  poller.open();
  await clock.advance(6 * 60 * MIN);
  assert.deepEqual(calls, [WIN.pollFrom - 6 * 60 * MIN], "only the read on open");
  await clock.advance(2 * MIN);
  assert.equal(calls.length, 2, "the first poll comes just after pollFrom");
  assert.ok(calls[1] > WIN.pollFrom + 20000 && calls[1] <= WIN.pollFrom + 90000, "past the 20 second cache life, within a minute and a half");
  poller.stop();
});

test("a closed answer at the window's start does not stop the night: the server's clock a second behind", async () => {
  const behind = 1000;
  let t;
  const { clock, calls, poller } = setup({
    start: WIN.pollFrom - 30 * MIN,
    next: (n) => (t() - behind < WIN.pollFrom ? answer({ poll: POLL.closed }) : answer({ poll: POLL.busy, front: { miles: n / 10, count: 2, age: 0, basis: "crowd" } })),
  });
  t = clock.now;
  poller.open();
  await clock.advance(3 * 60 * MIN);
  assert.equal(poller.closed, false);
  assert.ok(calls.filter((c) => c >= WIN.pollFrom).length >= 100, `still polling: ${calls.length} calls`);
  assert.ok(clock.pending() > 0);
  poller.stop();
});

test("a cached closed answer from before pollFrom is outlasted, and closed answers before any open one only slow the pace", async () => {
  let t;
  let closedUntil = WIN.pollFrom + 20000;
  const { clock, calls, got, poller } = setup({
    start: WIN.pollFrom - 30 * MIN,
    next: () => (t() < closedUntil ? answer({ poll: POLL.closed }) : answer({ poll: POLL.busy })),
  });
  t = clock.now;
  poller.open();
  await clock.advance(30 * MIN + 2 * MIN);
  assert.equal(calls.length, 2);
  assert.equal(got[1].answer.poll, POLL.busy, "the first poll is past the cache life and gets the open answer");
  poller.stop();

  closedUntil = WIN.pollFrom + 30 * MIN;
  const late = setup({ start: WIN.pollFrom + 10 * MIN, next: () => (late.clock.now() < closedUntil ? answer({ poll: POLL.closed }) : answer({ poll: POLL.busy })) });
  late.poller.open();
  await late.clock.advance(21 * MIN);
  assert.deepEqual(late.calls.map((c) => (c - late.calls[0]) / 1000), [0, 600, 1200], "closed before any open answer: again at the closed pace");
  assert.equal(late.poller.closed, false);
  await late.clock.advance(10 * MIN);
  assert.ok(late.calls.length > 3 && late.clock.pending() > 0, "the open answer at 20 minutes brings back the server's pace");
  late.poller.stop();
});

test("inside the window: calls at the server's pace", async () => {
  const { clock, calls, poller } = setup({ start: WIN.pollFrom + 10 * MIN, next: (n) => answer({ poll: 90, front: { miles: n / 10, count: 2, age: 0, basis: "crowd" } }) });
  poller.open();
  await clock.advance(10 * MIN);
  const gaps = calls.slice(1).map((t, i) => (t - calls[i]) / 1000);
  assert.ok(gaps.length >= 5);
  assert.ok(gaps.every((g) => g === 90), gaps.join(","));
  poller.stop();
});

test("backoff on unchanged answers, back to the server's pace on a change", async () => {
  let change = false;
  const { clock, calls, poller } = setup({ start: WIN.pollFrom + 10 * MIN, next: () => answer({ poll: 120, front: change ? { miles: 1, count: 2, age: 0, basis: "crowd" } : null }) });
  poller.open();
  await clock.advance(120000 + 120000 + 240000 + 300000 + 1);
  const gaps = calls.slice(1).map((t, i) => (t - calls[i]) / 1000);
  assert.deepEqual(gaps, [120, 120, 240, 300]);
  change = true;
  await clock.advance(300000);
  await clock.advance(120000);
  const after = calls.slice(1).map((t, i) => (t - calls[i]) / 1000);
  assert.equal(after.at(-1), 120, "a change resets the wait");
  poller.stop();
});

test("stops on ended or cancelled, and when the server says closed inside the window", async () => {
  for (const status of [{ state: "ended" }, { state: "cancelled" }]) {
    const { clock, calls, poller } = setup({ start: WIN.pollFrom + 10 * MIN, next: () => answer({ status: { ...status, source: "City", note: null, at: new Date(WIN.pollFrom).toISOString() } }) });
    poller.open();
    await clock.advance(60 * MIN);
    assert.equal(calls.length, 1, status.state);
    assert.equal(clock.pending(), 0);
    assert.equal(poller.closed, true);
  }
  const { clock, calls, poller } = setup({ start: WIN.pollFrom + 10 * MIN, next: (n) => answer({ poll: n === 1 ? POLL.busy : POLL.closed }) });
  poller.open();
  await clock.advance(60 * MIN);
  assert.equal(calls.length, 2, "closed after an open answer in this window is final");
  assert.equal(clock.pending(), 0);
  assert.equal(poller.closed, true);
});

test("back on the tab just after pollFrom: the read still waits past the cache life", async () => {
  let shown = false;
  const { clock, calls, poller } = setup({ start: WIN.pollFrom - 30 * MIN, visible: () => shown, next: () => answer({ poll: POLL.closed }) });
  poller.open();
  await clock.advance(30 * MIN + 5000);
  shown = true;
  poller.resume();
  await clock.advance(1);
  assert.equal(calls.length, 1, "not at once inside the cache life");
  await clock.advance(90000);
  assert.equal(calls.length, 2);
  assert.ok(calls[1] > WIN.pollFrom + 20000);
  poller.stop();
});

test("no polling after the window", async () => {
  const { clock, calls, poller } = setup({ start: WIN.until - 2 * MIN, next: () => answer({ poll: 90 }) });
  poller.open();
  await clock.advance(30 * MIN);
  assert.equal(calls.length, 2, "one on open and one 90 seconds later, still inside");
  assert.ok(calls.every((t) => t < WIN.until));
});

test("hidden: no calls; back on the tab, an immediate call only when the last answer is stale", async () => {
  let shown = true;
  const { clock, calls, poller } = setup({ start: WIN.pollFrom + 10 * MIN, visible: () => shown, next: () => answer({ poll: 90 }) });
  poller.open();
  await clock.advance(1);
  shown = false;
  poller.hide();
  await clock.advance(30 * MIN);
  assert.equal(calls.length, 1, "nothing while hidden");
  shown = true;
  poller.resume();
  await clock.advance(1);
  assert.equal(calls.length, 2, "stale: asked at once");
  poller.hide();
  await clock.advance(30000);
  poller.resume();
  await clock.advance(1);
  assert.equal(calls.length, 2, "fresh: not asked again on return");
  await clock.advance(60000);
  assert.equal(calls.length, 3, "and the poll goes on at its pace");
  poller.stop();
  await clock.advance(30 * MIN);
  assert.equal(calls.length, 3, "leaving the page stops everything");
});

test("a failed read keeps the pace and asks again", async () => {
  const clock = fakeClock(WIN.pollFrom + 10 * MIN);
  const calls = [];
  const poller = livePoller({
    ask: async () => { calls.push(clock.now()); return { problem: "Could not reach" }; },
    win: WIN, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, visible: () => true, random: () => 0.5, onAnswer: () => {},
  });
  poller.open();
  await clock.advance(5 * MIN);
  assert.ok(calls.length >= 2);
  poller.stop();
});

// A stand-in list element: counts its writes and knows which control has the focus.
function fakeList(doc) {
  const buttons = [];
  const el = {
    writes: 0,
    set innerHTML(html) {
      this.writes++;
      buttons.length = 0;
      for (const m of html.matchAll(/data-action="([^"]+)" data-kind="([^"]+)"/g)) buttons.push({ dataset: { action: m[1], kind: m[2] }, focus() { doc.activeElement = this; } });
    },
    contains: (node) => buttons.includes(node),
    querySelector: (sel) => buttons.find((b) => sel.includes(`'${b.dataset.action}'`) && sel.includes(`'${b.dataset.kind}'`)) ?? null,
  };
  return { el, buttons };
}

test("the refresh writes the list only when its words changed, and keeps the focus on its button", () => {
  const doc = { activeElement: null };
  const { el, buttons } = fakeList(doc);
  const html = (age) => `<li>Front seen, ${age}. <button type="button" data-action="send-sighting" data-kind="front">Send it by text</button></li>`;
  assert.equal(writeIfChanged(el, html("6 minutes ago"), doc), true);
  buttons[0].focus();
  const focused = doc.activeElement;
  assert.equal(writeIfChanged(el, html("6 minutes ago"), doc), false, "same words: not written");
  assert.equal(el.writes, 1);
  assert.equal(doc.activeElement, focused, "the focus is where it was");
  assert.equal(writeIfChanged(el, html("7 minutes ago"), doc), true);
  assert.equal(el.writes, 2);
  assert.notEqual(doc.activeElement, focused, "a new button");
  assert.deepEqual(doc.activeElement.dataset, { action: "send-sighting", kind: "front" }, "and it has the focus");
});

// The page remounts on every redraw; `keepPoller` is what site/live.mjs holds its reads in.
function keeperSetup(start) {
  const clock = fakeClock(start);
  const calls = [];
  const deferred = [];
  const keeper = keepPoller((fn) => deferred.push(fn));
  const make = () => livePoller({
    ask: async () => { calls.push(clock.now()); return { answer: answer({ poll: POLL.closed }) }; },
    win: WIN, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, visible: () => true, random: () => 0.5, onAnswer: () => {},
  });
  const endTurn = () => deferred.splice(0).forEach((fn) => fn());
  return { clock, calls, keeper, make, endTurn };
}

test("a redraw of the same parade reuses its reads: no second call; leaving and coming back is a new open", async () => {
  const { clock, calls, keeper, make, endTurn } = keeperSetup(WIN.pollFrom - 3 * 60 * MIN);
  keeper.take("p1@2027-02-06", make);
  const first = keeper.poller;
  await clock.advance(1);
  assert.equal(calls.length, 1, "the read on open");
  keeper.park();
  keeper.take("p1@2027-02-06", make);
  assert.equal(keeper.poller, first, "the same poller, with its last answer");
  endTurn();
  await clock.advance(MIN);
  assert.equal(calls.length, 1, "a second mount of the same occurrence makes no call");
  keeper.park();
  endTurn();
  assert.equal(keeper.poller, null, "left the page: stopped");
  await clock.advance(MIN);
  keeper.take("p1@2027-02-06", make);
  await clock.advance(1);
  assert.equal(calls.length, 2, "back on the page: one read");
  keeper.park();
  keeper.take("p2@2027-02-06", make);
  endTurn();
  await clock.advance(1);
  assert.equal(calls.length, 3, "another parade: its own read");
  keeper.park();
  endTurn();
  await clock.advance(4 * 60 * MIN);
  assert.equal(calls.length, 3, "nothing after leaving");
});

test("a send before the window does not read again; inside it, it does", async () => {
  const { clock, calls, keeper, make } = keeperSetup(WIN.pollFrom - 60 * MIN);
  keeper.take("p1@2027-02-06", make);
  await clock.advance(1);
  keeper.poller.refresh();
  await clock.advance(1);
  assert.equal(calls.length, 1, "a parking send before pollFrom makes no call");
  await clock.advance(62 * MIN);
  const before = calls.length;
  keeper.poller.refresh();
  await clock.advance(1);
  assert.equal(calls.length, before + 1, "inside the window a send asks again");
  keeper.park();
});
