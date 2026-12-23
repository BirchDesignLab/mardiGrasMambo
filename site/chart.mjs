// Every map on the page. Each [data-map-host] gets the same drawn map (lib/chart.mjs), the same bar and the same
// fingers: up and down scrolls the page, sideways moves the map, Pan hands over the whole surface. All share one
// position reading (site/locate.mjs). At most one street background (site/map.mjs) slides under the map in view.
import { chartSvg, fit, inView, keepNear, layerOf, LAYERS, nudge, unplace, zoomAt, boundsOf } from "./lib/chart.mjs";
import { fromWorld, metresPerUnit, passesNear, ROUGH_METRES, toWorld, traced } from "./lib/passes.mjs";
import { distanceWords } from "./lib/distance-words.mjs";
import { alongRoute } from "./lib/along.mjs";
import { fixAgeText, STALE_FIX_MS } from "./lib/tools.mjs";
import { locationHelp } from "./lib/location-help.mjs";
import { routeHash } from "./lib/links.mjs";
import { whereNote } from "./lib/boxed-in.mjs";
import { mapWords } from "./lib/map-legend.mjs";
import { esc } from "./lib/views.mjs";
import { thisPlatform } from "./location-help.mjs";
import { fix, locate, onFix, stopLocating } from "./locate.mjs";

let ctx = null; // what the glue gives: { cams, car, base, open, say } (site/app.mjs)
let charts = [];
let base = null; // { chart, handle }: the street background and the map it is under
let ticking = 0;
let shown; // the address the maps were last put on: the same page drawn again keeps its dot

const FAR_METRES = 3200; // two miles off the line, a dot says nothing about it
const button = (what, words, extra = "") => `<button type="button" data-map="${what}"${extra}>${words}</button>`;

function make(host) {
  const { mapHost: kind, parade, step } = host.dataset;
  const info = ctx.about(parade, kind) ?? {};
  const { row = null, feature = null, steps = null } = info;
  const c = { host, kind, row, feature, steps, step: Number(step) || null, key: `${kind}:${parade ?? ""}`, pan: false, pin: false, wide: false, layer: null, follow: false, clean: host.dataset.print === "clean" };
  c.world = feature ? traced(feature) : null;
  const title = c.world ? `<b>${esc(feature.properties.year)} route</b><span>${esc(feature.properties.lengthMiles.toFixed(2))} miles</span>` : `<b>My car</b><span>Only on this phone</span>`;
  const layers = ["layers", "parking"].includes(kind) ? Object.entries(LAYERS).filter(([name]) => (name === "walk" ? ctx.hasStreets(c) : layerOf(name, feature, info))) : [];
  host.innerHTML = `<div class="chart" data-kind="${kind}" data-base="outline">
<div class="chart-rail">${button("pan", "Pan", ` aria-pressed="false"`)}<div class="chart-name">${title}</div>${button("expand", "Expand", ` aria-pressed="false"`)}</div>
${layers.length ? `<div class="chart-layers" role="group" aria-label="Show on the map">${button("layer", "Route", ` data-layer="" aria-pressed="true"`)}${layers.map(([name, words]) => button("layer", words, ` data-layer="${name}" aria-pressed="false"`)).join("")}</div>` : ""}
<div class="chart-view"><div class="chart-base" aria-hidden="true"></div><svg class="chart-svg" role="img" aria-label="${esc(row ? `Map of the ${row.name} route` : "Map of your car")}"></svg><div class="chart-cross" hidden aria-hidden="true"></div></div><p class="chart-credit"><a href="https://www.openstreetmap.org/copyright" rel="noopener">© OpenStreetMap contributors</a></p>
<div class="chart-bar">${button("me", "Locate me")}${button("out", "−", ` aria-label="Zoom out"`)}${button("in", "+", ` aria-label="Zoom in"`)}${button("fit", feature ? "Fit route" : "Fit all")}</div>
<div class="chart-pad" hidden role="group" aria-label="Move the map">${[["left", "←"], ["up", "↑"], ["down", "↓"], ["right", "→"]].map(([to, sign]) => button("move", sign, ` data-to="${to}" aria-label="Move ${to}"`)).join("")}</div>
<p class="chart-key"></p>
<div class="chart-pin" hidden></div><div class="chart-note" role="status"></div><div class="chart-help"></div><div class="chart-passes"></div><div class="chart-more"></div></div>`;
  c.el = host.firstElementChild;
  c.view = c.el.querySelector(".chart-view");
  c.svg = c.el.querySelector("svg");
  c.info = info;
  fingers(c);
  return c;
}

const part = (c, name) => c.el.querySelector(`:scope > .chart-${name}`) ?? c.view.querySelector(`.chart-${name}`);
const write = (c, name, html) => { const el = part(c, name); if (el.dataset.was !== html) { el.dataset.was = html; el.innerHTML = html; } };
const here = () => (fix.here ? { ...fix.here, age: Date.now() - fix.here.at } : null);
// A card or a poster is made to hand on: it never shows this phone's car or sign, and its dot only once asked for
// on that page (see mount). What prints or is copied is a drawing of its own, with the route alone.
const marksOf = (c) => (c.clean ? [] : ctx.marks(c));

// What "Fit" shows: the route, or with none the car, the person and the area's own box.
function subject(c) {
  if (c.world) return c.world.points;
  const pts = marksOf(c).map((m) => toWorld(m.at));
  const h = here();
  if (h) pts.push(toWorld([h.lon, h.lat]));
  if (pts.length) return pts;
  const box = ctx.area();
  return box ? [toWorld([box[0], box[1]]), toWorld([box[2], box[3]])] : [toWorld([-90, 30.2])];
}

function measure(c) {
  const r = c.view.getBoundingClientRect();
  c.size = { w: Math.max(120, r.width), h: Math.max(120, r.height) };
}
function home(c) { return fit(subject(c), c.size); }

const camOf = (c) => {
  c.cam ??= ctx.cams()[c.key] ?? home(c);
  return c.cam;
};
function look(c, cam) {
  const [w, n, e, s] = boundsOf([...subject(c), ...marksOf(c).map((m) => toWorld(m.at))]);
  const room = 3000 / metresPerUnit(30);
  const me = here();
  const box = [w - room, n - room, e + room, s + room];
  const at = me && toWorld([me.lon, me.lat]);
  c.cam = !c.feature && at ? keepNear(cam, boundsOf([[box[0], box[1]], [box[2], box[3]], at])) : keepNear(cam, box);
  ctx.cams()[c.key] = c.cam;
  draw(c);
}

// The window, the text size or the column changed a map's size. One nobody has moved is fitted again; a moved one
// keeps its place. A map that is not shown (print) is left alone.
function resized(seen) {
  for (const c of charts) {
    if (!seen.some((e) => e.target === c.view) || !c.view.offsetWidth) continue;
    const { w, h } = c.size, cam = ctx.cams()[c.key];
    measure(c);
    if (w === c.size.w && h === c.size.h) continue;
    if (cam) look(c, cam);
    else { c.cam = home(c); draw(c); }
    if (base?.chart === c) base.handle?.resize();
  }
}

const queue = new Set();
function draw(c) {
  if (queue.size === 0) requestAnimationFrame(() => { const all = [...queue]; queue.clear(); all.forEach(paint); });
  queue.add(c);
}

const offRoute = (c, h) => (c.feature ? alongRoute(c.feature.geometry.coordinates, c.feature.properties.legs, h).offMetres : 0);

function paint(c) {
  if (!c.host.isConnected) return;
  const { size } = c;
  const cam = camOf(c);
  const h = here();
  c.away = h ? offRoute(c, h) : 0;
  const me = h && c.away < FAR_METRES ? { at: [h.lon, h.lat], metres: h.accuracy, old: h.age >= STALE_FIX_MS } : null;
  const mpu = metresPerUnit(fromWorld([cam.x, cam.y])[1]);
  c.svg.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`);
  const streets = base?.chart === c && base.handle;
  c.el.dataset.base = streets ? "streets" : "outline";
  c.svg.innerHTML = chartSvg({ cam, size, feature: c.feature, steps: c.steps, selected: c.step, bare: !streets, layer: c.layer, marks: marksOf(c), me, mpu });
  if (streets) base.handle.look(fromWorld([cam.x, cam.y]), cam.z);
  part(c, "cross").hidden = !c.pin;
  words(c, me);
}

const TROUBLE = {
  asking: "Asking your phone for its position.",
  unavailable: "Your position could not be found. Try again in the open, and check that Location is on.",
};
function words(c, me) {
  const h = here();
  const shown = Boolean(me);
  const old = me?.old;
  c.el.querySelector("[data-map='me']").textContent = shown ? (old ? "Last position" : "Recenter") : "Locate me";
  let note = "";
  if (h && !shown) note = `You are ${distanceWords(c.away)} from this route, so you are not on this map.`;
  else if (shown) {
    const seen = inView(c.cam, c.size, toWorld(me.at));
    note = `<b>${old ? "Last position" : "You"}${seen ? "" : ", off screen"}</b> ${h.age < 10000 ? "just now" : old ? `about ${fixAgeText(h.age)} ago` : "less than a minute ago"}, within ${esc(distanceWords(h.accuracy).replace("about ", ""))}.`;
    if (old) note += " Old reading. Tap Refresh.";
    else if (h.accuracy > ROUGH_METRES) note += " Too broad to pick a street.";
    else if (["layers", "parking"].includes(c.kind)) note += ` ${whereNote(c.feature.properties.boxedIn?.streets, c.feature.geometry.coordinates, [h.lon, h.lat])}`;
  }
  const trouble = fix.state in TROUBLE ? TROUBLE[fix.state] : "";
  const bare = c.failed ? "The streets could not be loaded. The route still shows." : "";
  write(c, "note", [note, trouble, bare].filter(Boolean).join(" "));
  write(c, "key", ["layers", "parking"].includes(c.kind) ? mapWords(c.feature, c.shown) : "");
  const refused = c.kind !== "car" && (fix.state === "denied" || fix.state === "slow"); // the car page has its own panel
  write(c, "help", refused && c.asked ? `<p>${fix.state === "slow" ? "Still looking for your position." : "Location is off for this page."} ${c.feature ? "The route still works without it." : "Your saved pin has not moved."}</p><div class="chart-more">${button("again", "Try again")}${button("hide", "Use map only")}</div><details><summary>How to turn it on</summary>${locationHelp({ platform: thisPlatform(), canPin: true, slow: fix.state === "slow", bare: true })}</details>` : "");
  write(c, "passes", c.kind === "route" && shown && !old ? passWords(c, h) : "");
  const more = [];
  if (c.step && c.feature && !c.clean && ctx.cams()[c.key]) more.push(button("street", "My street"));
  for (const m of marksOf(c)) if (m.go) more.push(button("mark", esc(m.go), ` data-kind="${m.kind}"`));
  if (c.failed) more.push(button("streets", "Load streets"));
  if (shown) more.push(button("again", "Refresh"), button("hide", "Hide me"));
  if (["car", "layers", "parking"].includes(c.kind) && !c.pin) more.push(button("pin", ctx.car() ? "Move my car pin" : "Pin my car here"));
  write(c, "more", more.join(""));
}

// The stretches beside the person, in route order. It says which way each goes, never when.
function passWords(c, h) {
  if (!c.steps?.trusted) return "";
  const { kind, near } = passesNear(c.feature, c.steps, h);
  if (kind === "none") return "";
  if (kind === "several") return "<p>More than one stretch is close to you. Check the cross street.</p>";
  const { steps } = c.steps;
  const links = near.map(({ n }, i) => {
    const s = steps[n - 1];
    return `<a href="${routeHash(c.row.id, n)}" data-action="step"${n === c.step ? ` aria-current="true"` : ""}><b>${kind === "twice" ? (i ? "Later" : "First") : "Here"}</b><span>${esc(s.street)}<small>toward ${esc(s.to)}</small></span></a>`;
  });
  return `<p><b>${kind === "twice" ? "It passes twice near you." : "Your stretch"}</b> Route order only. No float is tracked.</p>${links.join("")}`;
}

function setPan(c, on) {
  c.pan = on;
  c.el.dataset.pan = on ? "on" : "";
  const b = c.el.querySelector("[data-map='pan']");
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "Done" : "Pan";
  part(c, "pad").hidden = !on;
}

// Expand keeps the same map, camera and place on the page: it only takes the whole screen until Return.
function setWide(c, on) {
  if (c.wide === on) return;
  c.wide = on;
  if (on) c.scroll = window.scrollY;
  c.el.dataset.wide = on ? "on" : "";
  document.documentElement.classList.toggle("map-wide", on);
  // Full screen, the map is the only thing a finger, a key or a screen reader can reach.
  if (on) {
    c.quiet = [];
    for (let el = c.el; el !== document.body; el = el.parentElement) c.quiet.push(...[...el.parentElement.children].filter((q) => q !== el && !q.inert && q.id !== "status"));
  }
  for (const q of c.quiet ?? []) q.inert = on;
  const b = c.el.querySelector("[data-map='expand']");
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "Return" : "Expand";
  const cam = c.cam;
  measure(c);
  look(c, cam);
  if (base?.chart === c) base.handle?.resize();
  if (!on) window.scrollTo(0, c.scroll);
  b.focus({ preventScroll: true });
}

// Further out than this a fingertip covers blocks, so no car is pinned from there.
const PIN_ZOOM = 15;
function setPin(c, on, done = "") {
  if (on && camOf(c).z < PIN_ZOOM) {
    // The car or the person, whichever is near this map: a car left in another town is no place to start.
    const at = [ctx.car(), here()].find((p) => p && offRoute(c, p) < FAR_METRES);
    if (at) centerOn(c, toWorld([at.lon, at.lat]));
  }
  c.pin = on;
  setPan(c, on);
  const el = part(c, "pin");
  el.hidden = !on && !done;
  delete el.dataset.was;
  write(c, "pin", on ? `<p><b>${ctx.car() ? "Move the car pin" : "Pin your car"}</b> Tap the spot, or move the map to put it under the cross. Then confirm.</p><div class="chart-more">${button("pin-here", "Pin at the cross")}${button("pin-off", "Cancel")}</div>` : done ? `<p>${esc(done)}</p><div class="chart-more">${button("pin-undo", "Undo")}</div>` : "");
  draw(c);
}

function centerOn(c, at, z = 16) { look(c, { x: at[0], y: at[1], z: Math.max(z, c.cam.z) }); }

function act(c, el) {
  const what = el.dataset.map;
  const h = here();
  if (what === "in" || what === "out") look(c, zoomAt(camOf(c), c.size, what === "in" ? 0.75 : -0.75));
  else if (what === "fit") { delete ctx.cams()[c.key]; c.cam = home(c); draw(c); }
  else if (what === "pan") { if (c.pin && c.pan) setPin(c, false); else setPan(c, !c.pan); }
  else if (what === "expand") setWide(c, !c.wide);
  else if (what === "move") { const d = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[el.dataset.to]; look(c, nudge(camOf(c), d[0] * c.size.w * 0.25, d[1] * c.size.h * 0.25)); }
  else if (what === "street") { const pts = c.world.stretches[c.step - 1]; if (pts?.length) look(c, fit(pts, c.size, 50)); }
  else if (what === "mark") { const m = marksOf(c).find((q) => q.kind === el.dataset.kind); if (m) centerOn(c, toWorld(m.at)); }
  else if (what === "me" && h && c.away < FAR_METRES && fix.state !== "denied") centerOn(c, toWorld([h.lon, h.lat]));
  else if (what === "me" || what === "again") { c.asked = true; c.follow = true; locate(); refresh(); }
  else if (what === "hide") { stopLocating(); refresh(); }
  else if (what === "streets") use(c);
  else if (what === "layer") pickLayer(c, el);
  else if (what === "pin") setPin(c, true);
  else if (what === "pin-off") setPin(c, false);
  else if (what === "pin-here" && c.cam.z < PIN_ZOOM) { look(c, { ...c.cam, z: 16 }); ctx.say("Closer now. Put the spot under the cross, then pin it."); }
  else if (what === "pin-here") {
    const [lon, lat] = fromWorld([c.cam.x, c.cam.y]);
    if (ctx.pinCar({ lat, lon })) setPin(c, false, "Car pin saved on this phone.");
  } else if (what === "pin-undo") { ctx.undoCar(); setPin(c, false); }
  if (["pin", "pin-off", "pin-here", "pin-undo", "again", "hide"].includes(what)) {
    c.el.querySelector(what === "pin" ? "[data-map='pin-here']" : what === "pin-here" ? `[data-map='pin-${c.pin ? "here" : "undo"}']` : what === "again" || what === "hide" ? "[data-map='me']" : "[data-map='pin']")?.focus({ preventScroll: true });
  }
}

async function pickLayer(c, el) {
  const name = el.dataset.layer;
  for (const b of c.el.querySelectorAll("[data-layer]")) b.setAttribute("aria-pressed", String(b === el));
  c.layer = null;
  c.shown = name;
  if (name) {
    let rings = [];
    if (name === "walk") {
      try { rings = (await import("./map.mjs")).ringLines(c.feature.geometry.coordinates); } catch { ctx.say("Walking distances need the saved map."); }
    }
    c.layer = layerOf(name, c.feature, { ...c.info, rings });
    if (c.layer) { const pts = [...c.layer.lines.flatMap((l) => l.line), ...c.layer.marks.map((m) => m.at)].map(toWorld); if (pts.length) look(c, fit([...c.world.points, ...pts], c.size)); }
  }
  draw(c);
}

// One finger or the mouse moves the map, two zoom it. The browser keeps a vertical swipe for the page
// (touch-action: pan-y, in the stylesheet) and then cancels the pointer, so nothing here has to guess.
function fingers(c) {
  const down = new Map();
  let moved = 0;
  let free = false; // this gesture is the map's
  const at = (e) => { const r = c.view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const spread = () => { const [a, b] = [...down.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
  c.view.addEventListener("pointerdown", (e) => {
    if (e.target.closest("a") || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (down.size === 0) { moved = 0; free = false; }
    down.set(e.pointerId, at(e));
    use(c);
  });
  c.view.addEventListener("pointermove", (e) => {
    if (!down.has(e.pointerId)) return;
    const was = down.get(e.pointerId);
    const now = at(e);
    if (down.size === 1) {
      const dx = now[0] - was[0], dy = now[1] - was[1];
      moved = Math.max(moved, Math.hypot(dx, dy));
      // Until the finger has clearly gone sideways this may still be a scroll, which is the page's.
      if (!free && moved < (e.pointerType === "mouse" ? 4 : 9)) return;
      if (!free && e.pointerType === "touch" && !(c.pan || c.wide) && Math.abs(dy) > Math.abs(dx)) return;
      free = true;
      c.view.setPointerCapture(e.pointerId);
      down.set(e.pointerId, now);
      look(c, nudge(camOf(c), dx, dy));
    } else {
      const a = spread();
      down.set(e.pointerId, now);
      const b = spread();
      moved += 10;
      look(c, zoomAt(nudge(camOf(c), b.m[0] - a.m[0], b.m[1] - a.m[1]), c.size, Math.log2(b.d / a.d), b.m));
    }
  });
  const up = (e) => {
    if (!down.delete(e.pointerId)) return;
    // A tap never moves the car. In pin mode it only brings the spot under the cross, to be confirmed.
    if (e.type === "pointerup" && moved < 5 && c.pin && down.size === 0) { const [x, y] = unplace(camOf(c), c.size, at(e)); look(c, { ...c.cam, x, y }); }
  };
  for (const type of ["pointerup", "pointercancel"]) c.view.addEventListener(type, up);
  c.view.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey || c.pan || c.wide)) return; // the wheel scrolls the page
    e.preventDefault();
    look(c, zoomAt(camOf(c), c.size, -e.deltaY / 300, at(e)));
  }, { passive: false });
}

// The street background goes under one map: the one touched last, else the first in view with streets to show.
async function use(c) {
  if (base?.chart === c) return;
  const pack = await ctx.base(c);
  if (!c.host.isConnected || base?.chart === c) return;
  if (!pack) { c.failed = ctx.hasStreets(c); draw(c); return; }
  const before = base?.chart;
  const mine = { chart: c, handle: null };
  c.failed = false;
  base = mine;
  if (before) draw(before);
  try {
    const { streetsUnder } = await ctx.mapCode();
    const handle = await streetsUnder(part(c, "base"), pack);
    if (base !== mine || !c.host.isConnected) return;
    mine.handle = handle;
    draw(c);
  } catch {
    if (base === mine) base = null;
    c.failed = true;
    draw(c);
  }
}

function moved() {
  for (const c of charts) {
    if (c.follow && fix.state === "ok") {
      c.follow = false;
      const h = here();
      const at = toWorld([h.lon, h.lat]);
      const others = marksOf(c).filter((m) => m.kind === "car" || m.kind === "spot").map((m) => toWorld(m.at));
      if (offRoute(c, h) < FAR_METRES) {
        if (!c.feature && others.length) { look(c, fit([at, ...others], c.size, 60)); continue; }
        if (!inView(camOf(c), c.size, at, 30)) { centerOn(c, at, c.cam.z); continue; }
      }
    }
    draw(c);
  }
}

export function refresh() { charts.forEach(draw); }
// The car was just saved where the person stands: the car's own map goes there.
export function frameCar() { for (const c of charts) if (!c.feature) { delete ctx.cams()[c.key]; c.cam = home(c); draw(c); } }

// Puts a map in every host in `root`. Hosts already filled are left as they are.
export function mount(root, given) {
  ctx = given;
  charts = [...root.querySelectorAll("[data-map-host]")].map(make);
  // No map here, or only ones to hand on: a position asked for on another page stops at the door.
  const page = location.hash;
  if (charts.every((c) => c.clean && page !== shown)) stopLocating();
  shown = page;
  for (const c of charts) { measure(c); paint(c); }
  if (charts.length === 0) return;
  if (fix.state !== "off") charts.forEach((c) => { c.asked = true; });
  ticking ||= setInterval(() => { if (fix.here) refresh(); }, 10000);
  const watch = new IntersectionObserver((seen) => { const c = charts.find((q) => seen.some((e) => e.isIntersecting && e.target === q.host)); if (c && !base) use(c); }, { rootMargin: "100px" });
  const sizes = new ResizeObserver(resized);
  charts.forEach((c) => { watch.observe(c.host); sizes.observe(c.view); });
  Object.assign(charts, { watch, sizes });
}

export function unmount() {
  charts.watch?.disconnect();
  charts.sizes?.disconnect();
  for (const c of charts.filter((q) => q.wide)) {
    document.documentElement.classList.remove("map-wide");
    for (const q of c.quiet ?? []) q.inert = false;
  }
  charts = [];
  base = null;
  clearInterval(ticking);
  ticking = 0;
}

// Leaves a full-screen map, if one is open. True when it did.
export function closeWide() {
  const c = charts.find((q) => q.wide);
  if (c) setWide(c, false);
  return Boolean(c);
}
export const startPin = () => { const c = charts[0]; if (c) setPin(c, true); };

export function click(el) {
  const c = charts.find((q) => q.el.contains(el));
  if (c) act(c, el);
}

onFix(moved);
document.addEventListener("keydown", (e) => {
  const c = charts.find((q) => q.wide || q.el.contains(document.activeElement));
  if (!c) return;
  if (e.key === "Escape") { if (c.pin) setPin(c, false); else if (c.pan) setPan(c, false); else setWide(c, false); return; }
  const d = c.pan && { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
  if (d) { e.preventDefault(); look(c, nudge(camOf(c), ...d)); }
});
