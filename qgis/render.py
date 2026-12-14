"""Draws the project's layers over the OpenStreetMap basemap for one box and saves a PNG.

Run: node scripts/qgis.mjs render <west,south,east,north> <out.png>
The basemap tiles come from the network. Map data: (c) OpenStreetMap contributors, Open Database License.
"""
import os
import sys

from qgis.core import (
    QgsApplication, QgsCoordinateReferenceSystem, QgsCoordinateTransform, QgsMapRendererParallelJob,
    QgsMapSettings, QgsProject, QgsRectangle,
)
from qgis.PyQt.QtCore import QEventLoop, QSize, QTimer
from qgis.PyQt.QtGui import QColor

HERE = os.path.dirname(os.path.abspath(__file__))
if len(sys.argv) < 3:
    sys.exit("usage: render.py <west,south,east,north> <out.png>")
QgsApplication.setPrefixPath(os.environ.get("QGIS_PREFIX_PATH", ""), True)
app = QgsApplication([], False)
app.initQgis()

project = QgsProject.instance()
if not project.read(os.path.join(HERE, "mardi-gras.qgz")):
    sys.exit("no project: run node scripts/qgis.mjs project first")
west, south, east, north = [float(v) for v in sys.argv[1].split(",")]
to_map = QgsCoordinateTransform(QgsCoordinateReferenceSystem("EPSG:4326"), project.crs(), project)
settings = QgsMapSettings()
settings.setLayers([n.layer() for n in project.layerTreeRoot().findLayers()])
settings.setDestinationCrs(project.crs())
settings.setExtent(to_map.transformBoundingBox(QgsRectangle(west, south, east, north)))
settings.setOutputSize(QSize(1100, 800))
settings.setBackgroundColor(QColor("white"))

job = QgsMapRendererParallelJob(settings)
loop = QEventLoop()
job.finished.connect(loop.quit)
job.start()
QTimer.singleShot(90000, loop.quit)
loop.exec()
job.waitForFinished()
job.renderedImage().save(sys.argv[2])
print("saved", sys.argv[2])
app.exitQgis()
