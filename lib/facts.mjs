// The public numbers, worked out once from the data, the routes and the build, so no page and no
// document types one by hand. Pure; scripts/facts.mjs reads the files, lib/build-site.mjs writes facts.json.
import { isRolling, runs, seasonOf } from "./occurrences.mjs";

// `data` is the flat model as the build publishes it (flagged-off kinds already left out), `routes` the
// traced routes by group, `coreBytes` the gzipped core (null inside the build, which cannot know it),
// `built` an ISO time (null likewise: a build's own date would move its version), `today` an ISO day.
export function facts({ data, routes, coreBytes = null, built = null, today }) {
  const season = seasonOf(today);
  const rolling = (series) => runs(series, season).filter(isRolling);
  const withEvents = Object.keys(data.regions).filter((id) => data.events.some((e) => e.region === id));
  const byRegion = withEvents.map((id) => {
    const rows = data.events.filter((e) => e.region === id).flatMap(rolling);
    const count = (k) => rows.filter((r) => r.evidence === k).length;
    return { id, name: data.regions[id].name, total: rows.length, confirmed: count("confirmed"), expected: count("expected") };
  });
  const sum = (k) => byRegion.reduce((n, r) => n + r[k], 0);
  return {
    series: data.events.length,
    regions: { count: withEvents.length, names: byRegion.map((r) => r.name) },
    places: withEvents.reduce((n, id) => n + (data.regions[id].places?.length ?? 0), 0),
    routesTraced: Object.keys(routes).length,
    routesReviewed: Object.values(routes).filter((f) => f?.properties?.review === "developer-reviewed").length,
    season,
    confirmed: sum("confirmed"),
    expected: sum("expected"),
    byRegion,
    coreKB: coreBytes === null ? null : Math.round(coreBytes / 1024),
    builtDate: built === null ? null : built.slice(0, 10),
  };
}

// The values the README shows, rounded so they do not move with every pull request: the core to the
// nearest 5 KB, the tests to the hundred below ("more than 700"; an exact 700 says "more than 600").
export function readme(f, tests) {
  const out = {};
  if (f.coreKB !== null) out.core = `about ${Math.round(f.coreKB / 5) * 5} KB`;
  if (Number.isInteger(tests)) out.tests = `more than ${Math.floor((tests - 1) / 100) * 100}`;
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
