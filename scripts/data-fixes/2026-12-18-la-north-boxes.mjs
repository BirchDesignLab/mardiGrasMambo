// 12-18-26: the al-north release (maps-2026-12-18) rewrote every region's boxes from the local
// .cache/map/band/region-<id>.geojson files. The la-north one was from the cut before the 12-17
// recut (maps-2026-12-17-7), so la-north lost the Centaur and Gemini box while its map file and hash
// stayed the recut's. This puts back la-north's boxes as main had them for that same file.
// Usage: node scripts/data-fixes/2026-12-18-la-north-boxes.mjs <main's data/map-files.json>
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../data/map-files.json", import.meta.url);
const before = JSON.parse(readFileSync(process.argv[2], "utf8")).bands["la-north"];
const text = readFileSync(file, "utf8");
const now = JSON.parse(text);
if (now.bands["la-north"].sha256 !== before.sha256) throw new Error("la-north's map file changed; cut and release it again instead");
const oldBoxes = now.bands["la-north"].boxes;
now.bands["la-north"].boxes = before.boxes;
// Keep the file's layout (each region's boxes on one line): swap the one line that holds la-north's boxes.
const line = (boxes) => `[${boxes.map((b) => `[${b.join(", ")}]`).join(", ")}]`;
if (!text.includes(line(oldBoxes))) throw new Error("la-north's boxes line not found");
writeFileSync(file, text.replace(line(oldBoxes), line(before.boxes)));
console.log(`la-north boxes: ${oldBoxes.length} -> ${before.boxes.length}`);
