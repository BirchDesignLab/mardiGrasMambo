// A frozen copy of the parade data, so tests pin behaviour and not the dates the weekly bot moves.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FROZEN_PATH = fileURLToPath(new URL("./parades-2026-12-10.json", import.meta.url));

// A fresh parsed copy each call: a test may change it freely.
export const frozenData = () => JSON.parse(readFileSync(FROZEN_PATH, "utf8"));
