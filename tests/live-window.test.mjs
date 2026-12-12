import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BACK_MILES, END_AHEAD_MILES, LATE_MAX_S, OUTLIER_MILES, PARK_MARGIN_M, PARK_MS, PARK_QUORUM, POOL_MILES, ROUTE_SLACK_MILES,
  CAPS, KEEP_MS, NO_TIME_CLOSE, NO_TIME_OPEN, OPEN_BEFORE_MIN, OPEN_FOR_H, POLL, POLL_BEFORE_MIN, POOL_MS,
  RETAIN_READINGS_MS, RETAIN_STATUS_MS, SHOW_MS, inWindow, liveWindow, nextPollDelay,
} from "../lib/live.mjs";

const ZONE = "America/Chicago";
const MIN = 60_000;
const local = (ms) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(ms).replace(",", "");
const occ = (date, time) => ({ key: `night-krewe@${date}`, date, time });
const still = () => 0.5;

test("the shared numbers: minutes and hours in ms, caps and poll seconds as planned", () => {
  assert.equal(POOL_MS, 20 * MIN);
  assert.equal(SHOW_MS, 45 * MIN);
  assert.equal(KEEP_MS, 3 * 60 * MIN);
  assert.equal(RETAIN_READINGS_MS, 23 * 60 * MIN);
  assert.equal(RETAIN_STATUS_MS, 7 * 24 * 60 * MIN);
  assert.deepEqual(CAPS, { sighting: { day: 5000, occurrence: 300 }, parking: { day: 3000, occurrence: 150 }, report: { day: 50 } });
  assert.deepEqual(POLL, { busy: 90, quiet: 120, closed: 600, min: 30, max: 600, backoffMax: 300 });
  assert.deepEqual([OPEN_BEFORE_MIN, POLL_BEFORE_MIN, OPEN_FOR_H, NO_TIME_OPEN, NO_TIME_CLOSE], [45, 90, 6, "06:00", "23:59"]);
  assert.deepEqual(
    [POOL_MILES, BACK_MILES, OUTLIER_MILES, END_AHEAD_MILES, ROUTE_SLACK_MILES, LATE_MAX_S, PARK_MS, PARK_QUORUM, PARK_MARGIN_M],
    [0.3, 0.15, 0.4, 0.15, 0.1, 1200, 30 * MIN, 2, 1500],
  );
});

test("liveWindow: a 6:30 pm parade polls from 5:00, takes readings from 5:45 and closes at 12:30 am", () => {
  const win = liveWindow(occ("2027-02-06", "18:30"), ZONE);
  assert.equal(local(win.pollFrom), "2027-02-06 17:00");
  assert.equal(local(win.intakeFrom), "2027-02-06 17:45");
  assert.equal(local(win.until), "2027-02-07 00:30");
  assert.equal(win.intakeFrom, Date.UTC(2027, 1, 6, 23, 45));
});

test("inWindow: a night parade keeps its own window across midnight", () => {
  const win = liveWindow(occ("2027-02-06", "18:30"), ZONE);
  const quarterPast = Date.UTC(2027, 1, 7, 6, 15); // 12:15 am the next day in Chicago
  assert.equal(inWindow(win, quarterPast, "intake"), true);
  assert.equal(inWindow(win, quarterPast, "poll"), true);
  assert.equal(inWindow(win, win.until, "intake"), false);
  assert.equal(inWindow(win, win.pollFrom, "poll"), true);
  assert.equal(inWindow(win, win.pollFrom, "intake"), false);
  assert.equal(inWindow(win, win.intakeFrom, "intake"), true);
  assert.equal(inWindow(win, win.pollFrom - 1, "poll"), false);
  assert.throws(() => inWindow(win, quarterPast, "post"), /post/);
});

test("liveWindow: with no time, 06:00 to 23:59 that day for polling and intake alike", () => {
  const win = liveWindow(occ("2027-02-06", null), ZONE);
  assert.equal(local(win.pollFrom), "2027-02-06 06:00");
  assert.equal(local(win.intakeFrom), "2027-02-06 06:00");
  assert.equal(local(win.until), "2027-02-06 23:59");
});

test("liveWindow: daylight saving days keep local times", () => {
  const spring = liveWindow(occ("2027-03-14", "18:30"), ZONE);
  assert.equal(local(spring.pollFrom), "2027-03-14 17:00");
  assert.equal(local(spring.intakeFrom), "2027-03-14 17:45");
  assert.equal(local(spring.until), "2027-03-15 00:30");
  assert.equal(spring.intakeFrom, Date.UTC(2027, 2, 14, 22, 45)); // CDT, five hours behind
  const fall = liveWindow(occ("2027-11-07", "18:30"), ZONE);
  assert.equal(local(fall.intakeFrom), "2027-11-07 17:45");
  assert.equal(local(fall.until), "2027-11-08 00:30");
  assert.equal(fall.intakeFrom, Date.UTC(2027, 10, 7, 23, 45)); // CST, six hours behind
  const springMorning = liveWindow(occ("2027-03-14", "08:00"), ZONE);
  assert.equal(local(springMorning.pollFrom), "2027-03-14 06:30");
  for (const date of ["2027-03-14", "2027-11-07"]) {
    const allDay = liveWindow(occ(date, null), ZONE);
    assert.equal(local(allDay.pollFrom), `${date} 06:00`);
    assert.equal(local(allDay.until), `${date} 23:59`);
  }
});

test("nextPollDelay: the server's value clamped to 30 to 600 seconds", () => {
  assert.equal(nextPollDelay({ serverPoll: 5, unchanged: 0, random: still }), 30);
  assert.equal(nextPollDelay({ serverPoll: 9000, unchanged: 0, random: still }), 600);
  assert.equal(nextPollDelay({ serverPoll: 90, unchanged: 0, random: still }), 90);
});

test("nextPollDelay: backs off after two unchanged answers, up to 300 or the server's value if higher", () => {
  const seen = [0, 1, 2, 3, 4].map((unchanged) => nextPollDelay({ serverPoll: 120, unchanged, random: still }));
  assert.deepEqual(seen, [120, 120, 240, 300, 300]);
  assert.equal(nextPollDelay({ serverPoll: 600, unchanged: 3, random: still }), 600);
  const backedOff = nextPollDelay({ serverPoll: 120, unchanged: 3, random: still });
  assert.equal(backedOff, 300);
  assert.equal(nextPollDelay({ serverPoll: 120, unchanged: 0, random: still }), 120, "a change returns to the plain server delay");
  assert.notEqual(nextPollDelay({ serverPoll: 120, unchanged: 0, random: still }), backedOff);
});

test("nextPollDelay: jitter of plus or minus 10% from random()", () => {
  assert.equal(nextPollDelay({ serverPoll: 120, unchanged: 0, random: () => 0 }), 108);
  assert.equal(nextPollDelay({ serverPoll: 120, unchanged: 0, random: () => 1 }), 132);
  assert.equal(nextPollDelay({ serverPoll: 120, unchanged: 2, random: () => 0 }), 216);
});

test("nextPollDelay: jitter never takes the wait outside 30 to 600 seconds", () => {
  assert.equal(nextPollDelay({ serverPoll: 30, unchanged: 0, random: () => 0 }), POLL.min);
  assert.equal(nextPollDelay({ serverPoll: 5, unchanged: 0, random: () => 0 }), POLL.min);
  assert.equal(nextPollDelay({ serverPoll: 600, unchanged: 0, random: () => 1 }), POLL.max);
  assert.equal(nextPollDelay({ serverPoll: 600, unchanged: 5, random: () => 1 }), POLL.max);
});

test("nextPollDelay: an unchanged count that is not a number counts as 0", () => {
  for (const unchanged of [Number.NaN, undefined, "x"]) {
    assert.equal(nextPollDelay({ serverPoll: 120, unchanged, random: still }), 120, String(unchanged));
  }
});

test("nextPollDelay: no usable server value waits the quiet time", () => {
  assert.equal(nextPollDelay({ serverPoll: undefined, unchanged: 0, random: still }), POLL.quiet);
  assert.equal(nextPollDelay({ serverPoll: Number.NaN, unchanged: 0, random: still }), POLL.quiet);
});
