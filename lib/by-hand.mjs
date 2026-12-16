// Places added by hand: what the map lacks, from a person's local knowledge (authoring time only).
// Pure functions: scripts/places-by-hand.mjs reads places/by-hand.json, finds each position and writes the layer.
// A place is only ever put where a real address or a pin puts it. An entry with neither is refused, never placed in a town
// by guess. Each one is labeled "added by hand", never "OpenStreetMap", and is a lead like every place here.
import { KINDS, lookupUrl } from "./nearby-places.mjs";

const LOUISIANA = { south: 28.8, north: 33.1, west: -94.1, east: -88.7 };

// The problems in a list of entries, as sentences. Each entry: { name, kinds: [kind...], where, address?, lat?, lon?, note?, added }.
export function entryProblems(entries) {
  const out = [];
  entries.forEach((e, i) => {
    const at = `entry ${i + 1}${e.name ? ` (${e.name})` : ""}`;
    if (!e.name) out.push(`${at}: no name`);
    if (!Array.isArray(e.kinds) || !e.kinds.length) out.push(`${at}: no kinds`);
    for (const k of e.kinds ?? []) if (!KINDS[k]) out.push(`${at}: unknown kind ${k}`);
    if (!e.where) out.push(`${at}: no parish or town in "where"`);
    const pinned = Number.isFinite(e.lat) && Number.isFinite(e.lon);
    if (!pinned && !e.address) out.push(`${at}: needs an address or a pin (lat and lon): it is not placed by guess`);
    if (pinned && (e.lat < LOUISIANA.south || e.lat > LOUISIANA.north || e.lon < LOUISIANA.west || e.lon > LOUISIANA.east)) out.push(`${at}: the pin is outside Louisiana`);
  });
  return out;
}

// The query sent to a public address search for an entry: its address and where it is, nothing else. When the exact number has no
// match, `positionAddress` (the nearest number on the same road that does) is searched instead and the entry's note says so.
export const geocodeQuery = (e) => {
  const a = e.positionAddress ?? e.address;
  return /louisiana|, la\b/i.test(a) ? a : `${a}, ${e.where}, Louisiana`;
};

// One point per kind per entry (a bar that also has video poker is two points on one spot, so either layer can show it).
// `positions` maps an entry's name to [lon, lat] for entries found by address.
export function byHandLayer(entries, positions = {}) {
  const features = [];
  entries.forEach((e, i) => {
    const pos = Number.isFinite(e.lat) && Number.isFinite(e.lon) ? [e.lon, e.lat] : positions[e.name];
    if (!pos) return;
    for (const kind of e.kinds) {
      features.push({
        type: "Feature",
        properties: {
          kind, kindLabel: KINDS[kind].label, group: KINDS[kind].group, name: e.name, hours: null, address: e.address ?? null,
          lookup: lookupUrl(e.name, e.address ?? null, pos), osm: `by-hand/${i + 1}`, source: "hand",
          note: e.note ?? "Added by hand from local knowledge, not checked on a page.",
        },
        geometry: { type: "Point", coordinates: [Math.round(pos[0] * 1e6) / 1e6, Math.round(pos[1] * 1e6) / 1e6] },
      });
    }
  });
  return { type: "FeatureCollection", features };
}
