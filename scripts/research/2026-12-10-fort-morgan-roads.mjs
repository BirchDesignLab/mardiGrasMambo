// One-off, 12-10-26: why drive times find no road between Fort Morgan and the other Baldwin
// towns. Prints Fort Morgan's place node, the road node it snaps to, and what that node joins.
// Run: node scripts/research/2026-12-10-fort-morgan-roads.mjs
import { readFileSync } from "node:fs";
import { readPlaces, extractRoads } from "../../lib/osm-pbf.mjs";
import { buildGraph, nearestNode, mainComponent, shortest } from "../../lib/drive-graph.mjs";

const region = JSON.parse(readFileSync(new URL("../../data/parades.json", import.meta.url), "utf8")).regions["al-mobile"];
const file = readFileSync(new URL(`../../.cache/osm/${region.osm}`, import.meta.url));
const places = [];
readPlaces(file, (p) => { if (/fort morgan|gulf shores/i.test(p.name)) places.push(p); });
console.log(places.map((p) => `${p.name} ${p.place} ${p.lon},${p.lat}`).join("\n"));
const roads = extractRoads(file, region.bbox);
const g = buildGraph(roads);
const main = mainComponent(g);
console.log(`nodes ${g.coords.size}, main piece ${main.size}`);
const fm = places.find((p) => /^fort morgan$/i.test(p.name));
const gs = places.find((p) => /^gulf shores$/i.test(p.name) && p.place === "city") ?? places.find((p) => /^gulf shores$/i.test(p.name));
const a = nearestNode(g, [fm.lon, fm.lat], main);
const b = nearestNode(g, [gs.lon, gs.lat], main);
console.log("fort morgan snaps to", a, g.coords.get(a), "edges out", g.adj.get(a));
console.log("there", shortest(g, b, a), "back", shortest(g, a, b));
const road = roads.filter((r) => r.nodes.includes(a));
console.log(road.map((r) => `${r.id} ${r.highway} oneway=${r.oneway}`));
