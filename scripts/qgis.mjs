// Runs the QGIS side of the project with the QGIS that is already installed (nothing is installed by this).
//   node scripts/qgis.mjs export      write the layers (same as scripts/qgis-export.mjs)
//   node scripts/qgis.mjs project     export, then build qgis/mardi-gras.qgz to open in QGIS
//   node scripts/qgis.mjs check       export, then check the layers with QGIS's geometry engine
//   node scripts/qgis.mjs package     export, then write qgis/mobile/: a GeoPackage for QField (iOS and Android), plus GPX and KML
//   node scripts/qgis.mjs render <west,south,east,north> <out.png>   draw the project over the street map (needs the network)
// Looks for QGIS in QGIS_PREFIX (default C:\OSGeo4W on Windows, /usr elsewhere). See docs/qgis.md.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const [cmd = "project", ...rest] = process.argv.slice(2);
const run = (file, args, env = {}) => spawnSync(file, args, { stdio: "inherit", env: { ...process.env, ...env } });

const isRender = cmd === "render";
if (!["export", "project", "check", "render", "package"].includes(cmd)) {
  console.error("usage: node scripts/qgis.mjs export|project|check|package|render <box> <out.png>");
  process.exit(2);
}
if (!isRender) {
  const exp = run(process.execPath, [`${root}scripts/qgis-export.mjs`, ...(cmd === "export" ? rest : [])]);
  if (cmd === "export" || exp.status > 1) process.exit(exp.status ?? 1);
}

const win = process.platform === "win32";
const prefix = process.env.QGIS_PREFIX ?? (win ? "C:\\OSGeo4W" : "/usr");
if (cmd === "package") process.exit(await packageMobile(prefix, win));
const script = `${root}qgis/${{ project: "build-project.py", check: "check-routes.py", render: "render.py" }[cmd]}`;
const scriptArgs = isRender ? rest : [];
let result;
if (win) {
  const bat = [`${prefix}\\bin\\python-qgis-ltr.bat`, `${prefix}\\bin\\python-qgis.bat`].find(existsSync);
  if (!bat) { console.error(`no QGIS Python under ${prefix}\\bin; set QGIS_PREFIX`); process.exit(2); }
  result = run("cmd.exe", ["/c", bat, script, ...scriptArgs], { QT_QPA_PLATFORM: "offscreen" });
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
  for (const [layer, name] of [["regions", "regions"], ["routes", "routes"], ["parades", "parades"]]) {
    gdal("-f", "GPKG", "-append", "-update", `${out}mardi-gras.gpkg`, `${root}qgis/layers/${layer}.geojson`, "-nln", name, "-a_srs", "EPSG:4326");
  }
  gdal("-f", "GPX", `${out}routes.gpx`, `${root}qgis/layers/routes.geojson`, "-nlt", "LINESTRING", "-nln", "tracks", "-dsco", "GPX_USE_EXTENSIONS=YES");
  gdal("-f", "KML", `${out}routes.kml`, `${root}qgis/layers/routes.geojson`, "-nln", "Traced_routes");
  console.log(code ? "package failed" : `wrote ${out} (mardi-gras.gpkg, routes.gpx, routes.kml)`);
  return code;
}
