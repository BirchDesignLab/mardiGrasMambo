// Live readings: the one intake for sightings and parking reports (public posts and the admin's
// trusted sighting), and the cached live read. Nothing here logs a body or an address, and the
// sender's address is used only as the rate limit's key.
import { validate } from "../../../lib/wire.mjs";
import {
  CAPS, END_AHEAD_MILES, KEEP_MS, LATE_MAX_S, PARK_MS, ROUTE_SLACK_MILES, SHOW_MS,
  inWindow, insideBox, liveWindow, pollFor, poolKind, poolLive, senderKey,
} from "../../../lib/live.mjs";
import { isRolling, keyOf, occurrencesOn, routeFor, runs, seasonOf, today } from "../../../lib/occurrences.mjs";
import { cachedReply, failReply, readJson, reply } from "./http.mjs";
import { liveCacheKey, viaCache } from "./cache.mjs";
import { statusOut } from "./status.mjs";

const BODY_MAX = 1024;
const LIVE_CACHE_CONTROL = "public, max-age=20";
const SLACK = 1e-9; // miles come in 0.01 steps; a float sum must not push one at the limit over it
const LABELS = ["organiser", "city", "volunteer"];
const LIMITERS = { sighting: "SIGHTING_LIMIT", parking: "PARKING_LIMIT" };

const seriesIdFor = (rules, id) => {
  if (Object.hasOwn(rules.events, id)) return id;
  return Object.hasOwn(rules.was, id) ? rules.was[id] : null;
};

// The series and date an occurrence key names, answered under the series' current id; null when unknown.
function keyParts(rules, o) {
  const cut = o.lastIndexOf("@");
  const seriesId = seriesIdFor(rules, o.slice(0, cut));
  if (seriesId === null) return null;
  const date = o.slice(cut + 1);
  return { series: rules.events[seriesId], date, o: keyOf(seriesId, date) };
}

// The status row saying the series' run moved to `date`, found by its new date; null when none does.
async function moveStatus(store, series, date) {
  const rows = await store.statusesFor(series.region, date);
  return rows.find((s) => s.series === series.id && s.state === "moved" && s.newDate === date) ?? null;
}

// A same-day move: a status on the series' run says it moved to `date`. Answers the moved run's time and season.
async function movedTo(store, series, date) {
  const moved = await moveStatus(store, series, date);
  if (!moved) return null;
  const from = occurrencesOn(moved.date, [series]).find((x) => x.key === keyOf(series.id, moved.date));
  return { time: from?.time ?? series.usualTime ?? null, season: from?.season ?? seasonOf(date, series.calendar) };
}

// Taking readings: a run on that date that is scheduled or moved there, or a status that moved it there.
async function openOccurrence(store, rules, o) {
  const k = keyParts(rules, o);
  if (!k) return null;
  const run = occurrencesOn(k.date, [k.series]).find((x) => isRolling(x) && x.date === k.date);
  if (run) return { ...k, time: run.time ?? k.series.usualTime ?? null, season: run.season };
  const moved = await movedTo(store, k.series, k.date);
  return moved ? { ...k, ...moved } : null;
}

// Reading: any occurrence of the current or next season, cancelled ones included, or a status-moved date.
async function realOccurrence(store, rules, o, now) {
  const k = keyParts(rules, o);
  if (!k) return null;
  const current = Number(seasonOf(today(rules.timeZone, now), k.series.calendar));
  for (const season of [current, current + 1]) {
    const run = runs(k.series, String(season)).find((x) => x.key === k.o);
    if (run) return { ...k, time: run.time ?? k.series.usualTime ?? null, season: run.season, state: run.state };
  }
  const moved = await movedTo(store, k.series, k.date);
  return moved ? { ...k, ...moved } : null;
}

// The status the live read shows: a row under the asked key, else the move that brought the series to that date.
async function statusFor(store, occ) {
  return (await store.status(occ.o)) ?? (await moveStatus(store, occ.series, occ.date));
}

function routeGroup(rules, occ) {
  const name = routeFor(occ.series, occ.season)?.group;
  return name && Object.hasOwn(rules.groups, name) ? rules.groups[name] : null;
}

// LIVE_DAILY_CAP can only lower a kind's day cap; 0 pauses intake.
function dayCap(env, kind) {
  const asked = Number.parseInt(env.LIVE_DAILY_CAP, 10);
  return Number.isInteger(asked) && asked >= 0 ? Math.min(asked, CAPS[kind].day) : CAPS[kind].day;
}

const no = (error, extra = {}) => ({ ok: false, error, ...extra });

async function intake(deps, input, { trusted, kind, request, env, label }) {
  let value = input;
  if (!trusted) {
    // A late sighting past the limit is told too-old, not invalid, so the page can say why.
    const late = Number.isInteger(input.seenAgo) && input.seenAgo > LATE_MAX_S;
    const { seenAgo: _late, ...rest } = input;
    const v = validate(kind, { body: late ? rest : input });
    if (!v.ok) return no(v.error, { errors: v.errors });
    value = late ? { ...v.value.body, seenAgo: input.seenAgo } : v.value.body;
  }
  const { store, rules } = deps;
  if (!store) return no("resting");

  const occ = await openOccurrence(store, rules, value.o);
  if (!occ) return no("not-open");

  const now = deps.now();
  const seenAgo = value.seenAgo ?? 0;
  if (seenAgo > LATE_MAX_S) return no("too-old");
  const at = now - seenAgo * 1000;
  if (!inWindow(liveWindow(occ, rules.timeZone), at, "intake")) return no("not-open");

  const group = routeGroup(rules, occ);
  if (!group) return no("no-route");
  if (kind === "sighting" && value.miles > group.lengthMiles + ROUTE_SLACK_MILES + SLACK) return no("beyond-route");
  if (kind === "parking") {
    const [lat, lon] = value.cell.split(",").map(Number);
    if (!insideBox(lat, lon, group.box)) return no("beyond-route");
  }

  const holds = await store.holdsFor([occ.o, "*"], now);
  if (holds.some((h) => h.kinds === "all" || h.kinds === kind)) return no("paused");

  if (!trusted) {
    // No binding: fail closed, or one sender could use up the day's cap for everyone.
    const limiter = env[LIMITERS[kind]];
    if (!limiter) return no("resting");
    if (!(await limiter.limit({ key: senderKey(request) })).success) return no("busy");
  }

  if (kind === "sighting" && value.what === "end" && !trusted) {
    const fronts = (await store.sightings(occ.o, now - SHOW_MS)).filter((r) => r.what === "front");
    const front = poolKind(fronts, now, { routeMiles: group.lengthMiles });
    if (front && value.miles > front.miles + END_AHEAD_MILES + SLACK) return no("end-ahead");
  }

  const day = today(rules.timeZone, now);
  const [dayCount, occCount] = await store.bumpMany([{ day, scope: "", kind }, { day, scope: occ.o, kind }]);
  if (dayCount > dayCap(env, kind) || occCount > CAPS[kind].occurrence) return no("busy");

  if (kind === "sighting") await store.addSighting({ o: occ.o, what: value.what, miles: value.miles, at, trusted, label: trusted && LABELS.includes(label) ? label : null });
  else await store.addParking({ o: occ.o, cell: value.cell, state: value.state, at });
  // The reading is kept either way; a cached read left behind expires within 20 seconds.
  if (request) await viaCache(deps, `/v1/${kind}`, (cache) => cache.delete(liveCacheKey(request, occ.o)));
  return { ok: true, o: occ.o, at };
}

// The one intake both public POST routes and the admin's trusted sighting go through.
// `options`: { trusted, kind ("sighting" or "parking", default sighting), label }; a trusted reading keeps the label (or the key's own) when it is a known one. env (caps, limits) and the
// request (the sender's key, this colo's cached read) come from the router's deps. A trusted call
// passes a body already validated. Answers { ok: true, o, at } or { ok: false, error, errors? }.
export async function acceptReading(deps, input, options) {
  const { trusted = false, kind = "sighting", request = deps.request ?? null, env = deps.env, label = deps.key?.label } = options ?? {};
  // Without env the operator's pause cannot be read, so refuse rather than take readings uncapped.
  if (!env) return no("resting");
  try {
    return await intake(deps, input, { trusted, kind, request, env, label });
  } catch (error) {
    deps.log({ route: `/v1/${kind}`, code: "resting", error });
    return no("resting");
  }
}

const liveReply = (env, text) => cachedReply(env, text, LIVE_CACHE_CONTROL);

async function readLive(request, env, deps) {
  const v = validate("live", { query: new URL(request.url).searchParams });
  if (!v.ok) return failReply(env, v.error, { errors: v.errors });
  const { store, rules } = deps;
  if (!store) return failReply(env, "resting");
  try {
    const now = deps.now();
    const occ = await realOccurrence(store, rules, v.value.query.o, now);
    if (!occ) return failReply(env, "none");
    const key = liveCacheKey(request, occ.o);
    const hit = await viaCache(deps, "/v1/live", async (cache) => (await cache.match(key))?.text());
    if (hit.ok && hit.value !== undefined) return liveReply(env, hit.value);

    const [sightings, parking, status, holds] = await Promise.all([
      store.sightings(occ.o, now - KEEP_MS), store.parking(occ.o, now - PARK_MS), statusFor(store, occ), store.holdsFor([occ.o, "*"], now),
    ]);
    const pooled = poolLive(sightings, parking, now, { routeMiles: routeGroup(rules, occ)?.lengthMiles });
    const rest = holds.length ? "paused" : null;
    const times = [...sightings, ...parking].map((r) => r.at).filter((at) => at <= now);
    const poll = pollFor({
      now, win: liveWindow(occ, rules.timeZone), lastReading: times.length ? Math.max(...times) : null, status, runState: occ.state,
      min: Number.parseInt(env.LIVE_POLL_MIN, 10),
    });
    const text = JSON.stringify({
      ok: true, v: 1, o: occ.o, status: status ? statusOut(status) : null,
      front: rest ? null : pooled.front, end: rest ? null : pooled.end, parking: rest ? null : pooled.parking,
      poll, rest, at: now,
    });
    // A failed match is not retried as a put: a cache that is down stays down for this request.
    if (hit.ok) await viaCache(deps, "/v1/live", (cache) => cache.put(key, new Response(text, { headers: { "content-type": "application/json", "cache-control": LIVE_CACHE_CONTROL } })));
    return liveReply(env, text);
  } catch (error) {
    deps.log({ route: "/v1/live", code: "resting", error });
    return failReply(env, "resting");
  }
}

async function postReading(request, env, deps, kind) {
  if (!env.ALLOWED_ORIGIN || request.headers.get("origin") !== env.ALLOWED_ORIGIN) return failReply(env, "origin");
  const body = await readJson(request, BODY_MAX);
  if (body.error) return failReply(env, body.error);
  const got = await acceptReading(deps, body.input, { kind, request, env });
  if (!got.ok) return failReply(env, got.error, got.errors ? { errors: got.errors } : {});
  return reply(env, 201, { ok: true });
}

// The router sends GET /v1/live, POST /v1/sighting and POST /v1/parking here.
export async function handleLive(request, env, deps) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path === "/v1/live") return readLive(request, env, deps);
  return postReading(request, env, deps, path === "/v1/sighting" ? "sighting" : "parking");
}
