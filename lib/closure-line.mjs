// Trace a closure's drawn shapes from street data. Authoring only: scripts/trace-closures.mjs
// uses it; the site reads the written file. A way is { id, name, nodes, geometry }.
import { readFileSync } from "node:fs";
import { crossings, pathAlong, lengthMiles } from "./route-line.mjs";

const round5 = (c) => [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5];
const label = (item) => JSON.stringify(item);

function stretch(item, ways) {
  const { along, from, to } = item;
  const starts = crossings(ways, along, from);
  const ends = crossings(ways, along, to);
  if (starts.length === 0) throw new Error(`${label(item)}: "${along}" and "${from}" never meet`);
  if (ends.length === 0) throw new Error(`${label(item)}: "${along}" and "${to}" never meet`);
  let best = null;
  for (const s of starts) {
    for (const e of ends) {
      if (s.node === e.node) continue;
      let path;
      try {
        path = pathAlong(ways, along, s.node, e.node);
      } catch {
        continue;
      }
      const miles = lengthMiles(path);
      if (!best || miles < best.miles) best = { path, miles };
    }
  }
  if (!best) throw new Error(`${label(item)}: no path along "${along}" between "${from}" and "${to}"`);
  return best.path.map(round5);
}

function corner(item, ways) {
  const found = crossings(ways, item.on, item.at);
  if (found.length === 0) throw new Error(`${label(item)}: "${item.on}" and "${item.at}" never meet`);
  return round5(found[0].coord);
}

export function traceClosure(draw, ways) {
  const lines = [];
  const points = [];
  for (const item of draw) {
    if (item.along !== undefined) lines.push(stretch(item, ways));
    else points.push(corner(item, ways));
  }
  return { lines, points };
}

// The closures written by an earlier run, by notice id. A missing file is empty; a file that
// will not parse stops the run, so review marks are never reset by accident.
export function readEarlierClosures(fileUrl) {
  let text;
  try {
    text = readFileSync(fileUrl, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
  return JSON.parse(text).closures ?? {};
}
