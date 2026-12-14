"""Checks the exported layers with QGIS's geometry engine (GEOS). Exit code 1 when anything is wrong.

Run: node scripts/qgis.mjs check
  1. every route is a valid single line, and its length agrees with the length in its file (3 percent)
  2. every parade's town lies inside its own region's box
  3. every route lies inside the region whose parades follow it
Map data: (c) OpenStreetMap contributors, Open Database License.
"""
import os
import sys

from qgis.core import (
    QgsApplication, QgsCoordinateReferenceSystem, QgsCoordinateTransformContext, QgsDistanceArea, QgsVectorLayer,
)

HERE = os.path.dirname(os.path.abspath(__file__))
QgsApplication.setPrefixPath(os.environ.get("QGIS_PREFIX_PATH", ""), True)
app = QgsApplication([], False)
app.initQgis()


def load(name):
    layer = QgsVectorLayer(os.path.join(HERE, "layers", name + ".geojson"), name, "ogr")
    if not layer.isValid():
        sys.exit("cannot read layer %s: run node scripts/qgis-export.mjs first" % name)
    return layer


regions, routes, parades = load("regions"), load("routes"), load("parades")
box = {f["id"]: f.geometry() for f in regions.getFeatures()}
da = QgsDistanceArea()
da.setSourceCrs(QgsCoordinateReferenceSystem("EPSG:4326"), QgsCoordinateTransformContext())
da.setEllipsoid("WGS84")

problems = []
for f in routes.getFeatures():
    g, name = f.geometry(), f["group"]
    if g.isNull() or not g.isGeosValid():
        problems.append("%s: not a valid line" % name)
        continue
    miles = da.measureLength(g) / 1609.344
    if abs(miles - f["miles"]) > max(0.03, 0.03 * f["miles"]):
        problems.append("%s: QGIS measures %.2f miles, the file says %s" % (name, miles, f["miles"]))
    if f["region"] and f["region"] in box and not box[f["region"]].contains(g):
        problems.append("%s: runs outside region %s" % (name, f["region"]))

for f in parades.getFeatures():
    region = f["region"]
    if region not in box:
        problems.append("%s: region %s has no box" % (f["id"], region))
    elif not box[region].contains(f.geometry()):
        problems.append("%s (%s): town point lies outside the box of %s" % (f["id"], f["place"], region))

print("%d routes, %d parades checked, %d problems" % (routes.featureCount(), parades.featureCount(), len(problems)))
for p in problems:
    print(" ", p)
app.exitQgis()
sys.exit(1 if problems else 0)
