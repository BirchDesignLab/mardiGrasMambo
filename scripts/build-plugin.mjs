// Builds qgis/plugin/dist/mardi_gras_tools.zip, the file QGIS installs from Plugins > Manage and Install Plugins > Install from ZIP.
// Run: node scripts/build-plugin.mjs        Test first: node scripts/build-plugin.mjs test (pure-Python tests, no QGIS needed)
// See docs/qgis-plugin.md.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = `${root}qgis/plugin/`;
const py = process.platform === "win32" ? "python" : "python3";
if (process.argv[2] === "test") {
  const r = spawnSync(py, [`${dir}mardi_gras_tools/tests/test_core.py`], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
mkdirSync(`${dir}dist/`, { recursive: true });
rmSync(`${dir}dist/mardi_gras_tools.zip`, { force: true });
const zip = `import os, sys, zipfile
base, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for folder, dirs, files in os.walk(os.path.join(base, "mardi_gras_tools")):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", "tests")]
        for f in files:
            full = os.path.join(folder, f)
            z.write(full, os.path.relpath(full, base))`;
const r = spawnSync(py, ["-I", "-c", zip, dir, `${dir}dist/mardi_gras_tools.zip`], { stdio: "inherit" });
if (r.status) process.exit(r.status);
console.log(`wrote ${dir}dist/mardi_gras_tools.zip`);
