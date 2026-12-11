// The order of data/ids.json: by kind, then by id.
export const byKindThenId = (a, b) => (a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
