"""Builds qgis/mardi-gras.qgz from the layers that scripts/qgis-export.mjs wrote.

Run through QGIS's own Python (see docs/qgis.md): node scripts/qgis.mjs project
Layers: regions (boxes), routes (traced lines, coloured by review state), parades (one point
per parade, coloured by how sure the season's date is), over an OpenStreetMap basemap.
Map data: (c) OpenStreetMap contributors, Open Database License.
"""
import os
import sys

from qgis.core import (
    QgsApplication, QgsCategorizedSymbolRenderer, QgsFillSymbol, QgsLineSymbol, QgsMarkerSymbol,
    QgsPalLayerSettings, QgsProject, QgsRendererCategory, QgsRasterLayer, QgsSingleSymbolRenderer,
    QgsVectorLayer, QgsVectorLayerSimpleLabeling, QgsTextFormat, QgsCoordinateReferenceSystem,
)
from qgis.PyQt.QtGui import QColor, QFont

HERE = os.path.dirname(os.path.abspath(__file__))
LAYERS = os.path.join(HERE, "layers")
OUT = os.path.join(HERE, "mardi-gras.qgz")

QgsApplication.setPrefixPath(os.environ.get("QGIS_PREFIX_PATH", ""), True)
app = QgsApplication([], False)
app.initQgis()

project = QgsProject.instance()
project.setCrs(QgsCoordinateReferenceSystem("EPSG:3857"))
project.setTitle("Mardi Gras Mambo: parade routes")

osm = QgsRasterLayer(
    "type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0&crs=EPSG3857",
    "OpenStreetMap (c) OpenStreetMap contributors", "wms",
)
project.addMapLayer(osm)


def load(name, title):
    path = os.path.join(LAYERS, name + ".geojson")
    if not os.path.exists(path):
        sys.exit("missing %s: run node scripts/qgis-export.mjs first" % path)
    layer = QgsVectorLayer(path, title, "ogr")
    if not layer.isValid():
        sys.exit("cannot read " + path)
    project.addMapLayer(layer)
    return layer


def categories(field, table, symbol):
    cats = []
    for value, (colour, label) in table.items():
        s = symbol()
        s.setColor(QColor(colour))
        cats.append(QgsRendererCategory(value, s, label))
    return QgsCategorizedSymbolRenderer(field, cats)


def label(layer, field, size=8):
    s = QgsPalLayerSettings()
    s.fieldName = field
    f = QgsTextFormat()
    f.setFont(QFont("Arial", size))
    f.setSize(size)
    f.buffer().setEnabled(True)
    s.setFormat(f)
    layer.setLabeling(QgsVectorLayerSimpleLabeling(s))
    layer.setLabelsEnabled(True)


regions = load("regions", "Regions")
fill = QgsFillSymbol.createSimple({"color": "0,0,0,0", "outline_color": "#5b2c83", "outline_width": "0.8", "outline_style": "dash"})
regions.setRenderer(QgsSingleSymbolRenderer(fill))
label(regions, "name", 9)

routes = load("routes", "Traced routes")
routes.setRenderer(categories("review", {
    "developer-reviewed": ("#1b7f3b", "Developer reviewed"),
    "unreviewed": ("#d9480f", "Unreviewed trace"),
}, lambda: QgsLineSymbol.createSimple({"width": "1.2"})))
label(routes, "group", 8)

parades = load("parades", "Parades (season date)")
parades.setRenderer(categories("evidence", {
    "confirmed": ("#1b7f3b", "Confirmed on an organizer, city or transit page"),
    "reported": ("#1971c2", "Reported by tourism or news"),
    "expected": ("#868e96", "Expected from the usual slot"),
}, lambda: QgsMarkerSymbol.createSimple({"size": "2.6", "outline_color": "white"})))

root = project.layerTreeRoot()
for layer in (parades, routes, regions):
    node = root.findLayer(layer.id())
    clone = node.clone()
    root.insertChildNode(0, clone)
    root.removeChildNode(node)

project.write(OUT)
print("wrote", OUT)
app.exitQgis()
