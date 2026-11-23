// Fetch street data from the public Overpass service, politely, and parse it.
// Used only when a route is authored, never by the page.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const MIN_GAP_MS = 1500;
const TIMEOUT_MS = 60_000;
const MAX_TRIES = 3;
const USER_AGENT = "parade-route-authoring/0.1"; // Overpass answers 406 to a request with none
const BACKOFF_MS = 2000; // doubles after each failed try

// A JSON string literal is also a valid Overpass string literal for backslash and quote.
const quote = (name) => JSON.stringify(String(name));

// bbox is [south, west, north, east], the order Overpass wants.
export function streetQuery(names, bbox) {
  const box = bbox.join(",");
  const clauses = names.map((n) => `  way["highway"]["name"=${quote(n)}](${box});`);
  return `[out:json][timeout:60];\n(\n${clauses.join("\n")}\n);\nout geom;`;
}

export function parseStreets(json) {
  const ways = [];
  for (const el of json?.elements ?? []) {
    if (el.type !== "way" || !Array.isArray(el.nodes) || !Array.isArray(el.geometry)) continue;
    const nodes = [];
    const geometry = [];
    el.nodes.forEach((id, i) => {
      const g = el.geometry[i];
      if (!g) return; // a point the service left out; keep nodes and geometry the same length
      nodes.push(id);
      geometry.push([g.lon, g.lat]);
    });
    ways.push({ id: el.id, name: el.tags?.name ?? "", nodes, geometry });
  }
  return ways;
}

let lastRequestAt = null;

export async function fetchStreets(names, bbox, { fetchFn, cacheDir, now = Date.now, sleep, timeoutMs = TIMEOUT_MS } = {}) {
  const wait = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const query = streetQuery(names, bbox);
  const file = join(cacheDir, `${createHash("sha256").update(query).digest("hex")}.json`);
  if (existsSync(file)) return parseStreets(JSON.parse(readFileSync(file, "utf8")));

  let failure = "no attempt made";
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    if (attempt > 1) await wait(BACKOFF_MS * 2 ** (attempt - 2));
    if (lastRequestAt !== null) {
      const gap = MIN_GAP_MS - (now() - lastRequestAt);
      if (gap > 0) await wait(Math.min(gap, MIN_GAP_MS));
    }
    lastRequestAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(OVERPASS_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": USER_AGENT },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) {
        failure = `status ${res.status}`;
        continue;
      }
      const text = await res.text();
      const json = JSON.parse(text);
      // Overpass reports runtime errors (timeout, out of memory) as a 200 with a remark.
      const remark = typeof json?.remark === "string" ? json.remark : "";
      if (remark && (!json.elements?.length || /error|timed out|out of memory/i.test(remark))) {
        failure = `server remark: ${remark}`;
        continue;
      }
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(file, text);
      return parseStreets(json);
    } catch (e) {
      failure = e?.name === "AbortError" || e?.name === "TimeoutError" ? "timeout" : `error ${e?.message ?? e}`;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`street data request failed after ${MAX_TRIES} tries: ${failure}`);
}

// Every street a route definition mentions, once each.
export function routeStreetNames(def) {
  const names = new Set();
  const add = (n) => n && names.add(n);
  add(def.start?.street);
  add(def.start?.cross);
  for (const leg of def.legs ?? []) {
    add(leg.along);
    add(leg.to);
  }
  return [...names];
}

const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;

// A hash of one route's definition, so a generated file can be told stale.
export function defHash(def) {
  return createHash("sha256").update(JSON.stringify(canonical(def))).digest("hex").slice(0, 16);
}
