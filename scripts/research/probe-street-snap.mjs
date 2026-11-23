// Feasibility probe, 11-23-26: can free open-data services turn a parade's street names into a
// line that follows the streets? Uses the Overpass API (OpenStreetMap data) to find where two
// named streets meet, and the OSRM demo router to join the corners along the road network.
// Both are free public services with usage policies; this makes a handful of requests.
// Run: node scripts/research/probe-street-snap.mjs

const OVERPASS = "https://overpass-api.de/api/interpreter";
const OSRM = "https://router.project-osrm.org/route/v1/driving";
const UA = { "user-agent": "parade-route-authoring-probe/0.1" };

// Ocean Springs night parade, as its organiser publishes it:
// Front Beach, north on Porter Ave, left on Washington Ave, right on Government St.
const town = { name: "Ocean Springs", bbox: [30.38, -88.86, 30.44, -88.76] }; // south, west, north, east
const corners = [
  ["Front Beach Drive", "Porter Avenue"],
  ["Porter Avenue", "Washington Avenue"],
  ["Washington Avenue", "Government Street"],
  ["Government Street", "Holcomb Boulevard"],
];

async function intersection([a, b], bbox) {
  const box = bbox.join(",");
  const q = `[out:json][timeout:25];
way["highway"]["name"="${a}"](${box})->.a;
way["highway"]["name"="${b}"](${box})->.b;
node(w.a)(w.b);
out;`;
  const res = await fetch(OVERPASS, { method: "POST", headers: UA, body: new URLSearchParams({ data: q }) });
  if (!res.ok) throw new Error(`overpass ${res.status}`);
  const json = await res.json();
  return json.elements.map((n) => [n.lon, n.lat]);
}

const points = [];
for (const pair of corners) {
  const found = await intersection(pair, town.bbox);
  console.log(`${pair.join(" & ")}: ${found.length} node(s)${found[0] ? ` first ${found[0].map((x) => x.toFixed(5)).join(",")}` : ""}`);
  if (found[0]) points.push(found[0]);
  await new Promise((r) => setTimeout(r, 1500));
}

if (points.length >= 2) {
  const coords = points.map((p) => p.join(",")).join(";");
  const res = await fetch(`${OSRM}/${coords}?overview=full&geometries=geojson`, { headers: UA });
  const json = await res.json();
  const route = json.routes?.[0];
  console.log(route
    ? `route: ${(route.distance / 1609.344).toFixed(2)} miles, ${route.geometry.coordinates.length} points`
    : `no route: ${json.code} ${json.message ?? ""}`);
}
