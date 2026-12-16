// Places near a traced route, for QGIS (authoring time only; the page never reads this).
// Pure functions: scripts/nearby-places.mjs fetches the map data and writes the layer.
// Coordinates are [longitude, latitude]. Distances are in feet.
// Map data: (c) OpenStreetMap contributors, Open Database License. It is crowd-edited, so a place
// here is a lead to look at, never a fact the page states. Hours are only what a volunteer typed into the
// map (`opening_hours`, often missing or out of date); open or closed now is not in it. A link to Google Maps
// lets a person look a place up live.

// Each kind: its label, a color for maps, the group it belongs to, a test on a place's tags,
// and the map-service selectors that find it.
export const KINDS = {
  // Rare kinds are searched farther from a route (`feet`) than the common ones: there are few of them, and they are
  // often a block or two off the parade route. A place gets the first kind that fits, so the specific kinds come first.
  stripclub: { label: "Gentlemen's club", color: "#a61e4d", group: "Nightlife and food", feet: 1500, sel: ['["amenity"="stripclub"]', '["club"~"strip",i]', '["adult_entertainment"]', '["amenity"~"^(bar|pub|nightclub)$"]["name"~"gentlem[ae]n|strip ?club|cabaret|burlesque|hustler|go-?go",i]'], match: (t) => t.amenity === "stripclub" || /strip/i.test(t.club ?? "") || Boolean(t.adult_entertainment) || (["bar", "pub", "nightclub"].includes(t.amenity) && /gentlem[ae]n|strip ?club|cabaret|burlesque|hustler|go-?go/i.test(t.name ?? "")) },
  // Video poker: a casino or gaming tag, or a bar, restaurant or truck stop whose name says so. Many Louisiana bars and truck
  // stops have machines that the map does not record; a place with none tagged is not here.
  poker: { label: "Video poker or casino", color: "#862e9c", group: "Nightlife and food", feet: 1500, sel: ['["amenity"~"^(casino|gambling)$"]', '["leisure"="adult_gaming_centre"]', '["gambling"]', '["name"~"video poker|poker|casino|gaming",i]["amenity"~"^(bar|pub|restaurant|fuel|nightclub)$"]'], match: (t) => ["casino", "gambling"].includes(t.amenity) || t.leisure === "adult_gaming_centre" || Boolean(t.gambling) || (["bar", "pub", "restaurant", "fuel", "nightclub"].includes(t.amenity) && /video poker|poker|casino|gaming/i.test(t.name ?? "")) },
  // The specific nightlife kinds come first: a place gets the first kind that fits, so a bar tagged jazz is a jazz club.
  jazz: { label: "Jazz club", color: "#f08c00", group: "Nightlife and food", feet: 1500, sel: ['["music_genre"~"jazz",i]', '["amenity"~"^(music_venue|bar|pub|nightclub)$"]["name"~"jazz",i]'], match: (t) => /jazz/i.test(t.music_genre ?? "") || (["music_venue", "bar", "pub", "nightclub"].includes(t.amenity) && /jazz/i.test(t.name ?? "")) },
  comedy: { label: "Comedy club", color: "#099268", group: "Nightlife and food", feet: 1500, sel: ['["amenity"="comedy_club"]', '["theatre:genre"="comedy"]', '["amenity"~"^(theatre|nightclub|bar|arts_centre|music_venue)$"]["name"~"comedy",i]'], match: (t) => t.amenity === "comedy_club" || t["theatre:genre"] === "comedy" || (["theatre", "nightclub", "bar", "arts_centre", "music_venue"].includes(t.amenity) && /comedy/i.test(t.name ?? "")) },
  bar: { label: "Bar", color: "#c2255c", group: "Drinks", sel: ['["amenity"~"^(bar|pub|nightclub)$"]'], match: (t) => ["bar", "pub", "nightclub"].includes(t.amenity) },
  liquor: { label: "Liquor store", color: "#7048e8", group: "Drinks", sel: ['["shop"="alcohol"]'], match: (t) => t.shop === "alcohol" },
  fuel: { label: "Gas station", color: "#e8590c", group: "Drinks", sel: ['["amenity"="fuel"]'], match: (t) => t.amenity === "fuel" },
  restaurant: { label: "Restaurant", color: "#8d5524", group: "Nightlife and food", sel: ['["amenity"="restaurant"]'], match: (t) => t.amenity === "restaurant" },
  smoke: { label: "Smoke shop", color: "#845ef7", group: "Smoke and cannabis", feet: 1500, sel: ['["shop"~"^(tobacco|e-cigarette)$"]'], match: (t) => ["tobacco", "e-cigarette"].includes(t.shop) },
  dispensary: { label: "Dispensary", color: "#51cf66", group: "Smoke and cannabis", feet: 1500, sel: ['["shop"="cannabis"]'], match: (t) => t.shop === "cannabis" },
  toilets: { label: "Restroom", color: "#0b7285", group: "Services", sel: ['["amenity"="toilets"]'], match: (t) => t.amenity === "toilets" },
  parking: { label: "Parking", color: "#495057", group: "Parking", feet: 1000, sel: ['["amenity"="parking"]'], match: (t) => t.amenity === "parking" },
  pharmacy: { label: "Pharmacy", color: "#2b8a3e", group: "Services", sel: ['["amenity"="pharmacy"]'], match: (t) => t.amenity === "pharmacy" },
  medical: { label: "Hospital, clinic or first aid", color: "#e03131", group: "Services", sel: ['["amenity"~"^(hospital|clinic)$"]', '["emergency"="first_aid"]'], match: (t) => ["hospital", "clinic"].includes(t.amenity) || t.emergency === "first_aid" },
  transit: { label: "Streetcar or bus stop", color: "#1971c2", group: "Services", sel: ['["railway"="tram_stop"]', '["highway"="bus_stop"]'], match: (t) => t.railway === "tram_stop" || t.highway === "bus_stop" },
};

const FEET_PER_METER = 3.280839895;
const EARTH_M = 6371008.8;

// The Overpass query for the given kinds inside a [south, west, north, east] box.
export function overpassQuery(bbox, kinds = Object.keys(KINDS)) {
  const [s, w, n, e] = bbox.map((x) => x.toFixed(6));
  const parts = kinds.flatMap((k) => KINDS[k].sel.flatMap((f) => ["node", "way"].map((t) => `${t}${f}(${s},${w},${n},${e});`)));
  return `[out:json][timeout:90];(${parts.join("")});out center tags;`;
}

// A flat-earth projection to meters around a latitude: fine over a few miles.
const project = (lat0) => {
  const k = Math.cos((lat0 * Math.PI) / 180);
  return ([lon, lat]) => [((lon * Math.PI) / 180) * EARTH_M * k, ((lat * Math.PI) / 180) * EARTH_M];
};

// Shortest distance, in feet, from a point to a line (an array of [lon, lat]).
export function feetToLine(point, line) {
  const p = project(point[1]);
  const a = p(point);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = p(line[i - 1]);
    const [x2, y2] = p(line[i]);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((a[0] - x1) * dx + (a[1] - y1) * dy) / len2));
    best = Math.min(best, Math.hypot(a[0] - (x1 + t * dx), a[1] - (y1 + t * dy)));
  }
  return best * FEET_PER_METER;
}

// The box around a line, widened by `feet` on every side: [south, west, north, east].
export function boxAround(line, feet) {
  const lats = line.map((c) => c[1]);
  const lons = line.map((c) => c[0]);
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
  const dLat = ((feet / FEET_PER_METER) / EARTH_M) * (180 / Math.PI);
  const dLon = dLat / Math.cos((lat0 * Math.PI) / 180);
  return [Math.min(...lats) - dLat, Math.min(...lons) - dLon, Math.max(...lats) + dLat, Math.max(...lons) + dLon];
}

// Which kind a map element is, or null when it is none of ours.
export const kindOf = (tags = {}) => Object.keys(KINDS).find((k) => KINDS[k].match(tags)) ?? null;

// A short street address from the map's address tags, or null.
export function addressOf(t = {}) {
  const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
  const out = [street, t["addr:city"]].filter(Boolean).join(", ");
  return out || null;
}

// A link that opens Google Maps on this place, so a person sees live hours and open or closed from Google
// itself. It is a plain link a person taps; nothing is fetched from Google here. Null for a place with no name.
export function lookupUrl(name, address, [lon, lat]) {
  if (!name) return null;
  const q = [name, address ?? `${lat.toFixed(5)},${lon.toFixed(5)}`].join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

// What the map says about a parking place: its kind, fee, who may park, how many spaces and how long. Each is null
// when the map is silent, and silence is never read as "free" or "public".
const PARKING_TYPES = { surface: "Surface lot", "multi-storey": "Garage", underground: "Underground garage", street_side: "Street side", lane: "Street lane", on_kerb: "On the curb", carports: "Carports", garage_boxes: "Garage boxes", rooftop: "Rooftop" };
export function parkingFacts(t = {}) {
  const cap = Number(t.capacity);
  return {
    parkingType: PARKING_TYPES[t.parking] ?? null,
    fee: t.fee === "yes" ? "Fee" : t.fee === "no" ? "No fee" : null,
    access: t.access ?? null,
    capacity: Number.isInteger(cap) && cap > 0 ? cap : null,
    maxstay: t.maxstay ?? null,
  };
}

// One point per place within `feet` of the line, nearest first. `elements` is Overpass's `elements`.
export function nearbyLayer(elements, line, feet, group) {
  const features = [];
  const seen = new Set();
  for (const el of elements) {
    const kind = kindOf(el.tags);
    const lon = el.lon ?? el.center?.lon;
    const lat = el.lat ?? el.center?.lat;
    const key = `${el.type}/${el.id}`;
    if (!kind || lon == null || lat == null || seen.has(key)) continue;
    seen.add(key);
    const away = feetToLine([lon, lat], line);
    if (away > Math.max(feet, KINDS[kind].feet ?? 0)) continue;
    features.push({
      type: "Feature",
      properties: {
        kind,
        kindLabel: KINDS[kind].label,
        group: KINDS[kind].group,
        name: el.tags.name ?? null,
        hours: el.tags.opening_hours ?? null,
        address: addressOf(el.tags),
        cuisine: kind === "restaurant" ? (el.tags.cuisine ?? null) : null,
        ...(kind === "parking" ? parkingFacts(el.tags) : {}),
        lookup: lookupUrl(el.tags.name, addressOf(el.tags), [lon, lat]),
        feetFromRoute: Math.round(away),
        route: group,
        osm: key,
      },
      geometry: { type: "Point", coordinates: [lon, lat] },
    });
  }
  features.sort((a, b) => a.properties.feetFromRoute - b.properties.feetFromRoute);
  return { type: "FeatureCollection", features };
}

// A count per kind, for the line the script prints.
export const countByKind = (layer) =>
  Object.fromEntries(Object.keys(KINDS).map((k) => [k, layer.features.filter((f) => f.properties.kind === k).length]));

// One layer from several: a place near two routes appears once, with every route it is near and
// its shortest distance, nearest first.
export function mergeNearby(layers) {
  const byPlace = new Map();
  for (const layer of layers) {
    for (const f of layer.features) {
      const key = f.properties.osm;
      const have = byPlace.get(key);
      if (!have) {
        const { route, ...rest } = f.properties;
        byPlace.set(key, { ...f, properties: { ...rest, routes: [route] } });
      } else {
        have.properties.routes.push(f.properties.route);
        have.properties.feetFromRoute = Math.min(have.properties.feetFromRoute, f.properties.feetFromRoute);
      }
    }
  }
  const features = [...byPlace.values()].sort((a, b) => a.properties.feetFromRoute - b.properties.feetFromRoute);
  for (const f of features) f.properties.routes = [...new Set(f.properties.routes)].sort().join(", ");
  return { type: "FeatureCollection", features };
}

// Groups lines whose boxes are close, so one map-service question can cover several routes.
// `items` are { id, line }. Two lines share a group when the group's box, widened by the other, stays
// within `maxDegrees` on each side (0.12 degrees is about eight miles). Returns [{ ids, bbox }].
export function clusterLines(items, maxDegrees = 0.12) {
  const boxOf = (line) => [Math.min(...line.map((c) => c[1])), Math.min(...line.map((c) => c[0])), Math.max(...line.map((c) => c[1])), Math.max(...line.map((c) => c[0]))];
  const groups = [];
  for (const it of items) {
    const b = boxOf(it.line);
    const hit = groups.find((g) => Math.max(g.bbox[2], b[2]) - Math.min(g.bbox[0], b[0]) <= maxDegrees && Math.max(g.bbox[3], b[3]) - Math.min(g.bbox[1], b[1]) <= maxDegrees);
    if (hit) {
      hit.ids.push(it.id);
      hit.bbox = [Math.min(hit.bbox[0], b[0]), Math.min(hit.bbox[1], b[1]), Math.max(hit.bbox[2], b[2]), Math.max(hit.bbox[3], b[3])];
    } else groups.push({ ids: [it.id], bbox: b });
  }
  return groups;
}

// A box [south, west, north, east] widened by `feet` on every side.
export function widen(bbox, feet) {
  return boxAround([[bbox[1], bbox[0]], [bbox[3], bbox[2]]], feet);
}

// Distance in feet between two [lon, lat] points (flat projection, fine over a few miles).
export function feetBetween(a, b) {
  const p = project(a[1]);
  const [x1, y1] = p(a);
  const [x2, y2] = p(b);
  return Math.hypot(x2 - x1, y2 - y1) * FEET_PER_METER;
}
