// Asks the backend what it says about today's runs. The page code that places the answer is in app.mjs.
import { readStatusReply } from "./lib/status.mjs";
import { callLive, liveBase } from "./lib/live-fetch.mjs";
import { pack } from "./lib/wire.mjs";

const LIMIT_MS = 8000;
const UNREACHABLE = "Could not reach the status service.";

// { statuses, note }: the statuses read for this region and date, or statuses null and a sentence
// when the backend is unset, silent or odd. Never throws. Only the region and the date are sent,
// and nothing is kept.
export async function fetchStatuses({ live, region, date, fetchFn = globalThis.fetch, limitMs = LIMIT_MS }) {
  if (!live) return { statuses: null, note: "" };
  const url = `${liveBase(live)}/v1/status${pack("status", { region, date })}`;
  try {
    const res = await callLive(url, { cache: "no-store" }, fetchFn, limitMs);
    if (!res || !res.ok) return { statuses: null, note: UNREACHABLE };
    const body = await res.json();
    if (body === null || typeof body !== "object" || Array.isArray(body)) return { statuses: null, note: UNREACHABLE };
    return { statuses: readStatusReply(body, { region, date }), note: "" };
  } catch {
    return { statuses: null, note: UNREACHABLE };
  }
}
