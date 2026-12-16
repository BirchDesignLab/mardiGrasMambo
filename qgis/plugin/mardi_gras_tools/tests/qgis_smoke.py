"""Runs both algorithms inside QGIS with no network: the map answer is read from a saved file.

Run: node scripts/qgis.mjs plugin-test        (or through QGIS's Python: python-qgis-ltr.bat qgis_smoke.py <repo root>)
"""
import glob
import json
import os
import sys

ROOT = sys.argv[1]
sys.path.insert(0, os.path.join(ROOT, "qgis", "plugin"))
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from qgis.core import QgsApplication, QgsProcessingFeedback, QgsVectorLayer  # noqa: E402

QgsApplication.setPrefixPath(os.environ.get("QGIS_PREFIX_PATH", ""), True)
app = QgsApplication([], False)
app.initQgis()
sys.path.append(os.path.join(QgsApplication.pkgDataPath(), "python", "plugins"))
import processing  # noqa: E402
from processing.core.Processing import Processing  # noqa: E402

Processing.initialize()
from mardi_gras_tools import core  # noqa: E402
from mardi_gras_tools.provider import MardiGrasProvider  # noqa: E402

provider = MardiGrasProvider()
QgsApplication.processingRegistry().addProvider(provider)
route_path = os.path.join(ROOT, "data", "routes", "nola-uptown-a.geojson")
route = QgsVectorLayer(route_path, "route", "ogr")
assert route.isValid(), "route layer"

# Track = the route's own points nudged about 30 feet east, with a 600 foot detour in the middle.
feat = json.load(open(route_path))
coords = feat["geometry"]["coordinates"]
mid = len(coords) // 2
track = [(x + 0.0001, y) for x, y in coords]
for i in range(mid, mid + 6):
    track[i] = (track[i][0] + 0.002, track[i][1])
track_path = os.path.join(ROOT, "qgis", "layers", "smoke-track.geojson")
os.makedirs(os.path.dirname(track_path), exist_ok=True)
json.dump({"type": "Feature", "properties": {}, "geometry": {"type": "LineString", "coordinates": track}}, open(track_path, "w"))
tr = QgsVectorLayer(track_path, "track", "ogr")
assert tr.isValid(), "track layer"

fb = QgsProcessingFeedback()
res = processing.run("mardigras:comparetrack", {"TRACK": tr, "ROUTE": route, "TOL": 100, "OUTPUT": "memory:"}, feedback=fb)
drift = res["OUTPUT"]
assert drift.featureCount() >= 1, "the detour should show as a drifting stretch"
print("comparetrack: %d drifting stretch(es)" % drift.featureCount())

# Nearby places with a saved answer in place of the network.
saved = sorted(glob.glob(os.path.join(ROOT, "qgis", "layers", "nearby-raw", "*.json")))
if saved:
    elements = []
    for p in saved:
        elements += json.load(open(p))["elements"]
    core.fetch = lambda q, **k: {"elements": elements}
    import mardi_gras_tools.algorithms as alg
    res = processing.run("mardigras:nearbyplaces", {"INPUT": route, "FEET": 500, "KINDS": [0, 3, 4], "OUTPUT": "memory:"}, feedback=fb)
    out = res["OUTPUT"]
    kinds = {f["kind"] for f in out.getFeatures()}
    assert out.featureCount() > 0 and kinds <= {"bar", "toilets", "parking"}, kinds
    print("nearbyplaces: %d places, kinds %s" % (out.featureCount(), sorted(kinds)))
else:
    print("nearbyplaces: skipped (no saved map answers)")
print("plugin smoke test: ok")
app.exitQgis()
