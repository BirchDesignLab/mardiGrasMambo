"""The two Processing algorithms. They use the plain-Python core in core.py for the maths."""
from qgis.core import (
    QgsCoordinateReferenceSystem, QgsCoordinateTransform, QgsFeature, QgsFeatureSink, QgsField, QgsFields,
    QgsGeometry, QgsPointXY, QgsProcessing, QgsProcessingAlgorithm, QgsProcessingException,
    QgsProcessingParameterEnum, QgsProcessingParameterFeatureSink, QgsProcessingParameterFeatureSource,
    QgsProcessingParameterNumber, QgsProject, QgsWkbTypes,
)
from qgis.PyQt.QtCore import QVariant

from . import core

WGS84 = QgsCoordinateReferenceSystem("EPSG:4326")


def lines_in_wgs84(source, feedback, context_crs_project=None):
    """Every line of a source as lists of (lon, lat), moved to WGS 84."""
    to = QgsCoordinateTransform(source.sourceCrs(), WGS84, QgsProject.instance())
    out = []
    for f in source.getFeatures():
        g = QgsGeometry(f.geometry())
        if g.isNull():
            continue
        g.transform(to)
        parts = g.asMultiPolyline() if g.isMultipart() else [g.asPolyline()]
        for part in parts:
            if len(part) >= 2:
                out.append([(p.x(), p.y()) for p in part])
    return out


class NearbyPlacesAlgorithm(QgsProcessingAlgorithm):
    INPUT, FEET, KINDS, OUTPUT = "INPUT", "FEET", "KINDS", "OUTPUT"

    def name(self):
        return "nearbyplaces"

    def displayName(self):
        return "Nearby places along a route"

    def group(self):
        return "Route checks"

    def groupId(self):
        return "routechecks"

    def shortHelpString(self):
        return ("Asks OpenStreetMap for places within a distance of a route (bars, restaurants, jazz and comedy clubs, gentlemen's clubs, smoke shops, dispensaries, restrooms, parking and more) and returns them as points, "
                "nearest first, with their distance from the route in feet. Choose the kinds you want. "
                "Needs a network. Places are volunteer-edited leads: hours are only what a volunteer typed in, and a place may have closed. Each named place carries a Google Maps link to look it up live. "
                "Map data (c) OpenStreetMap contributors, Open Database License. Keep the route short "
                "(a parade route, not a whole state): the public map servers are shared.")

    def createInstance(self):
        return NearbyPlacesAlgorithm()

    def initAlgorithm(self, config=None):
        self.addParameter(QgsProcessingParameterFeatureSource(self.INPUT, "Route (line)", [QgsProcessing.TypeVectorLine]))
        self.addParameter(QgsProcessingParameterNumber(self.FEET, "Distance from the route (feet)", QgsProcessingParameterNumber.Double, 500, minValue=50, maxValue=2000))
        self._labels = [core.KINDS[k][0] for k in core.KINDS]
        self.addParameter(QgsProcessingParameterEnum(self.KINDS, "Kinds of place", self._labels, allowMultiple=True, defaultValue=[i for i, k in enumerate(core.KINDS) if core.KINDS[k][1] in ("Drinks", "Services")]))
        self.addParameter(QgsProcessingParameterFeatureSink(self.OUTPUT, "Places near the route", QgsProcessing.TypeVectorPoint))

    def processAlgorithm(self, parameters, context, feedback):
        source = self.parameterAsSource(parameters, self.INPUT, context)
        if source is None:
            raise QgsProcessingException(self.invalidSourceError(parameters, self.INPUT))
        feet = self.parameterAsDouble(parameters, self.FEET, context)
        keys = list(core.KINDS)
        picked = [keys[i] for i in self.parameterAsEnums(parameters, self.KINDS, context)] or keys
        lines = lines_in_wgs84(source, feedback)
        if not lines:
            raise QgsProcessingException("The route layer has no line to use.")
        allpts = [p for line in lines for p in line]
        box = core.box_around(allpts, feet)
        if (box[2] - box[0]) > 0.3 or (box[3] - box[1]) > 0.3:
            raise QgsProcessingException("That route is too big for a shared map service (more than about 20 miles across). Select one route.")
        feedback.pushInfo("Asking the map service about %d kinds of place near %d line(s)." % (len(picked), len(lines)))
        answer = core.fetch(core.overpass_query(box, picked), log=feedback.pushInfo)
        fields = QgsFields()
        for n, t in (("kind", QVariant.String), ("kindLabel", QVariant.String), ("group", QVariant.String),
                     ("name", QVariant.String), ("hours", QVariant.String), ("address", QVariant.String),
                     ("lookup", QVariant.String), ("feetFromRoute", QVariant.Int), ("osm", QVariant.String)):
            fields.append(QgsField(n, t))
        sink, dest = self.parameterAsSink(parameters, self.OUTPUT, context, fields, QgsWkbTypes.Point, WGS84)
        best = {}
        for line in lines:
            for p in core.nearby(answer["elements"], line, feet, picked):
                if p["osm"] not in best or p["feet"] < best[p["osm"]]["feet"]:
                    best[p["osm"]] = p
        for p in sorted(best.values(), key=lambda p: p["feet"]):
            f = QgsFeature(fields)
            f.setGeometry(QgsGeometry.fromPointXY(QgsPointXY(p["lon"], p["lat"])))
            f.setAttributes([p["kind"], p["kindLabel"], p["group"], p["name"], p["hours"], p["address"], p["lookup"], p["feet"], p["osm"]])
            sink.addFeature(f, QgsFeatureSink.FastInsert)
        feedback.pushInfo("%d places within %d feet." % (len(best), feet))
        return {self.OUTPUT: dest}


class CompareTrackAlgorithm(QgsProcessingAlgorithm):
    TRACK, ROUTE, TOL, OUTPUT = "TRACK", "ROUTE", "TOL", "OUTPUT"

    def name(self):
        return "comparetrack"

    def displayName(self):
        return "Compare a GPS track with a route"

    def group(self):
        return "Route checks"

    def groupId(self):
        return "routechecks"

    def shortHelpString(self):
        return ("Says how closely a recorded GPS track follows a traced route. The log reports the share of the track "
                "within the tolerance of the route, the share of the route covered by the track, and the farthest "
                "the track strays, in feet. The output holds the stretches of the track that drift beyond the "
                "tolerance, so you can look at them against the sources. A person still decides whether a route "
                "is right: this only finds the places to look.")

    def createInstance(self):
        return CompareTrackAlgorithm()

    def initAlgorithm(self, config=None):
        self.addParameter(QgsProcessingParameterFeatureSource(self.TRACK, "GPS track (line)", [QgsProcessing.TypeVectorLine]))
        self.addParameter(QgsProcessingParameterFeatureSource(self.ROUTE, "Traced route (line)", [QgsProcessing.TypeVectorLine]))
        self.addParameter(QgsProcessingParameterNumber(self.TOL, "Tolerance (feet)", QgsProcessingParameterNumber.Double, 100, minValue=10, maxValue=1000))
        self.addParameter(QgsProcessingParameterFeatureSink(self.OUTPUT, "Stretches that drift", QgsProcessing.TypeVectorLine))

    def processAlgorithm(self, parameters, context, feedback):
        track_src = self.parameterAsSource(parameters, self.TRACK, context)
        route_src = self.parameterAsSource(parameters, self.ROUTE, context)
        if track_src is None:
            raise QgsProcessingException(self.invalidSourceError(parameters, self.TRACK))
        if route_src is None:
            raise QgsProcessingException(self.invalidSourceError(parameters, self.ROUTE))
        tol = self.parameterAsDouble(parameters, self.TOL, context)
        tracks = lines_in_wgs84(track_src, feedback)
        routes = lines_in_wgs84(route_src, feedback)
        if not tracks or not routes:
            raise QgsProcessingException("Both layers need at least one line.")
        track = [p for line in tracks for p in line]
        route = [p for line in routes for p in line]
        res = core.compare_track(track, route, tol)
        feedback.pushInfo("Track within %d feet of the route: %.0f%%" % (tol, res["track_within"] * 100))
        feedback.pushInfo("Route covered by the track:         %.0f%%" % (res["route_covered"] * 100))
        feedback.pushInfo("Farthest the track strays:          %d feet" % round(res["max_drift_feet"]))
        feedback.pushInfo("Drifting stretches:                 %d" % len(res["drift_runs"]))
        fields = QgsFields()
        fields.append(QgsField("startFeet", QVariant.Int))
        fields.append(QgsField("endFeet", QVariant.Int))
        sink, dest = self.parameterAsSink(parameters, self.OUTPUT, context, fields, QgsWkbTypes.LineString, WGS84)
        pts = res["points"]
        for a, b in res["drift_runs"]:
            seg = pts[a:b + 2] if b + 1 < len(pts) else pts[a:b + 1]
            if len(seg) < 2:
                continue
            f = QgsFeature(fields)
            f.setGeometry(QgsGeometry.fromPolylineXY([QgsPointXY(x, y) for x, y in seg]))
            f.setAttributes([int(core.line_feet(pts[:a + 1])) if a else 0, int(core.line_feet(pts[:b + 1]))])
            sink.addFeature(f, QgsFeatureSink.FastInsert)
        return {self.OUTPUT: dest}
