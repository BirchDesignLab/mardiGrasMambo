// Display mode for a TV: today's parades in one region, left up all day. The region is loaded for
// this visit only by the app (nothing saved, home unchanged). Reads go through the same readers
// as the parade page: the live read with its poll rule (only near roll time) and the status list.
import { displayModel, displayView, mergeStatuses, quietForReload } from "./lib/display.mjs";
import { paradeRows } from "./lib/view-model.mjs";
import { regionById } from "./lib/regions.mjs";
import { fetchLive } from "./lib/live-fetch.mjs";
import { livePoller } from "./lib/live-poll.mjs";
import { liveWindow } from "./lib/live.mjs";
import { fetchStatuses } from "./status.mjs";
import { planStatusPoll, statusWanted } from "./lib/status.mjs";
import { writeIfChanged } from "./lib/live-views.mjs";
import { switchNow } from "./offline.mjs";

const REDRAW_MS = 60000;

// What the screen on show must undo when it is left.
let stop = null;

async function newerWaiting() {
  try { return Boolean((await navigator.serviceWorker?.getRegistration?.())?.waiting); } catch { return false; }
}

export function show(ctx) {
  stop?.();
  const { app, config, data, routes, regions, season, occurrences } = ctx;
  const region = regionById(regions, ctx.region);
  const root = document.documentElement;
  root.classList.add("display-mode");
  // The region bar is for a phone; the app draws it again on the next screen.
  document.querySelector("[data-region-bar]")?.setAttribute("hidden", "");

  const today = () => occurrences.today(config.timeZone, Date.now());
  let day = today();
  let statuses = {};
  const live = {};
  let updatedMs = Date.now();
  let noSignalSince = null;
  const failing = new Set();
  let pollers = [];
  let statusTimer = 0;
  let redrawTimer = 0;
  let sentinel = null;
  let gone = false;

  // A read worked or failed: the first failure since the last good read starts "No signal since".
  function reading(name, ok) {
    if (ok) failing.delete(name); else failing.add(name);
    if (ok) updatedMs = Date.now();
    if (failing.size === 0) noSignalSince = null;
    else if (noSignalSince === null) noSignalSince = Date.now();
  }

  function draw() {
    if (gone) return;
    const model = displayModel({
      region, data, season, today: day, nowMs: Date.now(), timeZone: config.timeZone, noticesFor: ctx.noticesFor, routes,
      live, statuses: mergeStatuses(statuses, live), updatedMs, noSignalSince,
    });
    writeIfChanged(app, displayView(model, config));
  }

  const rows = () => paradeRows(data, season, day);
  const usualTime = (row) => data.events.find((e) => e.id === row.id)?.usualTime ?? null;

  // The live read of each rolling run today that has a line: one poller each, the parade page's own rule.
  function startPollers() {
    if (!config.live) return;
    for (const row of rows()) {
      if (row.date !== day || row.rolling === false || typeof row.key !== "string" || !routes[row.routeGroup]) continue;
      const win = liveWindow({ date: day, time: row.time ?? usualTime(row) }, config.timeZone);
      const poller = livePoller({
        ask: () => fetchLive(config.live, row.key, { online: navigator.onLine !== false }),
        win, now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t),
        visible: () => document.visibilityState !== "hidden", random: Math.random,
        onAnswer: (got) => {
          if (gone) return;
          if (got.answer) live[row.key] = { answer: got.answer, receivedAt: Date.now() };
          reading(`live:${row.key}`, Boolean(got.answer));
          draw();
        },
      });
      pollers.push(poller);
      poller.open();
    }
  }

  async function readStatuses() {
    if (!statusWanted({ live: config.live, rows: rows(), today: day })) return;
    const got = await fetchStatuses({ live: config.live, region: ctx.region, date: day });
    if (gone) return;
    if (got.statuses) statuses = got.statuses;
    reading("status", got.statuses !== null);
    draw();
  }

  function armStatus() {
    clearInterval(statusTimer);
    const plan = planStatusPoll({ visible: document.visibilityState === "visible" });
    if (plan.fetchNow) readStatuses();
    statusTimer = plan.intervalMs ? setInterval(readStatuses, plan.intervalMs) : 0;
  }

  async function lock() {
    try {
      sentinel = (await navigator.wakeLock?.request?.("screen")) ?? null;
      sentinel?.addEventListener?.("release", () => { sentinel = null; });
    } catch { sentinel = null; }
  }

  // Each minute: a new day starts over; ages are written over; a waiting new version takes over when no run is near.
  async function tick() {
    if (today() !== day) {
      day = today();
      for (const p of pollers) p.stop();
      pollers = [];
      for (const k of Object.keys(live)) delete live[k];
      statuses = {};
      startPollers();
      armStatus();
    }
    draw();
    if (quietForReload({ rows: rows(), today: day, nowMs: Date.now(), timeZone: config.timeZone }) && await newerWaiting() && !gone) switchNow();
  }

  function visibility() {
    if (document.visibilityState === "hidden") { for (const p of pollers) p.hide(); return; }
    for (const p of pollers) p.resume();
    armStatus();
    if (!sentinel) lock();
    draw();
  }

  stop = () => {
    gone = true;
    for (const p of pollers) p.stop();
    clearInterval(statusTimer);
    clearInterval(redrawTimer);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("hashchange", leave);
    sentinel?.release?.().catch?.(() => {});
    sentinel = null;
    stop = null;
  };
  const leave = () => stop?.();
  window.addEventListener("hashchange", leave);
  document.addEventListener("visibilitychange", visibility);

  draw();
  startPollers();
  armStatus();
  lock();
  redrawTimer = setInterval(tick, REDRAW_MS);
}
