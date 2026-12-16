// Runs the QGIS side of the project with the QGIS that is already installed (nothing is installed by this).
//   node scripts/qgis.mjs export      write the layers (same as scripts/qgis-export.mjs)
//   node scripts/qgis.mjs project     export, then build qgis/mardi-gras.qgz to open in QGIS
//   node scripts/qgis.mjs check       export, then check the layers with QGIS's geometry engine
//   node scripts/qgis.mjs package     export, then write qgis/mobile/: a GeoPackage for QField (iOS and Android), plus GPX and KML
//   node scripts/qgis.mjs qfield     package, then build qgis/qfield/mardi-gras-qfield.zip: a project that works with no signal
//   node scripts/qgis.mjs qfield-check  check the newest QField package works with no signal (reads only its own GeoPackage)
//   node scripts/qgis.mjs plugin-test  run both plugin algorithms in QGIS (no network); see docs/qgis-plugin.md
//   node scripts/qgis.mjs render <west,south,east,north> <out.png>   draw the project over the street map (needs the network)
// Looks for QGIS in QGIS_PREFIX (default C:\OSGeo4W on Windows, /usr elsewhere). See docs/qgis.md.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const [cmd = "project", ...rest] = process.argv.slice(2);
const run = (file, args, env = {}) => spawnSync(file, args, { stdio: "inherit", env: { ...process.env, ...env } });

const isRender = cmd === "render";
if (cmd === "qfield-check") {
  // Pure Python, no QGIS: checks the newest QField package reads only from its own GeoPackage (works with no signal).
  const r = spawnSync(process.platform === "win32" ? "python" : "python3", ["-I", `${root}qgis/check-offline.py`, ...rest], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
if (!["export", "project", "check", "render", "package", "qfield", "qfield-check", "plugin-test"].includes(cmd)) {
  console.error("usage: node scripts/qgis.mjs export|project|check|package|qfield|qfield-check|plugin-test|render <box> <out.png>");
  process.exit(2);
}
if (!isRender && cmd !== "plugin-test") {
  const exp = run(process.execPath, [`${root}scripts/qgis-export.mjs`, ...(cmd === "export" ? rest : [])]);
  if (cmd === "export" || exp.status > 1) process.exit(exp.status ?? 1);
}

const win = process.platform === "win32";
const prefix = process.env.QGIS_PREFIX ?? (win ? "C:\\OSGeo4W" : "/usr");
if (cmd === "package" || cmd === "qfield") {
  const code = await packageMobile(prefix, win);
  if (cmd === "package" || code) process.exit(code);
}
const script = `${root}qgis/${{ project: "build-project.py", check: "check-routes.py", render: "render.py", qfield: "build-qfield.py", "plugin-test": "plugin/mardi_gras_tools/tests/qgis_smoke.py" }[cmd]}`;
const scriptArgs = isRender ? rest : cmd === "plugin-test" ? [root.replace(/[\\/]$/, "")] : [];
let result;
if (win) {
  const bat = [`${prefix}\\bin\\python-qgis-ltr.bat`, `${prefix}\\bin\\python-qgis.bat`].find(existsSync);
  if (!bat) { console.error(`no QGIS Python under ${prefix}\\bin; set QGIS_PREFIX`); process.exit(2); }
  result = run("cmd.exe", ["/c", bat, script, ...scriptArgs], { QT_QPA_PLATFORM: "offscreen", QT_QPA_FONTDIR: process.env.QT_QPA_FONTDIR ?? "C:\\Windows\\Fonts" });
} else {
  result = run("python3", [script, ...scriptArgs], { QT_QPA_PLATFORM: "offscreen", QGIS_PREFIX_PATH: prefix });
}
process.exit(result.status ?? 1);

// qgis/mobile/: the layers as one GeoPackage (open it, or the project, in QField on iOS or Android) and, for
// map apps that read tracks, one GPX and one KML of the traced routes. Needs ogr2ogr from the same QGIS.
async function packageMobile(prefix, win) {
  const { mkdirSync, rmSync } = await import("node:fs");
  const bin = win ? `${prefix}\\bin\\ogr2ogr.exe` : "ogr2ogr";
  if (win && !existsSync(bin)) { console.error(`no ogr2ogr at ${bin}; set QGIS_PREFIX`); return 2; }
  const out = `${root}qgis/mobile/`;
  mkdirSync(out, { recursive: true });
  const env = win ? { PATH: `${prefix}\\bin;${process.env.PATH}`, GDAL_DATA: `${prefix}\\apps\\gdal\\share\\gdal`, PROJ_DATA: `${prefix}\\share\\proj` } : {};
  let code = 0;
  const gdal = (...args) => { const r = run(bin, args, env); if (r.status) code = r.status; };
  for (const f of ["mardi-gras.gpkg", "routes.gpx", "routes.kml"]) rmSync(`${out}${f}`, { force: true });
  const layers = [["regions", "regions"], ["routes", "routes"], ["parade_routes", "parade_routes"], ["parades", "parades"]];
  // Places near the routes go in four layers so a phone can switch groups on and off: services, drinks and fuel (on),
  // parking (on), and food and nightlife, and smoke shops and dispensaries (in the project but switched off).
  const { KINDS } = await import("../lib/nearby-places.mjs");
  const inGroup = (...groups) => `kind IN (${Object.keys(KINDS).filter((k) => groups.includes(KINDS[k].group)).map((k) => `'${k}'`).join(", ")})`;
  if (existsSync(`${root}qgis/layers/nearby.geojson`)) {
    layers.push(["nearby", "near_routes", inGroup("Services", "Drinks")], ["nearby", "near_nightlife", inGroup("Nightlife and food")], ["nearby", "near_smoke", inGroup("Smoke and cannabis")], ["nearby", "near_parking", inGroup("Parking")]);
  }
  // Places across the whole state (node scripts/statewide-places.mjs), not tied to a route: two layers, both switched off.
  const kindsIn = (...names) => `kind IN (${names.map((k) => `'${k}'`).join(", ")})`;
  if (existsSync(`${root}qgis/layers/statewide.geojson`)) {
    layers.push(["statewide", "state_clubs", kindsIn("stripclub", "poker", "jazz", "comedy", "smoke", "dispensary")], ["statewide", "state_bars", kindsIn("bar", "liquor")]);
  }
  if (existsSync(`${root}qgis/layers/walking.geojson`)) layers.push(["walking", "walking"]);
  for (const b of ["streets", "tram", "water", "parks"]) if (existsSync(`${root}qgis/layers/base-${b}.geojson`)) layers.push([`base-${b}`, `base_${b}`]);
  for (const [layer, name, where] of layers) {
    gdal("-f", "GPKG", "-append", "-update", `${out}mardi-gras.gpkg`, `${root}qgis/layers/${layer}.geojson`, "-nln", name, "-a_srs", "EPSG:4326", ...(where ? ["-where", where] : []));
  }
  gdal("-f", "GPX", `${out}routes.gpx`, `${root}qgis/layers/routes.geojson`, "-nlt", "LINESTRING", "-nln", "tracks", "-dsco", "GPX_USE_EXTENSIONS=YES");
  gdal("-f", "KML", `${out}routes.kml`, `${root}qgis/layers/routes.geojson`, "-nln", "Traced_routes");
  console.log(code ? "package failed" : `wrote ${out} (mardi-gras.gpkg with ${layers.length} layers, routes.gpx, routes.kml)`);
  return code;
}
