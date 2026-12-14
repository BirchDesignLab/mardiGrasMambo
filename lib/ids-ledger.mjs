const key = (entry) => `${entry.kind} ${entry.id}`;

export function appendOnlyProblems(base, current) {
  const entries = new Map(current.map((entry) => [key(entry), entry]));
  const problems = [];
  for (const old of base) {
    const next = entries.get(key(old));
    if (!next || Object.keys(old).some((field) => next[field] !== old[field])
      || Object.keys(next).some((field) => !Object.hasOwn(old, field) && field !== "resolves" && field !== "gone")) {
      problems.push(`${key(old)} (in the ledger since ${old.appeared}) was removed or rewritten`);
    }
  }
  return problems;
}

// Both the phone and the redirect pages must target a series visible in this build.
export function formerIds({ events = [], ids = [] }) {
  const current = new Set(events.map((e) => e.id));
  const former = new Map();
  for (const { kind, id, resolves } of ids) {
    if (kind === "series" && current.has(resolves) && !current.has(id)) former.set(id, resolves);
  }
  for (const event of events) {
    for (const id of event.was ?? []) former.set(id, event.id);
  }
  return Object.fromEntries(former);
}
