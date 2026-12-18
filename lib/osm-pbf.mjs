// A small reader for OpenStreetMap .osm.pbf files: just enough to pull named streets and the
// positions of their nodes. No dependencies. The format is a sequence of length-prefixed blobs,
// each a zlib-compressed protocol-buffer "PrimitiveBlock".
// Reference: https://wiki.openstreetmap.org/wiki/PBF_Format
import { inflateSync } from "node:zlib";

// ---- protocol-buffer primitives -------------------------------------------------------------

// Reads a varint as a Number. Ids exceed 32 bits, so this multiplies instead of shifting;
// values stay exact up to 2^53, far above any OpenStreetMap id.
function varint(buf, pos) {
  let result = 0;
  let scale = 1;
  for (;;) {
    if (pos >= buf.length) throw new Error("pbf: truncated varint");
    const byte = buf[pos++];
    result += (byte & 0x7f) * scale;
    if (byte < 0x80) return [result, pos];
    scale *= 128;
    if (scale > 2 ** 70) throw new Error("pbf: varint too long"); // more than ten bytes
  }
}

const unzig = (n) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);

// Yields [fieldNumber, wireType, value] where value is a Number (varint) or a Buffer view.
function* fields(buf) {
  let pos = 0;
  while (pos < buf.length) {
    let key;
    [key, pos] = varint(buf, pos);
    const field = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === 0) {
      let v;
      [v, pos] = varint(buf, pos);
      yield [field, wire, v];
    } else if (wire === 2) {
      let len;
      [len, pos] = varint(buf, pos);
      if (pos + len > buf.length) throw new Error("pbf: truncated field");
      yield [field, wire, buf.subarray(pos, pos + len)];
      pos += len;
    } else if (wire === 5) {
      pos += 4;
    } else if (wire === 1) {
      pos += 8;
    } else {
      throw new Error(`pbf: unsupported wire type ${wire}`);
    }
  }
}

function packed(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    let v;
    [v, pos] = varint(buf, pos);
    out.push(v);
  }
  return out;
}

// ---- file structure -------------------------------------------------------------------------

// Yields { type, data } for each blob in the file; data is the uncompressed block.
export function* blobs(file) {
  let pos = 0;
  while (pos < file.length) {
    if (pos + 4 > file.length) throw new Error("pbf: truncated blob header length");
    const headerLen = file.readUInt32BE(pos);
    pos += 4;
    const header = file.subarray(pos, pos + headerLen);
    pos += headerLen;
    let type = "";
    let dataSize = 0;
    for (const [f, , v] of fields(header)) {
      if (f === 1) type = v.toString("utf8");
      else if (f === 3) dataSize = v;
    }
    const blob = file.subarray(pos, pos + dataSize);
    pos += dataSize;
    let data = null;
    for (const [f, , v] of fields(blob)) {
      if (f === 1) data = v; // raw
      else if (f === 3) data = inflateSync(v); // zlib
    }
    if (data === null) throw new Error("pbf: blob uses a compression this reader does not support");
    yield { type, data };
  }
}

function parseBlock(data) {
  const block = { strings: [], groups: [], granularity: 100, latOffset: 0, lonOffset: 0 };
  for (const [f, , v] of fields(data)) {
    if (f === 1) {
      for (const [sf, , sv] of fields(v)) if (sf === 1) block.strings.push(sv.toString("utf8"));
    } else if (f === 2) block.groups.push(v);
    else if (f === 17) block.granularity = v;
    else if (f === 19) block.latOffset = v;
    else if (f === 20) block.lonOffset = v;
  }
  return block;
}

// Calls onWay({ id, tags, refs }) for every way in the file.
export function readWays(file, onWay) {
  for (const { type, data } of blobs(file)) {
    if (type !== "OSMData") continue;
    const block = parseBlock(data);
    for (const group of block.groups) {
      for (const [f, , way] of fields(group)) {
        if (f !== 3) continue;
        let id = 0;
        let keys = [];
        let vals = [];
        let refs = [];
        for (const [wf, , wv] of fields(way)) {
          if (wf === 1) id = wv;
          else if (wf === 2) keys = packed(wv);
          else if (wf === 3) vals = packed(wv);
          else if (wf === 8) refs = packed(wv);
        }
        const tags = {};
        for (let i = 0; i < keys.length; i++) tags[block.strings[keys[i]]] = block.strings[vals[i]];
        let ref = 0;
        const nodeIds = refs.map((d) => (ref += unzig(d)));
        onWay({ id, tags, refs: nodeIds });
      }
    }
  }
}

// Walks every node in the file (dense and plain), calling onNode(id, lon, lat, tags). Tags are
// decoded only when asked for (tags: true); otherwise tags is an empty object. Dense nodes carry
// tags in keys_vals (field 10): key and value string indexes, with a 0 ending each node's run.
// Plain nodes carry them in fields 2 and 3.
function eachNode(file, onNode, { tags: wantTags = false } = {}) {
  for (const { type, data } of blobs(file)) {
    if (type !== "OSMData") continue;
    const block = parseBlock(data);
    const toDeg = (offset, v) => (offset + block.granularity * v) / 1e9;
    for (const group of block.groups) {
      for (const [f, , v] of fields(group)) {
        if (f === 2) {
          let ids = [];
          let lats = [];
          let lons = [];
          let kv = [];
          for (const [df, , dv] of fields(v)) {
            if (df === 1) ids = packed(dv);
            else if (df === 8) lats = packed(dv);
            else if (df === 9) lons = packed(dv);
            else if (df === 10 && wantTags) kv = packed(dv);
          }
          let id = 0;
          let lat = 0;
          let lon = 0;
          let at = 0;
          for (let i = 0; i < ids.length; i++) {
            id += unzig(ids[i]);
            lat += unzig(lats[i]);
            lon += unzig(lons[i]);
            const tags = {};
            if (wantTags) {
              while (at < kv.length && kv[at] !== 0) {
                tags[block.strings[kv[at]]] = block.strings[kv[at + 1]];
                at += 2;
              }
              at++; // the 0 that ends this node's tags
            }
            onNode(id, toDeg(block.lonOffset, lon), toDeg(block.latOffset, lat), tags);
          }
        } else if (f === 1) {
          let id = 0;
          let lat = 0;
          let lon = 0;
          let keys = [];
          let vals = [];
          for (const [nf, , nv] of fields(v)) {
            if (nf === 1) id = unzig(nv);
            else if (nf === 2 && wantTags) keys = packed(nv);
            else if (nf === 3 && wantTags) vals = packed(nv);
            else if (nf === 8) lat = unzig(nv);
            else if (nf === 9) lon = unzig(nv);
          }
          const tags = {};
          for (let i = 0; i < keys.length; i++) tags[block.strings[keys[i]]] = block.strings[vals[i]];
          onNode(id, toDeg(block.lonOffset, lon), toDeg(block.latOffset, lat), tags);
        }
      }
    }
  }
}

// Calls onNode(id, lon, lat) for every node in the file (dense and plain).
export function readNodes(file, onNode) {
  eachNode(file, (id, lon, lat) => onNode(id, lon, lat));
}

// Like readNodes, with each node's tags as the fourth argument (research scripts; slower).
export function readTaggedNodes(file, onNode) {
  eachNode(file, onNode, { tags: true });
}

// Calls onPlace({ id, name, place, lon, lat }) for every node that has both a place tag and a
// name tag.
export function readPlaces(file, onPlace) {
  eachNode(
    file,
    (id, lon, lat, tags) => {
      if (tags.place && tags.name) onPlace({ id, name: tags.name, place: tags.place, lon, lat });
    },
    { tags: true },
  );
}

// ---- roads ----------------------------------------------------------------------------------

const DRIVABLE = new Set([
  "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary",
  "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "living_street",
]);

// A roundabout is one-way in OpenStreetMap unless tagged otherwise.
export function onewayOf(tags) {
  const value = tags.oneway;
  if (value === "yes" || value === "true" || value === "1") return "yes";
  if (value === "-1" || value === "reverse") return "-1";
  if (value === "no" || value === "false" || value === "0") return "";
  if (tags.junction === "roundabout" || tags.junction === "circular") return "yes";
  return "";
}

// Drivable ways with any node inside the box (bbox is [south, west, north, east]), for working out
// drive times: [{ id, highway, maxspeed, oneway, nodes, geometry }]. oneway is "yes", "-1" or "".
export function extractRoads(file, bbox) {
  const [south, west, north, east] = bbox;
  const candidates = [];
  const wanted = new Set();
  readWays(file, ({ id, tags, refs }) => {
    if (!DRIVABLE.has(tags.highway) || refs.length < 2) return;
    candidates.push({ id, highway: tags.highway, maxspeed: tags.maxspeed ?? "", oneway: onewayOf(tags), nodes: refs });
    for (const r of refs) wanted.add(r);
  });
  const coords = new Map();
  readNodes(file, (id, lon, lat) => {
    if (wanted.has(id)) coords.set(id, [lon, lat]);
  });
  const round = (x) => Math.round(x * 1e7) / 1e7;
  const roads = [];
  for (const way of candidates) {
    const geometry = way.nodes.map((n) => coords.get(n));
    if (geometry.some((c) => c === undefined)) continue; // way leaves the extract
    const inside = geometry.some(([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east);
    if (!inside) continue;
    roads.push({ ...way, geometry: geometry.map(([lon, lat]) => [round(lon), round(lat)]) });
  }
  return roads;
}

// ---- streets --------------------------------------------------------------------------------

// Named streets inside a box, in the shape lib/route-line.mjs takes:
// [{ id, name, ref, nodes: [id...], geometry: [[lon, lat]...] }].
// bbox is [south, west, north, east]. A way is kept when any of its nodes is inside the box.
export function extractStreets(file, bbox) {
  const [south, west, north, east] = bbox;
  const candidates = [];
  const wanted = new Set();
  readWays(file, ({ id, tags, refs }) => {
    if (!tags.highway || (!tags.name && !tags.ref) || refs.length < 2) return;
    candidates.push({ id, name: tags.name ?? "", ref: tags.ref ?? "", nodes: refs });
    for (const r of refs) wanted.add(r);
  });
  const coords = new Map();
  readNodes(file, (id, lon, lat) => {
    if (wanted.has(id)) coords.set(id, [lon, lat]);
  });
  const round = (x) => Math.round(x * 1e7) / 1e7;
  const streets = [];
  for (const way of candidates) {
    const geometry = way.nodes.map((n) => coords.get(n));
    if (geometry.some((c) => c === undefined)) continue; // way leaves the extract
    const inside = geometry.some(([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east);
    if (!inside) continue;
    streets.push({ ...way, geometry: geometry.map(([lon, lat]) => [round(lon), round(lat)]) });
  }
  return streets;
}

// A street often changes its name part way (Howard Avenue becomes West Howard Avenue). A route
// may list such names as aliases of the one it uses: { "Howard Avenue": ["West Howard Avenue"] }.
// This returns the ways with every alias renamed to the name the route uses.
export function applyAliases(ways, aliases = {}) {
  const norm = (s) => s.trim().toLowerCase();
  const canonical = new Map();
  for (const [name, others] of Object.entries(aliases)) {
    for (const other of others) canonical.set(norm(other), name);
  }
  return ways.map((w) => (canonical.has(norm(w.name)) ? { ...w, name: canonical.get(norm(w.name)) } : w));
}

function metres([lon1, lat1], [lon2, lat2]) {
  const k = Math.PI / 180;
  const x = (lon2 - lon1) * k * Math.cos(((lat1 + lat2) / 2) * k);
  const y = (lat2 - lat1) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
}

// A named street sometimes has a short break in the data (a rail crossing mapped under another
// name, say). Where two pieces of the same street end within `maxMetres` of each other and
// share no node, this adds a straight connecting piece so the street can be walked through.
// Only used when a route asks for it, and the route's note should say so.
export function bridgeGaps(ways, maxMetres) {
  if (!maxMetres) return ways;
  const norm = (s) => s.trim().toLowerCase();
  const byName = new Map();
  for (const w of ways) {
    const list = byName.get(norm(w.name)) ?? [];
    list.push(w);
    byName.set(norm(w.name), list);
  }
  const extra = [];
  for (const list of byName.values()) {
    const ends = list.flatMap((w) => [
      { way: w, node: w.nodes[0], at: w.geometry[0] },
      { way: w, node: w.nodes.at(-1), at: w.geometry.at(-1) },
    ]);
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        const a = ends[i];
        const b = ends[j];
        if (a.way === b.way || a.node === b.node) continue;
        if (a.way.nodes.includes(b.node) || b.way.nodes.includes(a.node)) continue;
        if (metres(a.at, b.at) > maxMetres) continue;
        extra.push({ id: `bridge:${a.node}:${b.node}`, name: a.way.name, nodes: [a.node, b.node], geometry: [a.at, b.at] });
      }
    }
  }
  return [...ways, ...extra];
}

// Two streets sometimes meet through a piece the data leaves unnamed (a roundabout), so they share
// no node. Where a piece of one street ends within `maxMetres` of a node of another and the two
// streets share no node anywhere, this adds a straight piece of the first street to that node, so
// the route can turn there. Only used when a route asks for it, and the route's note should say so.
export function joinCorners(ways, maxMetres) {
  if (!maxMetres) return ways;
  const norm = (s) => s.trim().toLowerCase();
  const byName = new Map();
  for (const w of ways) {
    const k = norm(w.name);
    if (!byName.has(k)) byName.set(k, { ways: [], nodes: new Map() });
    byName.get(k).ways.push(w);
    w.nodes.forEach((id, i) => byName.get(k).nodes.set(id, w.geometry[i]));
  }
  const extra = [];
  const names = [...byName.keys()];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const [a, b] = [byName.get(names[i]), byName.get(names[j])];
      if ([...a.nodes.keys()].some((id) => b.nodes.has(id))) continue;
      // The closest end of either street to a node of the other.
      let best = null;
      for (const [from, to] of [[a, b], [b, a]]) {
        for (const w of from.ways) {
          for (const end of [0, w.nodes.length - 1]) {
            for (const [id, at] of to.nodes) {
              const d = metres(w.geometry[end], at);
              if (d <= maxMetres && (!best || d < best.d)) best = { d, w, end, id, at };
            }
          }
        }
      }
      if (best) extra.push({ id: `join:${best.w.nodes[best.end]}:${best.id}`, name: best.w.name, nodes: [best.w.nodes[best.end], best.id], geometry: [best.w.geometry[best.end], best.at] });
    }
  }
  return [...ways, ...extra];
}

// Every street name a route needs looked up, aliases included.
export function namesWithAliases(names, aliases = {}) {
  return [...new Set([...names, ...Object.values(aliases).flat()])];
}

// The ways a route needs from an extract: those in the box whose name matches one of `names`
// (ignoring case and surrounding spaces). A highway number such as "US 90" matches a way's
// ref, and the way is returned under that name so the route can say "along US 90".
export function streetsNamed(streets, names, bbox) {
  const [south, west, north, east] = bbox;
  const norm = (s) => s.trim().toLowerCase();
  const want = new Map(names.map((n) => [norm(n), n]));
  const out = [];
  for (const way of streets) {
    const inside = way.geometry.some(([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east);
    if (!inside) continue;
    const labels = new Set();
    if (want.has(norm(way.name))) labels.add(want.get(norm(way.name)));
    for (const r of way.ref.split(";")) if (want.has(norm(r))) labels.add(want.get(norm(r)));
    for (const name of labels) out.push({ id: way.id, name, nodes: way.nodes, geometry: way.geometry });
  }
  return out;
}

// ---- places to sit --------------------------------------------------------------------------

// What open map data calls a park, a square or a plaza, from a way's tags; null for anything else.
export function sitPlaceKind(tags) {
  if (tags.leisure === "park") return "park";
  if (tags.place === "square") return "square";
  if (tags.highway === "pedestrian" && tags.area === "yes") return "plaza";
  return null;
}

// A bench mapped as its own point, or a point (a bus stop, say) tagged as having one.
export const isBench = (tags) => tags.amenity === "bench" || tags.bench === "yes";

// Places to sit inside a box (bbox is [south, west, north, east]): benches as points, and parks,
// squares and plazas as their outlines. A park drawn as several pieces (a relation) is not read.
// { benches: [{ id, at: [lon, lat] }], places: [{ id, kind, name, outline: [[lon, lat]...] }] }
export function extractSeats(file, bbox) {
  const [south, west, north, east] = bbox;
  const inBox = ([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east;
  const round = (x) => Math.round(x * 1e7) / 1e7;
  const candidates = [];
  const wanted = new Set();
  readWays(file, ({ id, tags, refs }) => {
    const kind = sitPlaceKind(tags);
    if (kind === null || refs.length < 3) return;
    candidates.push({ id, kind, name: tags.name ?? "", nodes: refs });
    for (const r of refs) wanted.add(r);
  });
  const coords = new Map();
  const benches = [];
  eachNode(file, (id, lon, lat, tags) => {
    if (wanted.has(id)) coords.set(id, [lon, lat]);
    if (isBench(tags) && inBox([lon, lat])) benches.push({ id, at: [round(lon), round(lat)] });
  }, { tags: true });
  const places = [];
  for (const way of candidates) {
    const outline = way.nodes.map((n) => coords.get(n));
    if (outline.some((c) => c === undefined) || !outline.some(inBox)) continue;
    places.push({ id: way.id, kind: way.kind, name: way.name, outline: outline.map(([lon, lat]) => [round(lon), round(lat)]) });
  }
  return { benches, places };
}

// ---- addresses ------------------------------------------------------------------------------

// Address points inside a box (bbox is [south, west, north, east]): nodes, and the centre of
// building outlines, tagged addr:housenumber and addr:street. A route source that writes "the 900
// block through the 1500 block of Napoleon Avenue" is placed with these.
// [{ street, number, at: [lon, lat] }], number the leading whole number of the house number.
export function extractAddresses(file, bbox) {
  const [south, west, north, east] = bbox;
  const inBox = ([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east;
  const round = (x) => Math.round(x * 1e6) / 1e6;
  const numberOf = (tags) => {
    const m = /^\s*(\d+)/.exec(tags["addr:housenumber"] ?? "");
    return m && tags["addr:street"] ? Number(m[1]) : null;
  };
  const candidates = [];
  const needed = new Set();
  readWays(file, ({ tags, refs }) => {
    const number = numberOf(tags);
    if (number === null || refs.length < 3) return;
    candidates.push({ street: tags["addr:street"], number, nodes: refs });
    for (const r of refs) needed.add(r);
  });
  const coords = new Map();
  const out = [];
  eachNode(file, (id, lon, lat, tags) => {
    if (needed.has(id)) coords.set(id, [lon, lat]);
    const number = numberOf(tags);
    if (number !== null && inBox([lon, lat])) out.push({ street: tags["addr:street"], number, at: [round(lon), round(lat)] });
  }, { tags: true });
  for (const c of candidates) {
    const pts = c.nodes.map((n) => coords.get(n)).filter(Boolean);
    if (!pts.length) continue;
    const at = [round(pts.reduce((s, p) => s + p[0], 0) / pts.length), round(pts.reduce((s, p) => s + p[1], 0) / pts.length)];
    if (inBox(at)) out.push({ street: c.street, number: c.number, at });
  }
  return out;
}

// ---- parking lots ---------------------------------------------------------------------------

const CLOSED_LOT_ACCESS = new Set(["private", "customers", "no", "permit", "delivery"]);

// Open parking lots inside a box (bbox is [south, west, north, east]): ways with an outline of at
// least three nodes and nodes, tagged amenity=parking. Private, customer-only, permit, delivery and
// underground lots are left out. A way's position is the centre of its outline nodes.
// [{ id, at: [lon, lat], name, fee: "yes" | "no" | "", capacity: number | null, access }]
// A closed outline's area in square metres, flat-earth (fine at lot size).
export function ringArea(ring) {
  if (ring.length < 3) return 0;
  const lat0 = ring.reduce((s, c) => s + c[1], 0) / ring.length;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    twice += (x1 * kx) * (y2 * ky) - (x2 * kx) * (y1 * ky);
  }
  return Math.round(Math.abs(twice) / 2);
}

export function extractLots(file, bbox) {
  const [south, west, north, east] = bbox;
  const inBox = ([lon, lat]) => lat >= south && lat <= north && lon >= west && lon <= east;
  const round = (x) => Math.round(x * 1e7) / 1e7;
  const wanted = (tags) => tags.amenity === "parking" && !CLOSED_LOT_ACCESS.has(tags.access) && tags.parking !== "underground";
  const lotOf = (id, tags, at, area = 0) => {
    const n = Number.parseInt(tags.capacity ?? "", 10);
    return {
      id,
      at,
      area,
      name: tags.name ?? "",
      fee: tags.fee === "yes" || tags.fee === "no" ? tags.fee : "",
      capacity: Number.isFinite(n) && n > 0 ? n : null,
      access: tags.access ?? "",
    };
  };
  const candidates = [];
  const needed = new Set();
  readWays(file, ({ id, tags, refs }) => {
    if (!wanted(tags) || refs.length < 3) return;
    candidates.push({ id, tags, nodes: refs });
    for (const r of refs) needed.add(r);
  });
  const coords = new Map();
  const lots = [];
  eachNode(file, (id, lon, lat, tags) => {
    if (needed.has(id)) coords.set(id, [lon, lat]);
    if (wanted(tags) && inBox([lon, lat])) lots.push(lotOf(id, tags, [round(lon), round(lat)]));
  }, { tags: true });
  for (const way of candidates) {
    const outline = way.nodes.map((n) => coords.get(n));
    if (outline.some((c) => c === undefined)) continue;
    const ring = way.nodes[0] === way.nodes.at(-1) ? outline.slice(0, -1) : outline;
    const at = [round(ring.reduce((s, c) => s + c[0], 0) / ring.length), round(ring.reduce((s, c) => s + c[1], 0) / ring.length)];
    if (inBox(at)) lots.push(lotOf(way.id, way.tags, at, ringArea(ring)));
  }
  return lots;
}
