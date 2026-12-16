import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import core  # noqa: E402

LINE = [(-90.1, 29.9), (-90.1, 29.91)]


class CoreTests(unittest.TestCase):
    def test_distance_on_and_beside_a_line(self):
        self.assertLess(core.feet_to_line((-90.1, 29.905), LINE), 1)
        d = core.feet_to_line((-90.099, 29.905), LINE)
        self.assertTrue(310 < d < 330, d)

    def test_past_the_end_is_to_the_end(self):
        d = core.feet_to_line((-90.1, 29.92), LINE)
        self.assertTrue(3600 < d < 3700, d)

    def test_line_length(self):
        self.assertTrue(3600 < core.line_feet(LINE) < 3700)

    def test_kinds_come_from_tags(self):
        self.assertEqual(core.kind_of({"amenity": "pub"}), "bar")
        self.assertEqual(core.kind_of({"shop": "alcohol"}), "liquor")
        self.assertEqual(core.kind_of({"railway": "tram_stop"}), "transit")
        self.assertIsNone(core.kind_of({"shop": "bakery"}))

    def test_nearby_keeps_inside_nearest_first_once_each(self):
        els = [
            {"type": "node", "id": 1, "lat": 29.905, "lon": -90.0995, "tags": {"amenity": "bar", "name": "A"}},
            {"type": "node", "id": 1, "lat": 29.905, "lon": -90.0995, "tags": {"amenity": "bar", "name": "A"}},
            {"type": "way", "id": 2, "center": {"lat": 29.905, "lon": -90.1001}, "tags": {"shop": "alcohol"}},
            {"type": "node", "id": 3, "lat": 29.905, "lon": -90.09, "tags": {"amenity": "fuel"}},
            {"type": "node", "id": 4, "lat": 29.905, "lon": -90.1, "tags": {"shop": "bakery"}},
        ]
        got = core.nearby(els, LINE, 500)
        self.assertEqual([p["osm"] for p in got], ["way/2", "node/1"])
        self.assertEqual(core.nearby(els, LINE, 500, ["bar"])[0]["name"], "A")

    def test_new_kinds(self):
        self.assertEqual(core.kind_of({"shop": "tobacco"}), "smoke")
        self.assertEqual(core.kind_of({"shop": "cannabis"}), "dispensary")
        self.assertEqual(core.kind_of({"amenity": "stripclub"}), "stripclub")
        self.assertEqual(core.kind_of({"amenity": "restaurant"}), "restaurant")
        self.assertEqual(core.kind_of({"amenity": "comedy_club"}), "comedy")
        self.assertEqual(core.kind_of({"amenity": "bar", "music_genre": "jazz"}), "jazz")
        self.assertEqual(core.kind_of({"amenity": "bar"}), "bar")

    def test_address_and_lookup(self):
        self.assertEqual(core.address_of({"addr:housenumber": "12", "addr:street": "Main Street"}), "12 Main Street")
        self.assertIsNone(core.address_of({}))
        self.assertIsNone(core.lookup_url(None, None, -90.1, 29.9))
        self.assertIn("Corner%20Cafe%2012%20Main%20Street", core.lookup_url("Corner Cafe", "12 Main Street", -90.1, 29.9))

    def test_query_has_a_box_and_all_kinds(self):
        q = core.overpass_query([29.9, -90.1, 29.91, -90.09])
        self.assertIn("29.900000,-90.100000,29.910000,-90.090000", q)
        for word in ("bar|pub|nightclub", "alcohol", "fuel", "toilets", "tram_stop", "stripclub", "cannabis", "tobacco", "restaurant", "jazz", "comedy"):
            self.assertIn(word, q)

    def test_densify_spaces_points(self):
        pts = core.densify(LINE, 100)
        self.assertGreater(len(pts), 30)
        self.assertEqual(pts[0], LINE[0])
        self.assertEqual(pts[-1], LINE[-1])

    def test_a_track_on_the_route_matches_and_a_detour_drifts(self):
        route = [(-90.1, 29.9), (-90.1, 29.91), (-90.09, 29.91)]
        same = core.compare_track(route, route, 100)
        self.assertEqual(same["track_within"], 1.0)
        self.assertEqual(same["route_covered"], 1.0)
        self.assertEqual(same["drift_runs"], [])
        detour = [(-90.1, 29.9), (-90.1, 29.905), (-90.103, 29.905), (-90.103, 29.91), (-90.09, 29.91)]
        res = core.compare_track(detour, route, 100)
        self.assertLess(res["track_within"], 1.0)
        self.assertGreater(res["max_drift_feet"], 250)
        self.assertTrue(res["drift_runs"])


if __name__ == "__main__":
    unittest.main()
