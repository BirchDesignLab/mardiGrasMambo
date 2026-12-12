// The developer's route preview page. An authoring aid, not a public page:
// Leaflet and the street tiles load from the network, the route data is inlined.

import { FEET_PER_METRE } from "./distance-words.mjs";

const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

// JSON for a script tag: "<" is escaped so no data can close the tag.
const inlineJson = (v) => JSON.stringify(v).replaceAll("<", "\\u003c").replaceAll(String.fromCharCode(0x2028), "\\u2028").replaceAll(String.fromCharCode(0x2029), "\\u2029");

function routeItem(route, parades, i) {
  const p = route.properties ?? {};
  const used = parades.filter((x) => x?.route?.group === p.group).map((x) => x.name ?? x.id);
  const legs = Array.isArray(p.legs) ? p.legs : [];
  const direction = p.directionKnown === false
    ? '<p class="warn">Direction not known: the source shows a loop but not which way round it runs.</p>'
    : "";
  const streetCount = Array.isArray(p.boxedIn?.streets) ? p.boxedIn.streets.length : 0;
  const boxed = p.boxedIn && typeof p.boxedIn === "object"
    ? `<p class="parades">Boxed in: ${streetCount} ${streetCount === 1 ? "street" : "streets"}, ${esc(p.boxedIn.review)}</p>`
    : "";
  const lotCount = Array.isArray(p.lots?.list) ? p.lots.list.length : 0;
  const lots = p.lots && typeof p.lots === "object" ? `<p class="parades">Lots: ${lotCount}, ${esc(p.lots.review)}</p>` : "";
  return `<li class="route" data-i="${i}" tabindex="0">
  <h2>${esc(p.group)}</h2>
  <p>${esc(p.town)}, ${esc(p.year)}, ${esc(p.lengthMiles)} miles, <span class="review">${esc(p.review)}</span></p>
  <p class="parades">Parades: ${used.length ? esc(used.join(", ")) : "none"}</p>
  ${boxed}
  ${lots}
  <div class="detail">
    ${direction}
    <ol>${legs.map((l) => `<li>Along ${esc(l.along)} to ${esc(l.to)} (${esc(l.lengthMiles)} miles)</li>`).join("")}</ol>
  </div>
</li>`;
}

export function previewHtml({ routes, parades }) {
  const list = Array.isArray(routes) ? routes : [];
  const ps = Array.isArray(parades) ? parades : [];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Route preview</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<style>
  :root { color-scheme: light; }
  body { margin: 0; display: flex; height: 100vh; font: 14px system-ui, sans-serif; color: #111; background: #fff; }
  #side { width: 340px; overflow-y: auto; padding: 8px 12px; box-sizing: border-box; }
  #map { flex: 1; }
  ul { list-style: none; margin: 0; padding: 0; }
  .route { border-bottom: 1px solid #ccc; padding: 6px 4px; cursor: pointer; }
  .route.active { background: #eef4ff; }
  .route h2 { font-size: 15px; margin: 0; }
  .route p { margin: 2px 0; }
  .detail { display: none; }
  .route.active .detail { display: block; }
  .warn { color: #a40; font-weight: bold; }
  .parades { color: #444; }
  @media (max-width: 700px) { body { flex-direction: column; } #side { width: auto; height: 40vh; } }
</style>
</head>
<body>
<div id="side">
  <h1>Route preview</h1>
  <p>For the developer only. Click a route to zoom to it. Green dot is the start, red dot the end.</p>
  <ul>
${list.map((r, i) => routeItem(r, ps, i)).join("\n")}
  </ul>
  <p>Map data: &copy; OpenStreetMap contributors.</p>
</div>
<div id="map"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<script>
const routes = ${inlineJson(list)};
const map = L.map("map").setView([30.4, -88.8], 10);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; <a href=\\"https://www.openstreetmap.org/copyright\\">OpenStreetMap</a> contributors",
}).addTo(map);
const lines = routes.map((r) => {
  const ll = r.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
  const line = L.polyline(ll, { color: "#c0392b", weight: 4 }).addTo(map);
  const start = L.circleMarker(ll[0], { radius: 7, color: "#1a7f37", fillOpacity: 1 }).addTo(map).bindTooltip("Start");
  const end = L.circleMarker(ll[ll.length - 1], { radius: 7, color: "#b00020", fillOpacity: 1 }).addTo(map).bindTooltip("End");
  line.marks = [start, end];
  const boxed = r.properties && r.properties.boxedIn && r.properties.boxedIn.streets;
  line.boxed = Array.isArray(boxed)
    ? boxed.map((s) => L.polyline(s.map(([lon, lat]) => [lat, lon]), { color: "#7a1fa2", weight: 6, opacity: 0.35 }).addTo(map))
    : [];
  const lots = r.properties && r.properties.lots && r.properties.lots.list;
  line.lots = Array.isArray(lots)
    ? lots.map((l) => L.marker([l.at[1], l.at[0]], { icon: L.divIcon({ className: "", html: '<div style="width:12px;height:12px;background:#1a5fd1;border:1px solid #fff"></div>', iconSize: [12, 12] }) })
        .addTo(map).bindTooltip((l.name || "Unnamed lot") + ", " + Math.round(l.metres * ${FEET_PER_METRE / 10}) * 10 + " feet"))
    : [];
  return line;
});
if (lines.length) map.fitBounds(L.featureGroup(lines).getBounds());
const items = document.querySelectorAll(".route");
// Routes overlap downtown, so the chosen one is drawn alone at full strength: the others
// fade to a faint line and lose their start and end dots.
function select(i) {
  items.forEach((el, j) => el.classList.toggle("active", i === j));
  lines.forEach((l, j) => {
    const on = i === j;
    l.setStyle({ color: on ? "#0057d8" : "#c0392b", weight: on ? 7 : 3, opacity: on ? 1 : 0.15 });
    l.marks.forEach((m) => m.setStyle({ opacity: on ? 1 : 0, fillOpacity: on ? 1 : 0 }));
    l.boxed.forEach((b) => b.setStyle({ opacity: on ? 1 : 0.15, weight: on ? 8 : 5 }));
    l.lots.forEach((m) => m.setOpacity(on ? 1 : 0));
  });
  lines[i].bringToFront();
  lines[i].marks.forEach((m) => m.bringToFront());
  map.fitBounds(lines[i].getBounds(), { padding: [30, 30] });
}
items.forEach((el, i) => {
  el.addEventListener("click", () => select(i));
  el.addEventListener("keydown", (e) => { if (e.key === "Enter") select(i); });
});
</script>
</body>
</html>
`;
}
