"""Checks that a QField package works with no signal. Pure Python, no QGIS needed.

Run: node scripts/qgis.mjs qfield-check [zip]     (default: the newest qgis/qfield/mardi-gras-nola-v*.zip)
It opens the zip, reads the project inside, and checks that:
  - the zip holds one project and one GeoPackage;
  - every layer reads from that GeoPackage by a relative path, except the single online street map (which is blank with no signal);
  - the project has no other web address in a layer source;
  - the project names nobody: no save user, no author, no full name, no home folder path (QGIS records them unless they are blanked);
  - the layers a phone needs (parades, parade routes, places, walking paths, regions, streets) are in the GeoPackage.
"""
import glob
import io
import os
import re
import sqlite3
import sys
import tempfile
import zipfile

here = os.path.dirname(os.path.abspath(__file__))
path = sys.argv[1] if len(sys.argv) > 1 else sorted(glob.glob(os.path.join(here, "qfield", "mardi-gras-nola-v*.zip")), key=lambda p: int(re.search(r"v(\d+)", os.path.basename(p)).group(1)))[-1]
problems = []
with zipfile.ZipFile(path) as z:
    names = z.namelist()
    qgz = [n for n in names if n.endswith(".qgz")]
    gpkg = [n for n in names if n.endswith(".gpkg")]
    if len(qgz) != 1 or len(gpkg) != 1:
        sys.exit("expected one .qgz and one .gpkg in %s, found %s" % (path, names))
    inner = zipfile.ZipFile(io.BytesIO(z.read(qgz[0])))
    qgs = inner.read([n for n in inner.namelist() if n.endswith(".qgs")][0]).decode("utf8")
    tmp = tempfile.mkdtemp()
    open(os.path.join(tmp, "p.gpkg"), "wb").write(z.read(gpkg[0]))

sources = [s for s in re.findall(r"<datasource>(.*?)</datasource>", qgs) if s]  # QGIS adds an empty annotation layer: not a source
online = [s for s in sources if s.startswith("type=xyz") or "http" in s]
local = [s for s in sources if s not in online]
if len(online) > 1:
    problems.append("more than one online layer: %s" % online)
for s in local:
    if not s.startswith("./mardi-gras.gpkg"):
        problems.append("a layer reads from %r, not the GeoPackage next to the project" % s[:80])
if re.search(r"[A-Za-z]:[\\/]", "".join(local)):
    problems.append("an absolute Windows path is in a layer source")

for attr in re.findall(r'saveUser(?:Full)?="([^"]*)"', qgs):
    if attr:
        problems.append("the project records who saved it (a save user or full name is set)")
        break
if re.search(r"<author>[^<]+</author>", qgs):
    problems.append("the project names an author (QGIS fills it with the saver's full name)")
if re.search(r"[A-Za-z]:[\\/]+Users[\\/]|/home/|/Users/", qgs):
    problems.append("the project holds a path into someone's home folder")

con = sqlite3.connect(os.path.join(tmp, "p.gpkg"))
tables = {r[0] for r in con.execute("select table_name from gpkg_contents")}
for need in ("regions", "parades", "parade_routes", "near_routes", "walking", "base_streets", "base_parks", "base_water"):
    if need not in tables:
        problems.append("the GeoPackage has no %s layer" % need)
counts = {t: con.execute('select count(*) from "%s"' % t).fetchone()[0] for t in sorted(tables)}
print(os.path.basename(path), "%.1f MB" % (os.path.getsize(path) / 1e6))
print("layers:", ", ".join("%s %d" % kv for kv in counts.items()))
print("online layers (blank with no signal):", len(online), "| offline layers:", len(local))
if problems:
    print("PROBLEMS:")
    for p in problems:
        print(" -", p)
    sys.exit(1)
print("ok: the project reads only from its own GeoPackage; with no signal the online street map is blank and everything else works")
