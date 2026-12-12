// The parade page's live parts: sightings, parking reports, the polling and the visibility hook.
// The glue (site/app.mjs) mounts it when a parade page is drawn and unmounts it on the next screen.
import { alongRoute } from "./lib/along.mjs";
import { seenHash } from "./lib/links.mjs";
import { sightingText, sightingLabel, markerText, pointAlong, snapSighting, acceptLink, keepSighting, freshSightings, smsText, fetchCrowd, postCrowd, withoutYours, SIGHT_MAX_OFF } from "./lib/sightings.mjs";
import { fetchParking, reportParking, ageParking } from "./lib/parking-reports.mjs";
import { sightingsView, sightingsList, parkingLive, parkingList } from "./lib/live-views.mjs";
import { hidesSightings } from "./lib/status.mjs";

// What the glue gave at the last mount; the parade on show is `current`, null between screens.
let app = null;
let state = null;
let say = () => {};
let getMap = () => null; // the map on the page now, if any
let store = { read: () => null, write: () => false }; // the glue's small things kept on this phone
let parkedSpot = () => null; // the spot saved by "Where I parked", or null
let current = null;
let sightTimer = 0; // refreshes the ages on a parade page every 30 seconds
let crowdTimer = 0; // asks the backend for the crowd's sightings every 60 seconds, when there is one
let crowd = { parade: null, list: [], note: "" }; // what the backend last said: kept in memory only
let parkReports = { parade: null, list: [], note: "" }; // the parking reports the backend last gave: memory only

// Sightings: what people saw of the front and the end, kept on this phone only (one key, a list per
// parade). A reading and its age, never an arrival time.
const SIGHT_KEY = "mambo-sightings";

function readSightings(id) {
  const all = store.read(SIGHT_KEY);
  return freshSightings(all && typeof all === "object" ? all[id] : null, Date.now());
}

function keepSightingFor(id, s) {
  const all = store.read(SIGHT_KEY);
  const next = { ...(all && typeof all === "object" && !Array.isArray(all) ? all : {}) };
  for (const k of Object.keys(next)) if (readSightings(k).length === 0) delete next[k];
  next[id] = keepSighting(next[id], s, Date.now());
  return store.write(SIGHT_KEY, next);
}

const routeOf = (feature) => ({ legs: feature.properties.legs, totalMiles: feature.properties.legs.reduce((n, l) => n + (Number(l.lengthMiles) || 0), 0) });

const parkFor = (row) => (parkReports.parade === row.id ? { list: ageParking(parkReports.list, Date.now()), note: parkReports.note } : { list: [], note: "" });

export const mapParking = (row) => (crowdOn(row) ? parkFor(row).list.map((p) => ({ lon: p.lon, lat: p.lat, state: p.state, opacity: p.opacity, label: p.text })) : []);

// The saved parking spot, when it lies on this route: { miles }.
function parkedOn(feature) {
  const spot = parkedSpot();
  if (!spot) return null;
  const at = alongRoute(feature.geometry.coordinates, feature.properties.legs, { lat: spot.lat, lon: spot.lon });
  return at.offMetres <= SIGHT_MAX_OFF ? { miles: at.miles } : null;
}

// The crowd's sightings for this parade (never kept on the phone), and the words for a failed ask.
const crowdFor = (row) => (crowd.parade === row.id ? crowd : { list: [], note: "" });
// Sightings only on the day of a run that rolls: never on a cancelled or postponed one.
const canSee = (row) => row.rolling === true && row.date === state.today && !hidesSightings(row);
// The backend is asked only when one is set, on the parade's date.
const crowdOn = (row) => Boolean(state.config.live) && canSee(row);

function sightingItems(row, feature) {
  const now = Date.now();
  const route = routeOf(feature);
  const spot = parkedOn(feature);
  return freshSightings([...readSightings(row.id), ...withoutYours(crowdFor(row).list, readSightings(row.id))], now).map((s) => ({ kind: s.kind, send: s.from === "you", label: s.from === "crowd" ? "" : sightingLabel(s), text: sightingText(s, route, now, spot, feature.properties.directionKnown) }));
}

function sightingsBlock(row, feature, seen) {
  let note = "";
  if (seen) {
    const got = acceptLink(row.id, seen, Date.now(), routeOf(feature).totalMiles);
    if (got.old) note = "That text link is more than 6 hours old, so it is not shown or kept.";
    else if (got.sighting) keepSightingFor(row.id, got.sighting);
  }
  return sightingsView({ items: sightingItems(row, feature), canSee: canSee(row), note, crowdNote: crowdFor(row).note, shared: crowdOn(row) });
}

export function mapSightings(row, feature) {
  const now = Date.now();
  const route = routeOf(feature);
  return freshSightings([...readSightings(row.id), ...withoutYours(crowdFor(row).list, readSightings(row.id))], now).map((s) => {
    const [lon, lat] = pointAlong(feature.geometry.coordinates, feature.properties.legs, s.miles);
    return { lon, lat, kind: s.kind, text: markerText(s, now), label: sightingText(s, route, now, null) };
  });
}

function refreshSightings() {
  const list = app.querySelector("[data-sightings-list]");
  if (!current || !list) return;
  const feature = state.routes[current.routeGroup];
  if (!feature) return;
  list.innerHTML = sightingsList({ items: sightingItems(current, feature), canSee: canSee(current), crowdNote: crowdFor(current).note });
  getMap()?.setSightings?.(mapSightings(current, feature));
}

function refreshParking() {
  const list = app.querySelector("[data-park-list]");
  if (!current || !list) return;
  list.innerHTML = parkingList({ spots: parkFor(current).list, note: parkFor(current).note });
  getMap()?.setParking?.(mapParking(current));
}

// Asks the backend for the pooled sightings. Quiet: no signal, a hidden page or a failure changes
// nothing but a line of words; the phone's own sightings stay.
async function pollCrowd(row) {
  if (document.visibilityState === "hidden" || navigator.onLine === false) return;
  pollParking(row);
  const got = await fetchCrowd(state.config.live, row.id, Date.now());
  if (current !== row) return;
  crowd = { parade: row.id, list: got.sightings ?? crowdFor(row).list, note: got.problem ?? "" };
  refreshSightings();
}

// The same call rhythm and timeout as the sightings: one more quiet ask on the parade page.
async function pollParking(row) {
  const feature = state.routes[row.routeGroup];
  if (!feature) return;
  const got = await fetchParking(state.config.live, feature.geometry.coordinates, Date.now());
  if (current !== row) return;
  parkReports = { parade: row.id, list: got.spots ?? (parkReports.parade === row.id ? parkReports.list : []), note: got.problem ?? "" };
  refreshParking();
}

// Sends one parking report from where the phone is. Asked for only on the tap; rounded before it goes.
function reportParkingHere(row, which) {
  const feature = state.routes[row.routeGroup];
  if (!feature || !crowdOn(row)) return;
  if (navigator.onLine === false) return say("No signal, so the report was not sent.");
  if (!navigator.geolocation) return say("Your phone did not give a position.");
  say("Asking your phone for its position.");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      if (current !== row) return;
      const got = await reportParking(state.config.live, feature.geometry.coordinates, { lat: pos.coords.latitude, lon: pos.coords.longitude }, which);
      if (got.problem) say(got.problem);
      else if (got.sent) { say(got.sent); pollParking(row); }
    },
    (err) => say(err?.code === 1 ? "Location is turned off for this page." : "Your position could not be found."),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// Sends your own sighting to the backend, once. A failure is one quiet line; nothing retries.
async function shareWithCrowd(row, sighting) {
  if (!crowdOn(row) || navigator.onLine === false) return;
  const got = await postCrowd(state.config.live, sighting);
  if (got.problem) say(got.problem);
  else if (got.sent) {
    keepSightingFor(row.id, { ...sighting, sent: true });
    say("Saved on this phone and sent to the sightings service.");
    // Ask for the count again now: the one on show was taken before yours went, so until the next
    // poll it would neither include yours nor be safe to take yours out of.
    if (current === row) pollCrowd(row);
  }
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
      const got = snapSighting(feature.geometry.coordinates, feature.properties.legs, { lat: pos.coords.latitude, lon: pos.coords.longitude }, kind, row.id, Date.now());
      if (got.problem) { say(got.problem); return; }
      if (!keepSightingFor(row.id, got.sighting)) { say("This phone would not save the sighting."); return; }
      say("Saved on this phone.");
      refreshSightings();
      shareWithCrowd(row, got.sighting);
    },
    (err) => say(err?.code === 1 ? "Location is turned off for this page." : "Your position could not be found."),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// Passes your own sighting on by text: the share sheet, or the messages app with the words filled in.
async function sendSighting(row, kind) {
  const feature = state.routes[row.routeGroup];
  const mine = feature ? readSightings(row.id).find((s) => s.kind === kind && s.from === "you") : null;
  if (!mine) return;
  const link = new URL(seenHash(row.id, kind, mine.miles, Math.floor(mine.at / 60000)), location.href).href;
  const text = smsText(mine, routeOf(feature), link, state.config.timeZone);
  if (navigator.share) {
    try { await navigator.share({ title: row.name, text }); } catch { /* the person closed the sheet */ }
    return;
  }
  location.href = `sms:?&body=${encodeURIComponent(text)}`;
}

// Takes the parade page in hand and returns its two blocks as HTML, for the page to place:
// { sightings, parkLive }, both empty when the route has no line to measure along.
// `seen` is a sighting link from the address, kept when it is fresh.
export function mount({ row, feature, seen, app: root, state: page, say: tell, getMap: map, store: kept, parkedSpot: spot }) {
  app = root;
  state = page;
  say = tell;
  getMap = map;
  store = kept;
  parkedSpot = spot;
  current = row;
  return {
    sightings: feature ? sightingsBlock(row, feature, seen) : "",
    parkLive: feature && crowdOn(row) ? parkingLive({ canReport: true, spots: parkFor(row).list, note: parkFor(row).note }) : "",
  };
}

// After the page is drawn: the ages are refreshed on a timer, and the backend asked when there is one.
export function start() {
  const row = current;
  sightTimer = setInterval(() => { refreshSightings(); refreshParking(); }, 30000);
  if (crowdOn(row)) { crowdTimer = setInterval(() => pollCrowd(row), 60000); pollCrowd(row); }
}

export function unmount() {
  clearInterval(sightTimer);
  clearInterval(crowdTimer);
  sightTimer = 0;
  crowdTimer = 0; // the visibility check reads it as "polling now"
  current = null;
}

export function see(kind) { if (current) seeParade(current, kind); }
export function send(kind) { if (current) sendSighting(current, kind); }
export function parkReport(which) { if (current) reportParkingHere(current, which); }

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && current && crowdTimer && crowdOn(current)) pollCrowd(current); });
