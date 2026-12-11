// The frozen parade file as the model, written by the migration into model-2026-12-10/, so tests pin
// behaviour and not the dates the weekly bot moves.
import { fileURLToPath } from "node:url";
import { flat, readModel } from "../../lib/data-files.mjs";

export const MODEL_ROOT = fileURLToPath(new URL("./model-2026-12-10/", import.meta.url));

// A fresh flat copy each call: a test may change it freely.
export const frozenModel = () => flat(readModel(MODEL_ROOT));
