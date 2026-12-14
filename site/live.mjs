// The parade page's live parts: sightings, parking reports, the live read and the visibility hook.
// The glue (site/app.mjs) mounts it when a parade page is drawn and unmounts it on the next screen.
import { alongRoute } from "./lib/along.mjs";
import { isNoFix, isSlow } from "./lib/location-help.mjs";
import { showLocationHelp } from "./location-help.mjs";
import { seenUrl } from "./lib/links.mjs";
import { acceptLink, keepSighting, freshSightings } from "./lib/sightings.mjs";
import { sightingText, sightingLabel, markerText, smsText, readingLines, LIVE_WORDS, CROWD_WORDS } from "./lib/live-words.mjs";
import { fetchLive } from "./lib/live-fetch.mjs";
import { postSighting, keepOutbox, flushOutbox } from "./lib/live-outbox.mjs";
import { livePoller, keepPoller } from "./lib/live-poll.mjs";
import { pointAlong, snapSighting, routeIsAmbiguous, SIGHT_MAX_OFF } from "./lib/route-geometry.mjs";
import { parkingSpots, reportParking, parkingNote } from "./lib/parking-reports.mjs";
import { sightingsView, sightingsList, parkingLive, parkingList, writeIfChanged } from "./lib/live-views.mjs";
import { statusBanner } from "./lib/views.mjs";
import { hidesSightings } from "./lib/status.mjs";
import { liveWindow } from "./lib/live.mjs";

// What the glue gave at the last mount (the map on the page now, its small things kept on this
// phone, the spot saved by "Where I parked"); the parade on show is `current`, null between screens.
let app = null;
let state = null;
let say = () => {};
let getMap = () => null;
let store = { read: () => null, write: () => false };
let parkedSpot = () => null;
let current = null;
// The 30-second re-ageing, the live reads of the parade on show, and whether its buttons are drawn.
let sightTimer = 0;
const pollers = keepPoller();
let drawnCanSee = null;
// The last live read, per occurrence: kept in memory only. `receivedAt` is the phone's clock.
let got = { o: null, answer: null, receivedAt: 0, problem: "" };
// Your own parking reports, { o, cell, state, at }: memory only, shown until someone agrees.
let myParking = [];

// Keys on this phone, under the edition's prefix.
const keyOf = (name) => `${state.config.storagePrefix}${name}`;

// Sightings: what people saw of the front and the end, kept on this phone only (one key, a list per
// parade). A reading and its age, never an arrival time.
function readSightings(id) {
  const all = store.read(keyOf("sightings"));
  return freshSightings(all && typeof all === "object" ? all[id] : null, Date.now());
}

function keepSightingFor(id, s) {
  const all = store.read(keyOf("sightings"));
  const next = { ...(all && typeof all === "object" && !Array.isArray(all) ? all : {}) };
  for (const k of Object.keys(next)) if (readSightings(k).length === 0) delete next[k];
  next[id] = keepSighting(next[id], s, Date.now());
  return store.write(keyOf("sightings"), next);
}

const routeOf = (feature) => ({ legs: feature.properties.legs, totalMiles: feature.properties.legs.reduce((n, l) => n + (Number(l.lengthMiles) || 0), 0) });
// Miles along a loop or an out-and-back could be either way past: no claim is made there.
// Kept per route: the check walks the whole line, and every refresh and marker asks it.
const loops = new WeakMap();
const loopOf = (feature) => {
  if (!loops.has(feature)) loops.set(feature, feature.properties.directionKnown === false || routeIsAmbiguous(feature));
  return loops.get(feature);
};

// The occurrence on show today: its own date, or the date a status moved it to.
function occurrenceOf(row) {
  const s = row.liveStatus;
  if (s?.state === "moved" && s.newDate === state.today && row.date !== state.today) return { o: `${row.id}@${state.today}`, date: state.today };
  return row.date === state.today && typeof row.key === "string" ? { o: row.key, date: row.date } : null;
}

const usualTime = (row) => state.data?.events?.find((e) => e.id === row.id)?.usualTime ?? null;
const windowOf = (row, occ) => liveWindow({ date: occ.date, time: row.time ?? usualTime(row) }, state.config.timeZone);

const gotFor = (row) => {
  const occ = occurrenceOf(row);
  return occ && got.o === occ.o ? got : { o: null, answer: null, receivedAt: 0, problem: "" };
};
// On the parade page the status comes from the live read once there is one.
const statusOf = (row) => (gotFor(row).answer ? gotFor(row).answer.status : row.liveStatus ?? null);
const withLive = (row) => ({ ...row, liveStatus: statusOf(row), now: Date.now() });

// Sightings only on the day of a run that rolls: never on a cancelled or postponed one.
const canSee = (row) => row.rolling === true && occurrenceOf(row) !== null && !hidesSightings(withLive(row));
// The backend is asked only when one is set, on the parade's date, for a route with a line.
const crowdOn = (row) => Boolean(state.config.live) && canSee(row) && Boolean(state.routes[row.routeGroup]);

// The words that stand in for readings: before the window, paused, resting or a quiet failure.
function liveNote(row) {
  if (!crowdOn(row)) return "";
  const g = gotFor(row);
  if (Date.now() < windowOf(row, occurrenceOf(row)).pollFrom && !g.answer?.front && !g.answer?.end) return LIVE_WORDS.beforeWindow;
  if (g.problem) return g.problem;
  return g.answer?.rest === "paused" ? LIVE_WORDS.paused : "";
}

function liveLines(row, feature, spot) {
  const g = gotFor(row);
  if (!g.answer) return { items: [], last: [] };
  return readingLines({ answer: g.answer, receivedAt: g.receivedAt, now: Date.now(), route: routeOf(feature), spot, loop: loopOf(feature), own: readSightings(row.id) });
}

function parkFor(row) {
  const feature = state.routes[row.routeGroup];
  const occ = occurrenceOf(row);
  if (!feature || !occ) return { spots: [], note: "" };
  const g = gotFor(row);
  const mine = myParking.filter((m) => m.o === occ.o);
  return { spots: parkingSpots({ cells: g.answer?.parking ?? [], receivedAt: g.receivedAt, now: Date.now(), coords: feature.geometry.coordinates, mine }), note: parkingNote(g.problem) };
}

export const mapParking = (row) => (crowdOn(row) ? parkFor(row).spots.map((p) => ({ lon: p.lon, lat: p.lat, state: p.state, opacity: p.opacity, label: p.text })) : []);

// The saved parking spot, when it lies on this route: { miles }.
function parkedOn(feature) {
  const spot = parkedSpot();
  if (!spot) return null;
  const at = alongRoute(feature.geometry.coordinates, feature.properties.legs, { lat: spot.lat, lon: spot.lon });
  return at.offMetres <= SIGHT_MAX_OFF ? { miles: at.miles } : null;
}

function listArgs(row, feature) {
  const now = Date.now();
  const route = routeOf(feature);
  const spot = parkedOn(feature);
  const loop = loopOf(feature);
  const own = readSightings(row.id).map((s) => ({ kind: s.kind, at: s.at, send: s.from === "you", label: sightingLabel(s), text: sightingText(s, route, now, spot, !loop) }));
  const lines = liveLines(row, feature, spot);
  const items = [...own, ...lines.items.map((l) => ({ ...l, label: "" }))].sort((a, b) => b.at - a.at);
  return { items, last: lines.last, canSee: canSee(row), crowdNote: liveNote(row) };
}

function sightingsBlock(row, feature, seen) {
  if (!feature) return occurrenceOf(row) && row.rolling === true ? sightingsView({ items: [], canSee: false, note: LIVE_WORDS.noRoute }) : "";
  let note = "";
  if (seen) {
    const got = acceptLink(row.id, seen, Date.now(), routeOf(feature).totalMiles);
    if (got.old) note = "That text link is more than 6 hours old, so it is not shown or kept.";
    else if (got.sighting) keepSightingFor(row.id, got.sighting);
  }
  drawnCanSee = canSee(row);
  return sightingsView({ ...listArgs(row, feature), note, shared: crowdOn(row) });
}

export function mapSightings(row, feature) {
  const now = Date.now();
  const route = routeOf(feature);
  const lines = liveLines(row, feature, null).items.map((l) => ({ ...l, from: "crowd" }));
  return [...readSightings(row.id), ...lines].map((s) => {
    const [lon, lat] = pointAlong(feature.geometry.coordinates, feature.properties.legs, s.miles);
    return { lon, lat, kind: s.kind, text: markerText(s, now), label: s.from === "crowd" ? s.text : sightingText(s, route, now, null, !loopOf(feature)) };
  });
}

// The banner under the date card follows the live read: written, changed or taken away in place.
function refreshBanner() {
  const html = statusBanner(withLive(current));
  const el = app.querySelector("[data-status-banner]");
  if (el && !html) el.remove();
  else if (el) writeIfChanged(el, html.replace(/^<p[^>]*>|<\/p>$/g, ""));
  else if (html) app.querySelector(".ticket.date")?.insertAdjacentHTML("afterend", html);
}

function refreshSightings() {
  if (!current) return;
  const feature = state.routes[current.routeGroup];
  if (!feature) return;
  const section = app.querySelector("[data-sightings]");
  // A cancelled status takes the buttons away: the whole section is drawn again, once.
  if (section && canSee(current) !== drawnCanSee) {
    section.outerHTML = sightingsBlock(current, feature, null);
  } else {
    writeIfChanged(app.querySelector("[data-sightings-list]"), sightingsList(listArgs(current, feature)));
  }
  getMap()?.setSightings?.(mapSightings(current, feature));
}

function refreshParking() {
  if (!current) return;
  writeIfChanged(app.querySelector("[data-park-list]"), parkingList(parkFor(current)));
  getMap()?.setParking?.(mapParking(current));
}

function refresh() {
  if (!current) return;
  refreshBanner();
  refreshSightings();
  refreshParking();
}

function took(occ, answered) {
  if (!current || occurrenceOf(current)?.o !== occ.o) return;
  const kept = got.o === occ.o ? got.answer : null;
  got = { o: occ.o, answer: answered.answer ?? kept, receivedAt: answered.answer ? Date.now() : got.receivedAt, problem: answered.problem ?? "" };
  refresh();
  flushLate();
}

// Late sightings: kept while there is no signal, sent on signal, on return and on each poll.
let flushing = false;
const sameEntry = (a) => (b) => a.o === b.o && a.what === b.what && a.seenAt === b.seenAt;

async function flushLate() {
  if (flushing || !state?.config?.live || navigator.onLine === false) return;
  const box = store.read(keyOf("live-outbox"));
  if (!Array.isArray(box) || box.length === 0) return;
  flushing = true;
  try {
    const out = await flushOutbox(state.config.live, box, Date.now());
    for (const e of out.sent) keepSightingFor(e.parade, { parade: e.parade, kind: e.what, miles: e.miles, at: e.seenAt, from: "you", sent: true });
    const done = [...out.answered, ...out.dropped];
    const now = store.read(keyOf("live-outbox"));
    store.write(keyOf("live-outbox"), (Array.isArray(now) ? now : []).filter((e) => !done.some(sameEntry(e))));
    if (out.sent.length && current) pollers.poller?.refresh();
  } finally { flushing = false; }
}

function keepLate(row, occ, s) {
  const box = keepOutbox(store.read(keyOf("live-outbox")), { parade: row.id, o: occ.o, what: s.kind, miles: s.miles, seenAt: s.at });
  say(store.write(keyOf("live-outbox"), box) ? LIVE_WORDS.noSignal : CROWD_WORDS.notSent);
}

// Sends one parking report from where the phone is. Asked for only on the tap; rounded before it goes.
// Parking reports are not kept for later.
function reportParkingHere(row, which) {
  const feature = state.routes[row.routeGroup];
  if (!feature || !crowdOn(row)) return;
  if (navigator.onLine === false) return say("No signal, so the report was not sent.");
  if (!navigator.geolocation) return say("Your phone did not give a position.");
  say("Asking your phone for its position.");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      if (current !== row) return;
      const occ = occurrenceOf(row);
      const sent = await reportParking(state.config.live, feature.geometry.coordinates, occ.o, { lat: pos.coords.latitude, lon: pos.coords.longitude }, which);
      if (sent.problem) say(sent.problem);
      else if (sent.sent) {
        say(sent.sent);
        myParking = [...myParking.filter((m) => !(m.o === occ.o && m.cell === sent.cell)), { o: occ.o, cell: sent.cell, state: which, at: Date.now() }];
        if (current === row) pollers.poller?.refresh();
      }
    },
    (err) => (isNoFix(err) ? showLocationHelp(() => reportParkingHere(row, which), { slow: isSlow(err) }) : say("Your position could not be found.")),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// Sends your own sighting to the backend: always the public call. With no signal it waits in the
// outbox for up to 20 minutes; a refusal is one quiet line.
async function shareWithCrowd(row, sighting) {
  if (!crowdOn(row)) return;
  const occ = occurrenceOf(row);
  if (navigator.onLine === false) return keepLate(row, occ, sighting);
  const sent = await postSighting(state.config.live, { o: occ.o, what: sighting.kind, miles: sighting.miles });
  if (sent.unsent) return keepLate(row, occ, sighting);
  if (sent.problem) return say(sent.problem);
  keepSightingFor(row.id, { ...sighting, sent: true });
  say("Saved on this phone and sent to the sightings service.");
  // Ask again now: the answer on show was taken before yours went, so until the next poll it would
  // neither include yours nor be safe to take yours out of.
  if (current === row) pollers.poller?.refresh();
}

function seeParade(row, kind) {
  const feature = state.routes[row.routeGroup];
  if (!feature) return;
  const refused = () => say("Your phone did not give a position.");
  if (!navigator.geolocation) return refused();
  say("Asking your phone for its position.");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (current !== row) return;
      const snapped = snapSighting(feature.geometry.coordinates, feature.properties.legs, { lat: pos.coords.latitude, lon: pos.coords.longitude }, kind, row.id, Date.now());
      if (snapped.problem) { say(snapped.problem); return; }
      if (!keepSightingFor(row.id, snapped.sighting)) { say("This phone would not save the sighting."); return; }
      say("Saved on this phone.");
      refreshSightings();
      shareWithCrowd(row, snapped.sighting);
    },
    (err) => (isNoFix(err) ? showLocationHelp(() => seeParade(row, kind), { slow: isSlow(err) }) : say("Your position could not be found.")),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// Passes your own sighting on by text: the share sheet, or the messages app with the words filled in.
async function sendSighting(row, kind) {
  const feature = state.routes[row.routeGroup];
  const mine = feature ? readSightings(row.id).find((s) => s.kind === kind && s.from === "you") : null;
  if (!mine) return;
  const link = new URL(seenUrl(state.config, row.id, kind, mine.miles, Math.floor(mine.at / 60000)), location.href).href;
  const text = smsText(mine, routeOf(feature), link, state.config.timeZone);
  if (navigator.share) {
    try { await navigator.share({ title: row.name, text }); } catch { /* the person closed the sheet */ }
    return;
  }
  location.href = `sms:?&body=${encodeURIComponent(text)}`;
}

// Returns { sightings, parkLive } HTML for the page to place.
export function mount({ row, feature, seen, app: root, state: page, say: tell, getMap: map, store: kept, parkedSpot: spot }) {
  app = root;
  state = page;
  say = tell;
  getMap = map;
  store = kept;
  parkedSpot = spot;
  current = row;
  return {
    sightings: sightingsBlock(row, feature, seen),
    parkLive: feature && crowdOn(row) ? parkingLive({ canReport: true, ...parkFor(row) }) : "",
  };
}

// After the page is drawn: the words are re-aged on a timer, and the backend read once, then polled
// near roll time while the page is in front. A redraw of the same parade keeps its reads.
export function start() {
  const row = current;
  sightTimer = setInterval(refresh, 30000);
  if (crowdOn(row)) {
    const occ = occurrenceOf(row);
    pollers.take(occ.o, () => livePoller({
      ask: () => fetchLive(state.config.live, occ.o, { online: navigator.onLine !== false }),
      win: windowOf(row, occ), now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t),
      visible: () => document.visibilityState !== "hidden", random: Math.random, onAnswer: (answered) => took(occ, answered),
    }));
  }
  refresh();
  flushLate();
}

export function unmount() {
  clearInterval(sightTimer);
  sightTimer = 0;
  pollers.park();
  current = null;
}

export function see(kind) { if (current) seeParade(current, kind); }
export function send(kind) { if (current) sendSighting(current, kind); }
export function parkReport(which) { if (current) reportParkingHere(current, which); }

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { pollers.poller?.hide(); return; }
  pollers.poller?.resume();
  flushLate();
});
window.addEventListener("online", flushLate);
