// Map pack zoom: cuts every route group at zoom 11 to 14 and 11 to 15 from the region map files,
// prints sizes, checks the cuts repeat byte for byte and that their headers cover the box, and
// serves a two-map page to look at them side by side at street level. No network.
// Usage: node scripts/research/2026-12-10-zoom-compare.mjs [--serve | --check]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { routeBox } from "../../lib/map-data.mjs";
import { isLoop } from "../../lib/map-legend.mjs";
import { regionOfLine } from "../../lib/region-files.mjs";
import { tintDark } from "../../lib/map-tint.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = join(ROOT, ".cache/map");
const OUT = join(CACHE, "compare");
const TOOL = join(CACHE, "tool", process.platform === "win32" ? "pmtiles.exe" : "pmtiles");
const PORT = 4185;
const FIXED = ["biloxi-main", "nola-uptown-c", "jefferson-metairie", "mobile-route-a"];

// ---- small pure helpers

export const kb = (bytes) => Math.round(bytes / 1024);
export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
// The header's bounds are [w, s, e, n]; e7 rounding can shave a hair off the box.
export function boundsContain(bounds, [[w, s], [e, n]], tol = 2e-7) {
  return bounds[0] <= w + tol && bounds[1] <= s + tol && bounds[2] >= e - tol && bounds[3] >= n - tol;
}
export const table = (rows) => {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows.map((r) => r.map((c, i) => (i < 2 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join("  ")).join("\n");
};
// The six groups the page offers: the fixed four, then the largest on the Coast and in Mobile, no repeats.
export function pickSix(groups, size14) {
  const picked = FIXED.filter((g) => groups.some((x) => x.group === g));
  for (const region of ["ms-coast", "al-mobile"]) {
    const bySize = groups.filter((g) => g.region === region && size14[g.group] != null)
      .sort((a, b) => size14[b.group] - size14[a.group]);
    const next = bySize.find((g) => !picked.includes(g.group));
    if (next) picked.push(next.group);
  }
  return picked;
}

// ---- cutting

const run = (...args) => execFileSync(TOOL, args, { stdio: ["ignore", "pipe", "pipe"] }).toString();
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const cutPath = (kind, group, ext = "pmtiles") => join(OUT, kind, `${group}.${ext}`);

function loadGroups() {
  const regions = JSON.parse(readFileSync(join(ROOT, "data/parades.json"), "utf8")).regions;
  const dir = join(ROOT, "data/routes");
  return readdirSync(dir).filter((f) => f.endsWith(".geojson")).sort().map((f) => {
    const feature = JSON.parse(readFileSync(join(dir, f), "utf8"));
    const coords = feature.geometry.coordinates;
    const group = feature.properties?.group ?? f.replace(/\.geojson$/, "");
    return { group, feature, coords, region: regionOfLine(coords, regions), box: routeBox(coords) };
  });
}

function sourceFor(region) {
  const file = join(CACHE, "band", `region-${region}-z15.pmtiles`);
  return existsSync(file) ? file : null;
}

function cut(source, g, out, maxzoom) {
  mkdirSync(dirname(out), { recursive: true });
  const [[w, s], [e, n]] = g.box;
  try {
    run("extract", source, out, `--bbox=${w},${s},${e},${n}`, "--minzoom=11", `--maxzoom=${maxzoom}`, "-q");
  } catch (err) {
    return { error: (err.stderr?.toString().trim() || err.message).split("\n")[0] };
  }
  const bytes = existsSync(out) ? statSync(out).size : 0;
  return bytes > 0 ? { bytes } : { error: "empty file" };
}

function header(file) {
  return JSON.parse(run("show", "--header-json", file));
}

async function report() {
  const groups = loadGroups();
  const sources = {};
  console.log("Sources:");
  for (const id of ["ms-coast", "la-nola", "al-mobile"]) {
    const f = sourceFor(id);
    sources[id] = f;
    console.log(`  ${id}: ${f ? `${f.slice(ROOT.length + 1).replaceAll(sep, "/")} (${kb(statSync(f).size)} KB)` : "missing"}`);
  }

  const cuts = {};
  const t0 = Date.now();
  for (const g of groups) {
    const src = g.region && sources[g.region];
    if (!src) { cuts[g.group] = { skip: g.region ? `no map file for ${g.region}` : "outside every region" }; continue; }
    const a = cut(src, g, cutPath("z14", g.group), 14);
    cuts[g.group] = a.error ? { skip: `11-14 cut failed: ${a.error}` } : { z14: a.bytes };
  }
  const ms14 = Date.now() - t0;
  for (const g of groups) {
    const c = cuts[g.group];
    if (c.skip) continue;
    const b = cut(sources[g.region], g, cutPath("z15", g.group), 15);
    if (b.error) c.skip = `11-15 cut failed: ${b.error}`; else c.z15 = b.bytes;
  }

  const rows = [["group", "region", "KB 11-14", "KB 11-15"]];
  const byRegion = {};
  for (const g of groups) {
    const c = cuts[g.group];
    if (c.skip) { rows.push([g.group, g.region ?? "-", "skipped", `(${c.skip})`]); continue; }
    rows.push([g.group, g.region, kb(c.z14), kb(c.z15)]);
    (byRegion[g.region] ??= []).push(c);
  }
  console.log("\n" + table(rows));
  console.log("");
  const done = Object.values(byRegion).flat();
  for (const [region, cs] of Object.entries(byRegion)) {
    const a = cs.map((c) => c.z14), b = cs.map((c) => c.z15);
    console.log(`${region}: ${cs.length} groups, median ${kb(median(a))} / ${kb(median(b))} KB, max ${kb(Math.max(...a))} / ${kb(Math.max(...b))} KB (11-14 / 11-15)`);
  }
  console.log(`total: ${kb(done.reduce((s, c) => s + c.z14, 0))} KB at 11-14, ${kb(done.reduce((s, c) => s + c.z15, 0))} KB at 11-15`);
  console.log(`11-14 run: ${ms14} ms for ${done.length} groups, ${done.length ? Math.round(ms14 / done.length) : 0} ms per group`);

  // Same cut twice into different names must hash the same.
  const live = groups.filter((g) => !cuts[g.group].skip);
  const size14 = Object.fromEntries(live.map((g) => [g.group, cuts[g.group].z14]));
  const six = pickSix(live, size14);
  const differ = [];
  for (const name of six) {
    const g = live.find((x) => x.group === name);
    const a = cut(sources[g.region], g, cutPath("det", name, "a.pmtiles"), 14);
    const b = cut(sources[g.region], g, cutPath("det", name, "b.pmtiles"), 14);
    if (a.error || b.error || sha(cutPath("det", name, "a.pmtiles")) !== sha(cutPath("det", name, "b.pmtiles"))) differ.push(name);
  }
  console.log(`\nDeterminism over ${six.join(", ")}: ${differ.length ? `DIFFERENT: ${differ.join(", ")}` : "deterministic"}`);

  // Header bounds and zoom range of every cut.
  let total = 0;
  const bad = [];
  for (const g of live) {
    for (const [kind, max] of [["z14", 14], ["z15", 15]]) {
      if (!cuts[g.group][kind]) continue;
      total++;
      const h = header(cutPath(kind, g.group));
      const why = [];
      if (!boundsContain(h.bounds, g.box)) why.push(`bounds ${h.bounds.join(",")} do not hold box ${g.box.flat().join(",")}`);
      if (h.minzoom !== 11 || h.maxzoom !== max) why.push(`zoom ${h.minzoom}-${h.maxzoom}, wanted 11-${max}`);
      if (why.length) bad.push(`${kind}/${g.group}: ${why.join("; ")}`);
    }
  }
  console.log(`headers: ${total - bad.length} of ${total} ok`);
  for (const b of bad) console.log(`  ${b}`);
  return { groups, cuts, six };
}

// ---- the page

const MIME = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".pbf": "application/x-protobuf", ".pmtiles": "application/octet-stream" };

function pageData(g, sizes) {
  const base = JSON.parse(readFileSync(join(ROOT, "site/map/layers-light.json"), "utf8"));
  const dark = tintDark(JSON.parse(readFileSync(join(ROOT, "site/map/layers-dark.json"), "utf8")));
  const directionKnown = g.feature.properties?.directionKnown;
  return {
    group: g.group, box: g.box, marks: routeMarks(g.feature), sizes,
    base: { light: base, dark },
    route: {
      light: routeLayers({ source: "route", font: "noto", directionKnown, dark: false }),
      dark: routeLayers({ source: "route", font: "noto", directionKnown, dark: true }),
    },
  };
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Zoom 14 or 15</title><link rel="icon" href="data:,">
<script type="importmap">{"imports":{"fflate":"/no-fflate.mjs"}}</script>
<link rel="stylesheet" href="/vendor/maplibre/maplibre-gl.css">
<style>
html,body{margin:0;height:100%;font:14px system-ui,sans-serif}
body{display:flex;flex-direction:column}
header{display:flex;gap:12px;align-items:center;padding:8px 12px;background:#eee;flex:none}
main{display:flex;flex:1;min-height:0}
section{flex:1;display:flex;flex-direction:column;min-width:0}
section+section{border-left:3px solid #444}
.map{flex:1}
h2{margin:0;padding:6px 12px;font-size:15px;background:#ddd}
p{margin:0;padding:6px 12px;background:#ddd}
</style></head><body>
<header><b>Group</b> <select id="pick"></select> <label><input type="checkbox" id="dark"> dark</label> <span id="note"></span></header>
<main>
<section><h2>zoom 14, stretched</h2><div class="map" id="left"></div><p>zoom <b id="zl"></b> &middot; file <span id="kl"></span> KB</p></section>
<section><h2>zoom 15</h2><div class="map" id="right"></div><p>zoom <b id="zr"></b> &middot; file <span id="kr"></span> KB</p></section>
</main>
<script type="module">
const DATA = __DATA__;
const maplibre = await import("/vendor/maplibre/maplibre-gl.mjs");
const pmtiles = await import("/vendor/pmtiles/pmtiles.mjs");
const protocol = new pmtiles.Protocol();
maplibre.addProtocol("pmtiles", protocol.tile);
const files = new Map();
async function load(kind, group) {
  const key = kind + "-" + group;
  if (!files.has(key)) {
    const bytes = await (await fetch("/" + kind + "/" + group + ".pmtiles")).arrayBuffer();
    protocol.add(new pmtiles.PMTiles({ getKey: () => key, getBytes: async (offset, length) => ({ data: bytes.slice(offset, offset + length) }) }));
    files.set(key, true);
  }
  return key;
}
const $ = (id) => document.getElementById(id);
const state = { group: DATA[0].group, dark: false, left: null, right: null, syncing: false };
const info = () => DATA.find((d) => d.group === state.group);
for (const d of DATA) $("pick").add(new Option(d.group, d.group));

async function make(container, kind, d, camera) {
  const key = await load(kind, d.group);
  const [[w, s], [e, n]] = d.box;
  const theme = state.dark ? "dark" : "light";
  const map = new maplibre.Map({
    container, minZoom: 11, maxZoom: 18, dragRotate: false, pitchWithRotate: false, maxBounds: d.box,
    center: camera?.center ?? [(w + e) / 2, (s + n) / 2], zoom: camera?.zoom ?? 16,
    style: { version: 8, glyphs: "/vendor/fonts/{fontstack}/{range}.pbf",
      sources: { basemap: { type: "vector", url: "pmtiles://" + key } }, layers: d.base[theme] },
  });
  map.errors = [];
  map.on("error", (ev) => map.errors.push(String(ev.error?.message ?? ev.error)));
  await new Promise((r) => map.once("load", r));
  map.addSource("route", { type: "geojson", data: d.marks });
  for (const l of d.route[theme]) map.addLayer(l);
  return map;
}

function sync(from, to, readout) {
  from.on("move", () => {
    $(readout[0]).textContent = from.getZoom().toFixed(2);
    if (state.syncing) return;
    state.syncing = true;
    to.jumpTo({ center: from.getCenter(), zoom: from.getZoom() });
    state.syncing = false;
    $(readout[1]).textContent = to.getZoom().toFixed(2);
  });
}

async function show() {
  const d = info();
  const camera = state.left && { center: state.left.getCenter(), zoom: state.left.getZoom() };
  const fresh = camera && state.shown === d.group ? camera : null;
  state.left?.remove(); state.right?.remove();
  [state.left, state.right] = await Promise.all([make($("left"), "z14", d, fresh), make($("right"), "z15", d, fresh)]);
  state.shown = d.group;
  sync(state.left, state.right, ["zl", "zr"]);
  sync(state.right, state.left, ["zr", "zl"]);
  $("zl").textContent = state.left.getZoom().toFixed(2);
  $("zr").textContent = state.right.getZoom().toFixed(2);
  $("kl").textContent = d.sizes.z14; $("kr").textContent = d.sizes.z15;
}

const idle = (map) => new Promise((r) => { map.once("idle", r); map.triggerRepaint(); });
$("pick").onchange = () => { state.group = $("pick").value; show(); };
$("dark").onchange = () => { state.dark = $("dark").checked; document.body.style.background = state.dark ? "#222" : ""; show(); };
await show();
window.__compare = {
  get left() { return state.left; }, get right() { return state.right; },
  async pick(group) { $("pick").value = group; state.group = group; await show(); },
  async dark(on) { $("dark").checked = on; state.dark = on; await show(); },
  // Zoom the left map to z on the middle of the route and wait for it to draw; returns what it drew.
  async look(z) {
    const [[w, s], [e, n]] = info().box;
    state.left.jumpTo({ center: [(w + e) / 2, (s + n) / 2], zoom: z });
    await idle(state.left); await idle(state.right);
    const ids = state.left.getStyle().layers.filter((l) => l["source-layer"] === "roads" && l.type === "line").map((l) => l.id);
    return { roads: state.left.queryRenderedFeatures({ layers: ids }).length, errors: [...state.left.errors, ...state.right.errors] };
  },
};
window.__ready = true;
</script></body></html>
`;

function writePage(groups, cuts, six) {
  const data = six.map((name) => {
    const g = groups.find((x) => x.group === name);
    return pageData(g, { z14: kb(cuts[name].z14), z15: kb(cuts[name].z15) });
  });
  writeFileSync(join(OUT, "index.html"), PAGE.replace("__DATA__", () => JSON.stringify(data).replaceAll("<", "\\u003c")));
}

function serve() {
  const roots = [
    ["/vendor/", join(CACHE, "vendor")],
    ["/", join(OUT)],
  ];
  const layers = (name) => join(ROOT, "site/map", name);
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = null;
    const m = /^\/(layers-(?:light|dark)\.json|no-fflate\.mjs)$/.exec(path);
    if (m) file = layers(m[1]);
    else {
      for (const [prefix, dir] of roots) {
        if (!path.startsWith(prefix)) continue;
        const rel = path === "/" ? "index.html" : path.slice(prefix.length);
        const full = resolve(dir, rel);
        if (full.startsWith(dir + sep)) { file = full; break; }
      }
    }
    if (!file || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { "Cache-Control": "no-store" }).end("not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
    res.end(readFileSync(file));
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(PORT, "127.0.0.1", () => ok(server));
  });
}

// Reuses cuts already on disk; cuts what is missing.
function prepare() {
  const groups = loadGroups();
  const cuts = {};
  for (const g of groups) {
    const src = g.region && sourceFor(g.region);
    if (!src) continue;
    const c = {};
    for (const [kind, max] of [["z14", 14], ["z15", 15]]) {
      const f = cutPath(kind, g.group);
      if (!existsSync(f)) cut(src, g, f, max);
      if (existsSync(f) && statSync(f).size > 0) c[kind] = statSync(f).size;
    }
    if (c.z14 && c.z15) cuts[g.group] = c;
  }
  const live = groups.filter((g) => cuts[g.group]);
  const six = pickSix(live, Object.fromEntries(live.map((g) => [g.group, cuts[g.group].z14])));
  writePage(groups, cuts, six);
  return six;
}

async function check(six) {
  const { launch } = await import("../ci/chrome.mjs");
  const chrome = await launch();
  let failed = false;
  try {
    const tab = await chrome.newTab();
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/` });
    if (!await tab.waitFor("window.__ready === true", 60000)) throw new Error(`page did not load: ${tab.errors.join(" | ")}`);
    mkdirSync(join(OUT, "shots"), { recursive: true });
    for (const [i, group] of six.entries()) {
      await tab.eval(`window.__compare.pick(${JSON.stringify(group)})`);
      const r = await tab.eval("window.__compare.look(17)");
      const errors = tab.errors.length + r.errors.length;
      const ok = r.roads > 0;
      if (!ok || errors) failed = true;
      console.log(`${group}: z17 drew ${ok ? "ok" : "BLANK"}, console errors ${errors}${errors ? ` (${[...tab.errors, ...r.errors].join(" | ")})` : ""}`);
      if (i < 2) writeFileSync(join(OUT, "shots", `${group}.png`), await tab.screenshot());
    }
  } finally {
    await chrome.close();
  }
  return failed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const flag = process.argv[2];
  if (flag === "--serve" || flag === "--check") {
    const six = prepare();
    const server = await serve();
    if (flag === "--serve") console.log(`Serving http://127.0.0.1:${PORT}/ (Ctrl-C to stop)`);
    else {
      const failed = await check(six).catch((e) => { console.log(`check failed: ${e.message}`); return true; });
      server.close();
      process.exit(failed ? 1 : 0);
    }
  } else {
    mkdirSync(OUT, { recursive: true });
    const { groups, cuts, six } = await report();
    console.log(`\nPicker groups: ${six.join(", ")}`);
    writePage(groups, cuts, six.filter((n) => cuts[n]?.z14 && cuts[n]?.z15));
  }
}

// The route as the map library drew it at the time.
// The line and its end marks as one GeoJSON collection. A loop gets one mark, not two on top of
// each other. `kind` is "line", "start", "end" or "start-end"; marks carry the label to show.
function routeMarks(feature) {
  const coords = feature.geometry.coordinates;
  const point = (kind, label, c) => ({ type: "Feature", properties: { kind, label }, geometry: { type: "Point", coordinates: c } });
  const features = [{ type: "Feature", properties: { kind: "line" }, geometry: { type: "LineString", coordinates: coords } }];
  if (isLoop(coords)) {
    features.push(point("start-end", "Start and end", coords[0]));
  } else {
    features.push(point("start", "Start", coords[0]), point("end", "End", coords.at(-1)));
  }
  return { type: "FeatureCollection", features };
}

// Map layers for the route, drawn over the base map. `source` is the id of the routeMarks source,
// `font` the style's font name. Arrows only where the direction is known.
function routeLayers({ source, font, directionKnown, dark }) {
  const line = dark ? "#ffd23f" : "#6a1b9a";
  const halo = dark ? "#111111" : "#ffffff";
  const isKind = (...kinds) => ["in", ["get", "kind"], ["literal", kinds]];
  const layers = [
    { id: "route-casing", type: "line", source, filter: isKind("line"),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": halo, "line-width": 9 } },
    { id: "route-line", type: "line", source, filter: isKind("line"),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": line, "line-width": 5 } },
  ];
  if (directionKnown !== false) {
    layers.push({ id: "route-arrows", type: "symbol", source, filter: isKind("line"),
      layout: { "symbol-placement": "line", "symbol-spacing": 90, "text-field": ">", "text-font": [font], "text-size": 22,
        "text-keep-upright": false, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": line, "text-halo-color": halo, "text-halo-width": 3 } });
  }
  layers.push(
    { id: "route-start", type: "circle", source, filter: isKind("start", "start-end"),
      paint: { "circle-radius": 8, "circle-color": "#1a7f37", "circle-stroke-color": halo, "circle-stroke-width": 3 } },
    { id: "route-end", type: "circle", source, filter: isKind("end"),
      paint: { "circle-radius": 8, "circle-color": "#b00020", "circle-stroke-color": halo, "circle-stroke-width": 3 } },
    { id: "route-labels", type: "symbol", source, filter: isKind("start", "end", "start-end"),
      layout: { "text-field": ["get", "label"], "text-font": [font], "text-size": 14, "text-offset": [0, 1.2], "text-anchor": "top", "text-allow-overlap": true },
      paint: { "text-color": dark ? "#ffffff" : "#111111", "text-halo-color": halo, "text-halo-width": 2 } },
  );
  return layers;
}
