// The parade page's poll scheduler: when to ask again, backoff, resume and keeping one poller across redraws.
import { POLL, inWindow, nextPollDelay } from "./live.mjs";
import { KINDS } from "./sightings.mjs";

// What an answer says, leaving out ages: two answers alike here changed nothing.
export const liveSig = (a) => JSON.stringify(a ? [a.status, a.rest, ...KINDS.map((k) => a[k] && [a[k].miles, a[k].count, a[k].basis]), a.parking.map((c) => [c.cell, c.state, c.count])] : null);

// The first poll waits past pollFrom longer than the live read's 20 second cache, so it never gets
// an answer cached before the window opened.
const FIRST_POLL_S = 30;
const FIRST_POLL_SPREAD_S = 60;

// The parade page's reads. `open` asks once whatever the hour (a morning cancellation shows);
// after that it asks only while the page is visible and inside the poll window, at the server's
// pace with backoff, never after the parade ends or is cancelled. The server's closed is final only
// once this window has had an open answer: before that it can be a cached or clock-skewed edge.
// `ask` resolves to fetchLive's result; times are the phone's clock in ms.
export function livePoller({ ask, win, now, setTimer, clearTimer, visible, random = Math.random, onAnswer }) {
  let timer = null;
  let lastAt = null;
  let serverPoll;
  let unchanged = 0;
  let sig = null;
  let closed = false;
  let seenOpen = false;
  let stopped = false;
  let asking = false;
  let delay = nextPollDelay({ serverPoll, unchanged, random }) * 1000;
  const firstAt = win.pollFrom + (FIRST_POLL_S + random() * FIRST_POLL_SPREAD_S) * 1000;
  const clear = () => { if (timer !== null) clearTimer(timer); timer = null; };
  function plan() {
    clear();
    const t = now();
    if (stopped || closed || asking || !visible() || t >= win.until) return;
    const due = Math.max(lastAt === null ? t : lastAt + delay, firstAt);
    timer = setTimer(tick, Math.max(0, due - t));
  }
  function tick() {
    timer = null;
    if (visible() && inWindow(win, now(), "poll")) read(); else plan();
  }
  async function read() {
    clear();
    asking = true;
    const got = await ask();
    asking = false;
    if (stopped) return;
    lastAt = now();
    if (got.answer) {
      const next = liveSig(got.answer);
      unchanged = next === sig ? unchanged + 1 : 0;
      sig = next;
      serverPoll = got.answer.poll;
      const ended = ["ended", "cancelled"].includes(got.answer.status?.state);
      const said = got.answer.poll >= POLL.closed;
      const inside = inWindow(win, lastAt, "poll");
      closed = ended || (said && inside && seenOpen);
      if (inside && !said) seenOpen = true;
    }
    delay = nextPollDelay({ serverPoll, unchanged, random }) * 1000;
    onAnswer(got);
    plan();
  }
  return {
    open: () => { if (!stopped) read(); },
    // Back to the tab: ask at once only when the last answer is older than the wait.
    resume() {
      if (stopped || closed || asking) return;
      if (inWindow(win, now(), "poll") && now() >= firstAt && (lastAt === null || now() - lastAt >= delay)) read(); else plan();
    },
    // A send of your own: ask again now, so the count on show can include it; never outside the window.
    refresh: () => { if (!stopped && !asking && inWindow(win, now(), "poll")) read(); },
    hide: clear,
    stop() { stopped = true; clear(); },
    get delay() { return delay; },
    get closed() { return closed; },
  };
}

// The page remounts on every redraw. A poller parked on unmount is taken back by the next mount of
// its occurrence in the same turn; one not taken back when `defer` runs is stopped (the page was left).
export function keepPoller(defer = queueMicrotask) {
  let held = null;
  let parked = false;
  return {
    take(o, make) {
      parked = false;
      if (held?.o === o) return held.p.resume();
      held?.p.stop();
      held = { o, p: make() };
      held.p.open();
    },
    park() {
      parked = true;
      held?.p.hide();
      defer(() => { if (parked) { held?.p.stop(); held = null; } });
    },
    get poller() { return held?.p ?? null; },
  };
}
