"""Plain-Python core of the Mardi Gras Tools plugin: no QGIS imports, so it can be tested anywhere.

Coordinates are (longitude, latitude). Distances are in feet. Map data: (c) OpenStreetMap
contributors, Open Database License. A place from the map is a lead, never a fact.
"""
import json
import math
import re
import time
import urllib.parse
import urllib.request

FEET_PER_METER = 3.280839895
EARTH_M = 6371008.8

# kind -> label, group, tag test, map-service selectors
KINDS = {
    # The specific nightlife kinds come first: a place gets the first kind that fits, so a bar named for a club is a club.
    "stripclub": ("Gentlemen's club", "Nightlife and food",
                  lambda t: t.get("amenity") == "stripclub" or "strip" in (t.get("club") or "").lower() or bool(t.get("adult_entertainment"))
                  or (t.get("amenity") in ("bar", "pub", "nightclub") and re.search(r"gentlem[ae]n|strip ?club|cabaret|burlesque|hustler|go-?go", t.get("name") or "", re.I) is not None),
                  ['["amenity"="stripclub"]', '["club"~"strip",i]', '["adult_entertainment"]',
                   '["amenity"~"^(bar|pub|nightclub)$"]["name"~"gentlem[ae]n|strip ?club|cabaret|burlesque|hustler|go-?go",i]']),
    # A bar tagged jazz is a jazz club, not a plain bar.
    "poker": ("Video poker or casino", "Nightlife and food",
              lambda t: t.get("amenity") in ("casino", "gambling") or t.get("leisure") == "adult_gaming_centre" or bool(t.get("gambling"))
              or (t.get("amenity") in ("bar", "pub", "restaurant", "fuel", "nightclub") and re.search(r"video poker|poker|casino|gaming", t.get("name") or "", re.I) is not None),
              ['["amenity"~"^(casino|gambling)$"]', '["leisure"="adult_gaming_centre"]', '["gambling"]',
               '["name"~"video poker|poker|casino|gaming",i]["amenity"~"^(bar|pub|restaurant|fuel|nightclub)$"]']),
    "jazz": ("Jazz club", "Nightlife and food",
             lambda t: "jazz" in (t.get("music_genre") or "").lower() or (t.get("amenity") in ("music_venue", "bar", "pub", "nightclub") and "jazz" in (t.get("name") or "").lower()),
             ['["music_genre"~"jazz",i]', '["amenity"~"^(music_venue|bar|pub|nightclub)$"]["name"~"jazz",i]']),
    "comedy": ("Comedy club", "Nightlife and food",
               lambda t: t.get("amenity") == "comedy_club" or t.get("theatre:genre") == "comedy" or (t.get("amenity") in ("theatre", "nightclub", "bar", "arts_centre", "music_venue") and "comedy" in (t.get("name") or "").lower()),
               ['["amenity"="comedy_club"]', '["theatre:genre"="comedy"]', '["amenity"~"^(theatre|nightclub|bar|arts_centre|music_venue)$"]["name"~"comedy",i]']),
    "bar": ("Bar", "Drinks", lambda t: t.get("amenity") in ("bar", "pub", "nightclub"), ['["amenity"~"^(bar|pub|nightclub)$"]']),
    "liquor": ("Liquor store", "Drinks", lambda t: t.get("shop") == "alcohol", ['["shop"="alcohol"]']),
    "fuel": ("Gas station", "Drinks", lambda t: t.get("amenity") == "fuel", ['["amenity"="fuel"]']),
    "restaurant": ("Restaurant", "Nightlife and food", lambda t: t.get("amenity") == "restaurant", ['["amenity"="restaurant"]']),
    "smoke": ("Smoke shop", "Smoke and cannabis", lambda t: t.get("shop") in ("tobacco", "e-cigarette"), ['["shop"~"^(tobacco|e-cigarette)$"]']),
    "dispensary": ("Dispensary", "Smoke and cannabis", lambda t: t.get("shop") == "cannabis", ['["shop"="cannabis"]']),
    "toilets": ("Restroom", "Services", lambda t: t.get("amenity") == "toilets", ['["amenity"="toilets"]']),
    "parking": ("Parking", "Services", lambda t: t.get("amenity") == "parking", ['["amenity"="parking"]']),
    "pharmacy": ("Pharmacy", "Services", lambda t: t.get("amenity") == "pharmacy", ['["amenity"="pharmacy"]']),
    "medical": ("Hospital, clinic or first aid", "Services",
                lambda t: t.get("amenity") in ("hospital", "clinic") or t.get("emergency") == "first_aid",
                ['["amenity"~"^(hospital|clinic)$"]', '["emergency"="first_aid"]']),
    "transit": ("Streetcar or bus stop", "Services", lambda t: t.get("railway") == "tram_stop" or t.get("highway") == "bus_stop",
                ['["railway"="tram_stop"]', '["highway"="bus_stop"]']),
}
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def _project(lat0):
    k = math.cos(math.radians(lat0))
    return lambda p: (math.radians(p[0]) * EARTH_M * k, math.radians(p[1]) * EARTH_M)


def feet_to_line(point, line):
    """Shortest distance in feet from a point to a line (a list of (lon, lat))."""
    proj = _project(point[1])
    ax, ay = proj(point)
    best = float("inf")
    for i in range(1, len(line)):
        x1, y1 = proj(line[i - 1])
        x2, y2 = proj(line[i])
        dx, dy = x2 - x1, y2 - y1
        len2 = dx * dx + dy * dy
        t = 0.0 if len2 == 0 else max(0.0, min(1.0, ((ax - x1) * dx + (ay - y1) * dy) / len2))
        best = min(best, math.hypot(ax - (x1 + t * dx), ay - (y1 + t * dy)))
    return best * FEET_PER_METER


def feet_between(a, b):
    """Distance in feet between two (lon, lat) points."""
    proj = _project(a[1])
    (x1, y1), (x2, y2) = proj(a), proj(b)
    return math.hypot(x2 - x1, y2 - y1) * FEET_PER_METER


def line_feet(line):
    proj = _project(line[0][1])
    pts = [proj(p) for p in line]
    return sum(math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) for i in range(1, len(pts))) * FEET_PER_METER


def box_around(line, feet):
    """[south, west, north, east] around a line, widened by `feet` on every side."""
    lats = [c[1] for c in line]
    lons = [c[0] for c in line]
    lat0 = (min(lats) + max(lats)) / 2
    d_lat = math.degrees((feet / FEET_PER_METER) / EARTH_M)
    d_lon = d_lat / math.cos(math.radians(lat0))
    return [min(lats) - d_lat, min(lons) - d_lon, max(lats) + d_lat, max(lons) + d_lon]


def overpass_query(bbox, kinds=None):
    s, w, n, e = ["%.6f" % x for x in bbox]
    parts = []
    for k in kinds or KINDS:
        for sel in KINDS[k][3]:
            for t in ("node", "way"):
                parts.append("%s%s(%s,%s,%s,%s);" % (t, sel, s, w, n, e))
    return "[out:json][timeout:90];(" + "".join(parts) + ");out center tags;"


def kind_of(tags):
    for k, spec in KINDS.items():
        if spec[2](tags or {}):
            return k
    return None


def fetch(query, rounds=4, log=lambda m: None):
    """Ask the public map servers, one after another, until one answers."""
    data = urllib.parse.urlencode({"data": query}).encode()
    for r in range(1, rounds + 1):
        for url in SERVERS:
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": "mardi-gras-tools-qgis/0.1"})
                with urllib.request.urlopen(req, timeout=100) as res:
                    return json.loads(res.read().decode("utf-8"))
            except Exception as e:  # a busy server answers with an error page
                log("%s: %s" % (url.split("/")[2], type(e).__name__))
        time.sleep(min(6 * r, 30))
    raise RuntimeError("no map service would answer")


def address_of(tags):
    """A short street address from the map's address tags, or None."""
    tags = tags or {}
    street = " ".join(x for x in (tags.get("addr:housenumber"), tags.get("addr:street")) if x)
    return ", ".join(x for x in (street, tags.get("addr:city")) if x) or None


def lookup_url(name, address, lon, lat):
    """A link that opens Google Maps on a place, so a person sees live hours there. Nothing is fetched from Google."""
    if not name:
        return None
    q = " ".join([name, address or "%.5f,%.5f" % (lat, lon)])
    return "https://www.google.com/maps/search/?api=1&query=" + urllib.parse.quote(q, safe="")


def nearby(elements, line, feet, kinds=None):
    """Places within `feet` of `line`, nearest first. `elements` is Overpass's list."""
    wanted = set(kinds or KINDS)
    seen, out = set(), []
    for el in elements:
        kind = kind_of(el.get("tags"))
        lon = el.get("lon", (el.get("center") or {}).get("lon"))
        lat = el.get("lat", (el.get("center") or {}).get("lat"))
        key = "%s/%s" % (el.get("type"), el.get("id"))
        if kind not in wanted or lon is None or lat is None or key in seen:
            continue
        seen.add(key)
        away = feet_to_line((lon, lat), line)
        if away <= feet:
            out.append({"kind": kind, "kindLabel": KINDS[kind][0], "group": KINDS[kind][1],
                        "name": (el.get("tags") or {}).get("name"), "feet": round(away), "osm": key, "lon": lon, "lat": lat,
                        "hours": (el.get("tags") or {}).get("opening_hours"), "address": address_of(el.get("tags")),
                        "lookup": lookup_url((el.get("tags") or {}).get("name"), address_of(el.get("tags")), lon, lat)})
    return sorted(out, key=lambda p: p["feet"])


def densify(line, step_feet):
    """Points along a line about `step_feet` apart, ends included."""
    out = [line[0]]
    proj = _project(line[0][1])
    for i in range(1, len(line)):
        (x1, y1), (x2, y2) = proj(line[i - 1]), proj(line[i])
        seg = math.hypot(x2 - x1, y2 - y1) * FEET_PER_METER
        n = max(1, int(math.ceil(seg / step_feet)))
        for j in range(1, n + 1):
            f = j / n
            out.append((line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f))
    return out


def compare_track(track, route, tolerance_feet=100.0, step_feet=50.0):
    """How closely a GPS track follows a traced route.

    Returns {"track_within": share of the track within tolerance of the route,
             "route_covered": share of the route within tolerance of the track,
             "max_drift_feet": the farthest the track strays from the route,
             "drift_runs": [(start_index, end_index)] runs of track points outside tolerance}.
    """
    tp = densify(track, step_feet)
    rp = densify(route, step_feet)
    d_track = [feet_to_line(p, route) for p in tp]
    d_route = [feet_to_line(p, track) for p in rp]
    runs, start = [], None
    for i, d in enumerate(d_track):
        if d > tolerance_feet and start is None:
            start = i
        if d <= tolerance_feet and start is not None:
            runs.append((start, i - 1))
            start = None
    if start is not None:
        runs.append((start, len(d_track) - 1))
    return {
        "track_within": sum(d <= tolerance_feet for d in d_track) / len(d_track),
        "route_covered": sum(d <= tolerance_feet for d in d_route) / len(d_route),
        "max_drift_feet": max(d_track),
        "drift_runs": runs,
        "points": tp,
    }
