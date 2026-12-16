"""Builds qgis/qfield/mardi-gras-qfield.zip: a QGIS project for QField that needs no signal.

Run through QGIS's own Python (see docs/qgis.md): node scripts/qgis.mjs qfield
It reads qgis/mobile/mardi-gras.gpkg (written by `node scripts/qgis.mjs package`). The street map is
drawn from OpenStreetMap data cut around the routes (scripts/offline-basemap.mjs), not from downloaded
tiles. Map data: (c) OpenStreetMap contributors, Open Database License.

Made for a phone: it opens on New Orleans, not the whole Gulf; layers appear only at scales where they
read well; parade dots cluster when zoomed out; a tap shows a short card (aliases, hidden codes, a
summary line); bookmarks jump to every region and route; map themes switch views in one tap.
"""
import os
import re
import shutil
import sys
import zipfile

from qgis.core import (
    QgsApplication, QgsBookmark, QgsDefaultValue, QgsVectorFileWriter, QgsCategorizedSymbolRenderer, QgsCoordinateReferenceSystem, QgsCoordinateTransform,
    QgsEditorWidgetSetup, QgsField, QgsRasterLayer, QgsFillSymbol, QgsLineSymbol, QgsMapLayer, QgsMapThemeCollection, QgsMarkerSymbol,
    QgsPalLayerSettings, QgsPointClusterRenderer, QgsProject, QgsReferencedRectangle, QgsRectangle,
    QgsRendererCategory, QgsSingleSymbolRenderer, QgsTextBufferSettings, QgsTextFormat, QgsVectorLayer,
    QgsVectorLayerSimpleLabeling,
)
from qgis.PyQt.QtCore import QVariant
from qgis.PyQt.QtGui import QColor, QFont

try:
    from qgis.core import Qgis
except ImportError:  # pragma: no cover
    Qgis = None

HERE = os.path.dirname(os.path.abspath(__file__))
GPKG = os.path.join(HERE, "mobile", "mardi-gras.gpkg")
OUTDIR = os.path.join(HERE, "qfield")
VERSION = "v11"
NAME = "mardi-gras-nola-" + VERSION  # a new name per version: QField remembers the view of a project by name
START = (-90.1200, 29.9150, -90.0450, 29.9750)  # New Orleans, Uptown to the Quarter: west, south, east, north
if not os.path.exists(GPKG):
    sys.exit("missing %s: run node scripts/qgis.mjs package first" % GPKG)

QgsApplication.setPrefixPath(os.environ.get("QGIS_PREFIX_PATH", ""), True)
app = QgsApplication([], False)
app.initQgis()

shutil.rmtree(OUTDIR, ignore_errors=True)
os.makedirs(OUTDIR)
gpkg = os.path.join(OUTDIR, "mardi-gras.gpkg")
shutil.copy(GPKG, gpkg)

WGS84 = QgsCoordinateReferenceSystem("EPSG:4326")
project = QgsProject.instance()
project.setCrs(QgsCoordinateReferenceSystem("EPSG:3857"))
project.setTitle("Mardi Gras Mambo: routes and places, offline")
project.setBackgroundColor(QColor("#f2efe9"))
if Qgis is not None and hasattr(Qgis, "FilePathType"):
    project.setFilePathStorage(Qgis.FilePathType.Relative)


def load(name, title):
    layer = QgsVectorLayer("%s|layername=%s" % (gpkg, name), title, "ogr")
    if not layer.isValid():
        print("skipping %s: not in the package" % name)
        return None
    layer.setReadOnly(True)
    project.addMapLayer(layer)
    return layer


def categories(field, table, symbol):
    cats = []
    for value, (color, label, size) in table.items():
        s = symbol(size)
        s.setColor(QColor(color))
        cats.append(QgsRendererCategory(value, s, label))
    return QgsCategorizedSymbolRenderer(field, cats)


def label(layer, field, size=5, zoomed_in_to=None, zoomed_out_to=None, along_line=False, expression=False):
    """Labels show between two scale denominators: not farther out than `zoomed_out_to`, not closer than `zoomed_in_to`."""
    s = QgsPalLayerSettings()
    s.fieldName = field
    s.isExpression = expression
    f = QgsTextFormat()
    f.setFont(QFont("Arial"))
    f.setSize(size)
    b = QgsTextBufferSettings()
    b.setEnabled(True)
    b.setSize(0.8)
    f.setBuffer(b)
    s.setFormat(f)
    if along_line:
        try:
            s.placement = Qgis.LabelPlacement.Line
        except Exception:
            s.placement = QgsPalLayerSettings.Line
    if zoomed_out_to or zoomed_in_to:
        s.scaleVisibility = True
        s.minimumScale = zoomed_out_to or 0
        s.maximumScale = zoomed_in_to or 0
    layer.setLabeling(QgsVectorLayerSimpleLabeling(s))
    layer.setLabelsEnabled(True)


def visible_between(layer, zoomed_out_to):
    """The layer draws only when the scale denominator is at most `zoomed_out_to` (closer in than 1:N)."""
    layer.setScaleBasedVisibility(True)
    layer.setMinimumScale(zoomed_out_to)
    layer.setMaximumScale(0)


def not_tappable(layer):
    """A tap highlights every identifiable layer under the finger, so a region box or a park paints the whole screen yellow.
    Backdrop layers are made not identifiable: only parades, routes, places and walking paths answer a tap."""
    layer.setFlags(layer.flags() & ~QgsMapLayer.Identifiable)


def card(layer, title_expr, aliases, hidden, virtual=()):
    """What a tap shows: a title, readable field names, no codes, and short summary lines."""
    layer.setDisplayExpression(title_expr)
    for expr_name, expr in virtual:
        layer.addExpressionField(expr, QgsField(expr_name, QVariant.String))
    for field, alias in aliases.items():
        i = layer.fields().indexFromName(field)
        if i >= 0:
            layer.setFieldAlias(i, alias)
    for field in list(hidden) + ["fid"]:
        i = layer.fields().indexFromName(field)
        if i >= 0:
            layer.setEditorWidgetSetup(i, QgsEditorWidgetSetup("Hidden", {}))


order = []  # bottom to top


def _spot_options():
    o = QgsVectorFileWriter.SaveVectorOptions()
    o.driverName = "GPKG"
    o.layerName = "where_i_parked"
    o.actionOnExistingFile = QgsVectorFileWriter.CreateOrOverwriteLayer
    return o

# An online street map underneath, drawn tile by tile only while there is signal and only for the view on screen
# (normal use of OpenStreetMap's tile servers; nothing is pre-fetched). With no signal it is blank and the
# offline streets below take over once zoomed in.
online = QgsRasterLayer(
    "type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0&crs=EPSG3857",
    "Street map, online (c) OpenStreetMap contributors", "wms",
)
if online.isValid():
    project.addMapLayer(online)
    not_tappable(online)
    order.append(online)
LINE = lambda w: QgsLineSymbol.createSimple({"width": str(w), "capstyle": "round", "joinstyle": "round"})
DOT = lambda size: QgsMarkerSymbol.createSimple({"size": str(size), "outline_color": "white", "outline_width": "0.2"})

water = load("base_water", "Water")
if water:
    water.setRenderer(QgsSingleSymbolRenderer(QgsFillSymbol.createSimple({"color": "#aad3df", "outline_style": "no"})))
    visible_between(water, 400000)
    not_tappable(water)
    order.append(water)
parks = load("base_parks", "Parks")
if parks:
    parks.setRenderer(QgsSingleSymbolRenderer(QgsFillSymbol.createSimple({"color": "#cdebb0", "outline_style": "no"})))
    visible_between(parks, 250000)
    not_tappable(parks)
    order.append(parks)
streets = load("base_streets", "Streets (OpenStreetMap)")
if streets:
    streets.setRenderer(categories("kind", {
        "motorway": ("#e892a2", "Motorway", 1.0), "trunk": ("#f9b29c", "Trunk", 0.9), "primary": ("#fcd6a4", "Primary", 0.8),
        "secondary": ("#f7fabf", "Secondary", 0.65), "tertiary": ("#ffffff", "Tertiary", 0.55),
        "residential": ("#ffffff", "Residential", 0.42), "service": ("#e4e4e4", "Service", 0.2),
        "cycleway": ("#9ab3e6", "Cycleway", 0.15),
    }, LINE))
    streets.renderer().setSourceSymbol(LINE(0.3))
    streets.renderer().sourceSymbol().setColor(QColor("#ffffff"))
    label(streets, "name", 5, zoomed_out_to=12000, along_line=True)
    visible_between(streets, 150000)
    card(streets, '"name"', {"name": "Street", "kind": "Kind"}, ["osm"])
    not_tappable(streets)
    order.append(streets)
tram = load("base_tram", "Streetcar lines")
if tram:
    tram.setRenderer(QgsSingleSymbolRenderer(QgsLineSymbol.createSimple({"color": "#7f7f7f", "width": "0.4", "line_style": "dash"})))
    visible_between(tram, 150000)
    not_tappable(tram)
    order.append(tram)

regions = load("regions", "Regions")
if regions:
    regions.setRenderer(QgsSingleSymbolRenderer(QgsFillSymbol.createSimple({"color": "0,0,0,0", "outline_color": "#5b2c83", "outline_width": "0.2", "outline_style": "dash"})))
    label(regions, "name", 5, zoomed_in_to=300000)  # region names only while zoomed far out
    card(regions, '"name"', {"name": "Region", "counties": "Parishes and counties", "places": "Places"}, ["id", "slug"])
    not_tappable(regions)
    order.append(regions)

import json  # noqa: E402

KINDS_PATH = os.path.join(HERE, "layers", "kinds.json")
KINDS = json.load(open(KINDS_PATH, encoding="utf8")) if os.path.exists(KINDS_PATH) else {}


def kinds_in(*groups, size=1.5):
    """The kinds of place in a group or groups, as the categories a renderer takes: {kind: (color, label, size)}."""
    return {k: (v["color"], v["label"], size) for k, v in KINDS.items() if v["group"] in groups}


SERVICES = kinds_in("Services")
DRINKS = kinds_in("Drinks")
PLACE_ALIASES = {"kindLabel": "Kind", "routes": "Near route", "feetFromRoute": "Feet from the route", "cuisine": "Cuisine"}
PLACE_HIDDEN = ["kind", "group", "osm", "name", "hours", "address", "lookup", "cuisine", "parkingType", "fee", "access", "capacity", "maxstay"]
PLACE_LINES = [
    ("Called", "coalesce(\"name\", 'No name on the map')"),
    ("Hours", "CASE WHEN \"hours\" IS NULL THEN 'Not listed on the map. Use the Google link for live hours.' ELSE \"hours\" || ' (from the map, may be out of date)' END"),
    ("Address", "coalesce(\"address\", 'Not listed on the map')"),
    ("Google Maps", "coalesce(\"lookup\", 'No name to look up')"),
    ("Note", "'OpenStreetMap, volunteer-edited: a place may have closed. Open or closed now is not known here.'"),
]


# Parking says only what the map says. "Not listed" is never "free" or "public": a lot tagged private or customers
# only is shown as that, because parking there can get a car towed.
PARKING_LINES = [
    ("Called", "coalesce(\"name\", 'No name on the map')"),
    ("Kind", "coalesce(\"parkingType\", 'Not listed on the map')"),
    ("Who may park", "CASE WHEN \"access\" IN ('private', 'customers', 'no', 'permit', 'delivery', 'destination') THEN 'Not open to everyone: ' || \"access\" WHEN \"access\" IN ('yes', 'public') THEN 'Public, from the map' WHEN \"access\" = 'permissive' THEN 'Open for now, at the owner''s permission' ELSE 'Not listed on the map. Check the signs.' END"),
    ("Fee", "coalesce(\"fee\", 'Not listed on the map. Check the signs.')"),
    ("Spaces", "coalesce(to_string(\"capacity\"), 'Not listed on the map')"),
    ("Time limit", "coalesce(\"maxstay\", 'Not listed on the map')"),
    ("Google Maps", "coalesce(\"lookup\", 'No name to look up')"),
    ("Note", "'OpenStreetMap, volunteer-edited. Event days can close lots and streets. Closing times and prices are not known here.'"),
]


STATE_LINES = [(n, e) for n, e in PLACE_LINES if n != "Note"] + [
    ("Note", "coalesce(\"note\", 'OpenStreetMap, volunteer-edited: a place may have closed. Open or closed now is not known here.')"),
]


def place_layer(name, title, renderer_table, off=False, lines=None):
    """A layer of places near the routes. `off` leaves it in the project but switched off, to tick on when wanted."""
    layer = load(name, title)
    if not layer:
        return None
    layer.setRenderer(categories("kind", renderer_table, DOT))
    label(layer, "name", 4.5, zoomed_out_to=4000)
    visible_between(layer, 40000)
    card(layer, 'coalesce("name", "kindLabel")', PLACE_ALIASES, PLACE_HIDDEN + ["note", "source"] if lines else PLACE_HIDDEN, lines or PLACE_LINES)
    order.append(layer)
    if off:
        switched_off.append(layer)
    return layer


switched_off = []
nearby = load("near_routes", "Near the routes: services, drinks and fuel (OpenStreetMap, volunteer-edited)")
if nearby:
    sm = nearby.styleManager()
    nearby.setRenderer(categories("kind", {**SERVICES, **DRINKS}, DOT))
    sm.addStyleFromLayer("everything")
    nearby.setRenderer(categories("kind", SERVICES, DOT))
    sm.addStyleFromLayer("services")
    nearby.setRenderer(categories("kind", DRINKS, DOT))
    sm.addStyleFromLayer("drinks")
    nearby.setRenderer(categories("kind", {**SERVICES, **DRINKS}, DOT))
    sm.setCurrentStyle("everything")
    label(nearby, "name", 4.5, zoomed_out_to=4000)
    visible_between(nearby, 40000)
    card(nearby, 'coalesce("name", "kindLabel")', PLACE_ALIASES, PLACE_HIDDEN, PLACE_LINES)
    order.append(nearby)
parking = place_layer("near_parking", "Parking near the routes (OpenStreetMap, volunteer-edited: check the signs)", kinds_in("Parking"), lines=PARKING_LINES)
nightlife = place_layer("near_nightlife", "Food and nightlife: restaurants, jazz, comedy, gentlemen's clubs (off until you tick it)", kinds_in("Nightlife and food"), off=True)
smoke = place_layer("near_smoke", "Smoke shops and dispensaries (off until you tick it)", kinds_in("Smoke and cannabis"), off=True)

state_clubs = place_layer("state_clubs", "Statewide: gentlemen's clubs, jazz and comedy clubs, smoke shops, dispensaries (off until you tick it)",
                          kinds_in("Nightlife and food", "Smoke and cannabis"), off=True, lines=STATE_LINES)
state_bars = place_layer("state_bars", "Statewide: bars and liquor stores (off until you tick it)", kinds_in("Drinks"), off=True, lines=STATE_LINES)
for layer in (state_clubs, state_bars):
    if layer:
        layer.setScaleBasedVisibility(True)
        layer.setMinimumScale(400000)  # these are many points: draw them from about 1:400,000 and closer

walking = load("walking", "Getting there: walking paths (estimates)")
if walking:
    walking.setRenderer(QgsSingleSymbolRenderer(QgsLineSymbol.createSimple({"color": "#212529", "width": "0.55", "line_style": "dash", "capstyle": "round"})))
    label(walking, "\"minutes\" || ' min'", 5, zoomed_out_to=8000, along_line=True, expression=True)
    visible_between(walking, 25000)
    card(walking, '"direction"',
         {"direction": "Path", "feet": "Feet", "minutes": "Minutes on foot", "note": "Note"},
         ["route", "kind", "kindLabel", "name"],
         [("From or to", "coalesce(\"name\", \"kindLabel\" || ' with no name on the map')")])
    order.append(walking)

routes = load("routes", "Traced routes")
if routes:
    routes.setRenderer(categories("review", {
        "developer-reviewed": ("#1b7f3b", "Reviewed by a developer", 0.7), "unreviewed": ("#d9480f", "Unreviewed trace", 0.7),
    }, lambda w: QgsLineSymbol.createSimple({"width": str(w), "capstyle": "round", "joinstyle": "round"})))
    label(routes, "group", 5, zoomed_out_to=30000, along_line=True)
    visible_between(routes, 400000)
    card(routes, '"group"', {"group": "Route", "town": "Town", "miles": "Miles", "legs": "Legs", "parades": "Parades on it", "review": "Review", "season": "Season"},
         ["region", "year", "directionKnown"])
    not_tappable(routes)  # hidden by default; parade_routes carries the same lines
    order.append(routes)

parade_routes = load("parade_routes", "Parade routes (colored by how sure the date is)")
if parade_routes:
    parade_routes.setRenderer(categories("evidence", {
        "confirmed": ("#1b7f3b", "Confirmed", 0.9), "reported": ("#1971c2", "Reported", 0.9), "expected": ("#868e96", "Expected", 0.9),
    }, lambda w: QgsLineSymbol.createSimple({"width": str(w), "capstyle": "round", "joinstyle": "round"})))
    label(parade_routes, "name", 5, zoomed_out_to=15000, along_line=True)
    visible_between(parade_routes, 400000)
    card(parade_routes, '"name"',
         {"name": "Parade", "place": "Town", "miles": "Route miles", "review": "Route reviewed?", "directionKnown": "Direction known", "date": "Date", "time": "Time", "evidence": "How sure"},
         ["id", "group", "date", "time", "usualTime"],
         [("When", "coalesce(\"date\", 'no date yet') || CASE WHEN \"time\" IS NOT NULL THEN ', ' || format_date(\"time\", 'HH:mm') WHEN \"usualTime\" IS NOT NULL THEN ', no time posted yet, usually ' || format_date(\"usualTime\", 'HH:mm') || ' (past seasons)' ELSE ', time not posted yet' END"),
          ("Sure", "CASE WHEN \"evidence\" = 'confirmed' THEN 'Confirmed on a page the organizer, city or transit authority runs' "
                   "WHEN \"evidence\" = 'reported' THEN 'Reported by tourism or news, not yet by the organizer' ELSE 'Expected: no date posted yet, so this is the usual slot' END")])
    order.append(parade_routes)

parades = load("parades", "Parades (season date)")
if parades:
    inner = categories("evidence", {
        "confirmed": ("#1b7f3b", "Confirmed on an organizer, city or transit page", 1.8),
        "reported": ("#1971c2", "Reported by tourism or news", 1.8),
        "expected": ("#868e96", "Expected from the usual slot", 1.8),
    }, DOT)
    cluster = QgsPointClusterRenderer()
    cluster.setEmbeddedRenderer(inner)
    cluster.setTolerance(4)
    try:
        cs = cluster.clusterSymbol()
        cs.symbolLayer(0).setColor(QColor("#5b2c83"))  # the circle only: layer 1 is the count, which stays white
        cs.setSize(4.5)
    except Exception:
        pass
    parades.setRenderer(cluster)
    label(parades, "name", 5, zoomed_out_to=30000)
    card(parades, '"name"',
         {"name": "Parade", "place": "Town", "date": "Date", "time": "Time", "evidence": "How sure", "counties": "County or parish"},
         ["id", "region", "state", "tags", "group", "atRouteStart", "date", "time", "usualTime", "routeStatus"],
         [("Route line", "CASE WHEN \"group\" IS NOT NULL AND \"atRouteStart\" THEN 'Its route is drawn on the map from this dot' WHEN \"routeStatus\" = 'map-seen' THEN 'A route map exists but is not traced yet' WHEN \"routeStatus\" = 'text' THEN 'Route described in words, not traced yet' ELSE 'No route posted yet' END"),
          ("When", "coalesce(\"date\", 'no date yet') || CASE WHEN \"time\" IS NOT NULL THEN ', ' || format_date(\"time\", 'HH:mm') WHEN \"usualTime\" IS NOT NULL THEN ', no time posted yet, usually ' || format_date(\"usualTime\", 'HH:mm') || ' (past seasons)' ELSE ', time not posted yet' END"),
          ("Sure", "CASE WHEN \"evidence\" = 'confirmed' THEN 'Confirmed on a page the organizer, city or transit authority runs' "
                   "WHEN \"evidence\" = 'reported' THEN 'Reported by tourism or news, not yet by the organizer' ELSE 'Expected: no date posted yet, so this is the usual slot' END")])
    order.append(parades)

# Where I parked: an empty point table a person fills on the phone. It is the only layer a person can edit. A tap
# on the map adds a pin with the time already filled in and a space for a note ("level 3, by the stairs"). The pins
# live in the project's own file on the phone and go nowhere: nothing is sent, and no account is involved.
SPOT = "where_i_parked"
mem = QgsVectorLayer("Point?crs=EPSG:4326&field=parked_at:datetime&field=note:string(200)", SPOT, "memory")
saved = QgsVectorFileWriter.writeAsVectorFormatV3(mem, gpkg, project.transformContext(), _spot_options())
if saved[0] != QgsVectorFileWriter.NoError:
    sys.exit("could not add the parking spot table: %s" % (saved[1],))
spot = QgsVectorLayer("%s|layername=%s" % (gpkg, SPOT), "Where I parked (tap + to add a pin; stays on this phone)", "ogr")
if not spot.isValid():
    sys.exit("the parking spot table did not open")
project.addMapLayer(spot)
spot.setDisplayExpression("'Parked ' || coalesce(format_date(\"parked_at\", 'ddd HH:mm'), '')")
spot.setRenderer(QgsSingleSymbolRenderer(QgsMarkerSymbol.createSimple({"name": "diamond", "color": "#1c7ed6", "size": "6", "outline_color": "white", "outline_width": "0.8"})))
label(spot, "'P  ' || coalesce(\"note\", '')", 5.5, expression=True)
spot.setDefaultValueDefinition(spot.fields().indexFromName("parked_at"), QgsDefaultValue("now()", True))
spot.setFieldAlias(spot.fields().indexFromName("parked_at"), "Parked at")
spot.setFieldAlias(spot.fields().indexFromName("note"), "Note (level, landmark)")
i = spot.fields().indexFromName("fid")
if i >= 0:
    spot.setEditorWidgetSetup(i, QgsEditorWidgetSetup("Hidden", {}))
order.append(spot)  # last, so it draws on top of everything

root = project.layerTreeRoot()
for layer in order:  # `order` runs bottom to top; each one inserted at 0 goes above the last
    node = root.findLayer(layer.id())
    clone = node.clone()
    root.insertChildNode(0, clone)
    root.removeChildNode(node)

for layer in switched_off:
    root.findLayer(layer.id()).setItemVisibilityChecked(False)  # in the project, ticked off: tick them to show
if routes:
    root.findLayer(routes.id()).setItemVisibilityChecked(False)  # the parade routes below it carry the same lines, colored by how sure the date is

# Start on New Orleans.
to_map = QgsCoordinateTransform(WGS84, project.crs(), project)
start = QgsRectangle(START[0], START[1], START[2], START[3])
start_ref = QgsReferencedRectangle(to_map.transformBoundingBox(start), project.crs())
project.viewSettings().setDefaultViewExtent(start_ref)
project.viewSettings().setPresetFullExtent(start_ref)

# Bookmarks: the start and every region. QField draws each bookmark as a pin, so routes are not bookmarked; the search button finds them.
mgr = project.bookmarkManager()
def bookmark(name, group, rect):
    b = QgsBookmark()
    b.setName(name)
    b.setGroup(group)
    b.setExtent(QgsReferencedRectangle(rect, WGS84))
    mgr.addBookmark(b)
bookmark("New Orleans, Uptown to the Quarter", "Start here", start)
if regions:
    for f in sorted(regions.getFeatures(), key=lambda f: f["name"]):
        bookmark(f["name"], "Regions", f.geometry().boundingBox())
# Map themes: one tap each.
def theme(name, layers_and_styles):
    rec = QgsMapThemeCollection.MapThemeRecord()
    recs = []
    for layer, style in list(layers_and_styles) + ([] if any(l is spot for l, _ in layers_and_styles) else [(spot, None)]):
        r = QgsMapThemeCollection.MapThemeLayerRecord(layer)
        if style:
            r.currentStyle = style
            r.usingCurrentStyle = True
        recs.append(r)
    rec.setLayerRecords(recs)
    project.mapThemeCollection().insert(name, rec)
base = [l for l in (online, water, parks, streets, tram) if l]
if routes and parades:
    theme("Everything", [(l, "everything" if l is nearby else None) for l in order if l not in switched_off])
    theme("Routes only", [(l, None) for l in base + [x for x in (regions, parade_routes) if x]])
    theme("Parades only", [(l, None) for l in base + [x for x in (regions, parades) if x]])
    if nearby:
        theme("Walking plan", [(l, "services" if l is nearby else None) for l in base + [x for x in (parade_routes, nearby, parking) if x]])
        theme("Drinks and fuel", [(l, "drinks" if l is nearby else None) for l in base + [parade_routes, nearby]])
        if nightlife:
            theme("Food and nightlife", [(l, "services" if l is nearby else None) for l in base + [x for x in (parade_routes, nightlife) if x]])
        if state_bars:
            theme("Statewide bars and liquor", [(l, None) for l in base + [state_bars]])
        if state_clubs:
            theme("Statewide clubs, smoke shops, dispensaries", [(l, None) for l in base + [state_clubs]])
        if smoke:
            theme("Smoke and cannabis", [(l, None) for l in base + [x for x in (parade_routes, smoke) if x]])
        if walking:
            theme("Getting there", [(l, "services" if l is nearby else None) for l in base + [x for x in (parade_routes, walking, nearby, parking, parades) if x]])

# QGIS fills the project's author with the saver's full name; leave it empty.
meta = project.metadata()
meta.setAuthor("")
project.setMetadata(meta)

out = os.path.join(OUTDIR, NAME + ".qgz")
project.write(out)


def strip_author(qgz_path):
    """QGIS records who saved a project (login name and full name) in the file. The package is shared, so blank both."""
    tmp = qgz_path + ".tmp"
    with zipfile.ZipFile(qgz_path) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename.endswith(".qgs"):
                text = data.decode("utf8")
                text = re.sub(r'saveUser="[^"]*"', 'saveUser=""', text)
                text = re.sub(r'saveUserFull="[^"]*"', 'saveUserFull=""', text)
                data = text.encode("utf8")
            zout.writestr(item, data)
    os.replace(tmp, qgz_path)


strip_author(out)
zpath = os.path.join(OUTDIR, NAME + ".zip")
with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(out, NAME + "/" + NAME + ".qgz")
    z.write(gpkg, NAME + "/mardi-gras.gpkg")
print("wrote", zpath, "(%.1f MB), %d bookmarks, %d themes" % (os.path.getsize(zpath) / 1e6, len(mgr.bookmarks()), len(project.mapThemeCollection().mapThemes())))
app.exitQgis()
