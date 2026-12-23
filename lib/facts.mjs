// The public numbers, worked out once from the data, the routes and the build, so no page and no
// document types one by hand. Pure; scripts/facts.mjs reads the files, lib/build-site.mjs writes facts.json.
import { isRolling, runs, seasonOf, seasonsOf } from "./occurrences.mjs";
import { aboutCounts } from "./view-model.mjs";

// `data` is the flat model as the build publishes it (flagged-off kinds already left out), `routes` the
// traced routes by group, `coreBytes` the gzipped core (null inside the build, which cannot know it),
// `built` an ISO time (null likewise: a build's own date would move its version), `today` an ISO day.
export function facts({ data, routes, coreBytes = null, built = null, today }) {
  const season = seasonOf(today);
  const withEvents = Object.keys(data.regions).filter((id) => data.events.some((e) => e.region === id));
  // After the last written season the list advances to dates calculated from the usual slots.
  const years = [...new Set([...data.events.flatMap(seasonsOf), season])].sort();
  years.push(String(Number(years.at(-1)) + 1));
  const bySeason = Object.fromEntries(years.map((year) => [year, withEvents.map((id) => {
    const rows = data.events.filter((e) => e.region === id).flatMap((e) => runs(e, year)).filter(isRolling);
    return { id, name: data.regions[id].name, ...aboutCounts(rows.map((r) => ({ status: r.evidence }))) };
  })]));
  const byRegion = bySeason[season];
  const sum = (k) => byRegion.reduce((n, r) => n + r[k], 0);
  return {
    series: data.events.length,
    regions: { count: withEvents.length, names: byRegion.map((r) => r.name) },
    // States with a region that has parades (data/edition.json states).
    states: (data.edition?.states ?? []).filter((s) => s.regions.some((id) => withEvents.includes(id))).length,
    places: withEvents.reduce((n, id) => n + (data.regions[id].places?.length ?? 0), 0),
    routesTraced: Object.keys(routes).length,
    routesReviewed: Object.values(routes).filter((f) => f?.properties?.review === "developer-reviewed").length,
    season,
    confirmed: sum("confirmed"),
    expected: sum("expected"),
    byRegion,
    bySeason,
    coreKB: coreBytes === null ? null : Math.round(coreBytes / 1024),
    builtDate: built === null ? null : built.slice(0, 10),
  };
}

export const phoneFacts = (bySeason) => Object.fromEntries(Object.entries(bySeason).map(([year, rows]) => [year, Object.fromEntries(rows.map((r) => [r.id, [r.total, r.confirmed]]))]));

// The values the README shows, rounded so they do not move with every pull request: the core to the
// nearest 5 KB, the tests to the hundred below ("more than 700"; an exact 700 says "more than 600"),
// the parades, the towns and the traced route groups to the ten below ("more than 320").
export function readme(f, tests) {
  const below = (n, step) => `more than ${Math.floor((n - 1) / step) * step}`;
  const out = { parades: below(f.series, 10), places: below(f.places, 10), routes: below(f.routesTraced, 10) };
  if (f.regions?.count) out.regions = `${f.regions.count} ${f.regions.count === 1 ? "region" : "regions"}`;
  if (f.states) out.states = `in ${f.states} ${f.states === 1 ? "state" : "states"}`;
  if (f.coreKB !== null) out.core = `about ${Math.round(f.coreKB / 5) * 5} KB`;
  if (Number.isInteger(tests)) out.tests = below(tests, 100);
  return out;
}

const SPAN = /<!-- facts:([a-z]+) -->([\s\S]*?)<!-- \/facts -->/g;

// Rewrites each `<!-- facts:<key> -->...<!-- /facts -->` span of `text` to `values[key]`. A key with no
// value is left as it is. Returns the new text and the spans that were not already right.
export function setSpans(text, values) {
  const stale = [];
  const out = text.replace(SPAN, (span, key, found) => {
    if (!Object.hasOwn(values, key)) return span;
    if (found !== values[key]) stale.push({ key, found, want: values[key] });
    return `<!-- facts:${key} -->${values[key]}<!-- /facts -->`;
  });
  return { text: out, stale };
}

// The keys named in `text` that no one gives a value for (a typo would otherwise never be checked).
export const unknownSpans = (text, known) => [...text.matchAll(SPAN)].map((m) => m[1]).filter((k) => !known.includes(k));
