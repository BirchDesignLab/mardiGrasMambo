// Turns notes from the ground into a report and the edits a script may make on its own. Pure; the
// pull script (scripts/admin/pull-notes.mjs) does the reading and writing.
import { alongRoute } from "./along.mjs";
import { distanceWords, ON_LINE_METRES } from "./distance-words.mjs";
import { kindOf, noteSummary } from "./admin-notes.mjs";

const FAR_METRES = 400;

const stamp = (ms, timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ms));

// `parades`: [{ id, name, city, route: { group } }]. `routes`: { group: geojson feature }.
// Returns { markdown, reviewed: [route group], used: [note id] }.
export function buildReport(notes, { parades, routes, timeZone, photoPath = (id) => `photos/${id}.jpg`, today }) {
  const byId = new Map(parades.map((p) => [p.id, p]));
  const groups = new Map();
  for (const n of notes) {
    const key = n.parade ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  const reviewed = new Set();
  const lines = [`# Notes from the ground, pulled ${today}`, "", `${notes.length} note(s).`, ""];
  const order = [...groups.keys()].sort((a, b) => (a === "") - (b === "") || (byId.get(a)?.name ?? a).localeCompare(byId.get(b)?.name ?? b));
  for (const key of order) {
    const p = byId.get(key);
    const group = p?.route?.group ?? null;
    const feature = group ? routes[group] : null;
    lines.push(`## ${p ? `${p.name}, ${p.city}` : key ? `${key} (not in the data)` : "No parade"}`, "");
    if (feature) lines.push(`Route \`${group}\`, ${feature.properties.review}.`, "");
    for (const n of groups.get(key)) {
      const bits = [`- **${noteSummary(n)}**`];
      const meta = [stamp(n.at, timeZone)];
      if (n.by) meta.push(n.by);
      if (n.lat !== null && n.lat !== undefined) {
        meta.push(`[map](https://www.openstreetmap.org/?mlat=${n.lat}&mlon=${n.lon}#map=19/${n.lat}/${n.lon})${n.acc ? ` (within ${distanceWords(n.acc)})` : ""}`);
        if (feature) {
          const a = alongRoute(feature.geometry.coordinates, feature.properties.legs ?? [], { lat: n.lat, lon: n.lon });
          meta.push(a.offMetres > FAR_METRES ? `${distanceWords(a.offMetres)} off the route` : `${a.miles.toFixed(2)} of ${a.totalMiles.toFixed(2)} mi along, ${a.offMetres < ON_LINE_METRES ? "on the line" : `${distanceWords(a.offMetres)} off the line`}`);
        }
      }
      if (n.photo) meta.push(`[photo](${photoPath(n.id)})`);
      bits.push(`  ${meta.join(", ")}. Note \`${n.id}\`.`);
      lines.push(...bits);
      if (kindOf(n.kind)?.id === "route-reviewed" && n.fields?.verdict === "matches" && group && feature) reviewed.add(group);
    }
    lines.push("");
  }
  if (reviewed.size) lines.push("## Marked reviewed by this pull", "", ...[...reviewed].sort().map((g) => `- \`${g}\``), "");
  return { markdown: lines.join("\n"), reviewed: [...reviewed].sort(), used: notes.map((n) => n.id) };
}
