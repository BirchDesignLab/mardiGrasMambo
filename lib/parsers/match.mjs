// Which series a parsed name means. `data` is the flat model (lib/data-files.mjs `flat`): its
// `events`, and `organisers` for the organiser names. Names are compared after normalising (case,
// accents, apostrophes, filler words such as "Krewe of" and "Parade" taken out), and only against
// series in the candidate's own region. data/aliases.json adds the names a source uses
// that normalising cannot reach ("MKOPI" for the Mystic Krewe of Pine Island).
//
// A name that matches nothing is a possible new parade: it is reported, never added.
//
// How a match was made, strongest first:
//   name    the normalised name equals a parade's name or organiser
//   alias   it equals one of the parade's aliases
//   words   every word of one is in the other ("North Bay Mardi Gras Association Parade")
//   word    it shares a word only one parade has, not a town's name ("Seahorse")
//   split   "A & B Parade" where A and B each match a different parade

const STOP = new Set(["the", "of", "a", "an", "and", "parade", "parades", "krewe", "krewes", "mystic", "annual", "mardi", "gras", "day", "night", "le", "de", "du", "des"]);
// Words too common to pick one parade out by themselves.
const GENERIC = new Set(["association", "carnival", "social", "club", "children", "childrens", "walking", "golf", "cart", "pet", "dog", "county", "city", "street", "men", "mens", "society", "order", "knights", "royal", "float", "floats", "shoebox", "area"]);

export function normaliseName(name) {
  return String(name)
    .replace(/ə/g, "e") // the schwa some krewes write for an e ('tit Rəx)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/['\u2019]s\b/g, "")
    .replace(/['\u2019.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w) && !/^\d+(st|nd|rd|th)?$/.test(w))
    .join(" ");
}

const words = (key) => (key ? key.split(" ") : []);
const subset = (a, b) => a.length > 0 && a.some((w) => w.length >= 4) && a.every((w) => b.includes(w));

// The lookup for one region: each parade's keys, plus the words only one parade has.
export function buildIndex(data, aliases = {}) {
  const byRegion = new Map();
  for (const p of data.events) {
    if (!byRegion.has(p.region)) byRegion.set(p.region, { parades: [], townWords: new Set() });
    const r = byRegion.get(p.region);
    const name = normaliseName(p.name);
    const organiserName = p.organiser ? data.organisers?.[p.organiser]?.name : null;
    const organiser = organiserName ? normaliseName(organiserName) : null;
    const alias = (aliases[p.id] ?? []).map(normaliseName).filter(Boolean);
    r.parades.push({ id: p.id, title: p.name, name, organiser, alias });
    for (const w of words(normaliseName(p.place ?? ""))) r.townWords.add(w);
  }
  for (const r of byRegion.values()) {
    const count = new Map();
    for (const p of r.parades) for (const w of new Set([...words(p.name), ...p.alias.flatMap(words)])) count.set(w, (count.get(w) ?? 0) + 1);
    r.rare = new Map();
    for (const p of r.parades) {
      for (const w of new Set([...words(p.name), ...p.alias.flatMap(words)])) {
        if (count.get(w) === 1 && w.length >= 5 && !GENERIC.has(w) && !r.townWords.has(w)) r.rare.set(w, p.id);
      }
    }
  }
  return byRegion;
}

function matchOne(key, r) {
  if (!key) return null;
  const one = (ids, how) => {
    const uniq = [...new Set(ids)];
    if (uniq.length === 1) return { id: uniq[0], how };
    if (uniq.length > 1) return { id: null, how, ambiguous: uniq };
    return null;
  };
  const kw = words(key);
  return (
    one(r.parades.filter((p) => p.name === key || p.organiser === key).map((p) => p.id), "name") ??
    one(r.parades.filter((p) => p.alias.includes(key)).map((p) => p.id), "alias") ??
    one(r.parades.filter((p) => [p.name, ...p.alias].some((k) => subset(words(k), kw) || subset(kw, words(k)))).map((p) => p.id), "words") ??
    one(kw.filter((w) => r.rare.has(w)).map((w) => r.rare.get(w)), "word")
  );
}

// { id, how } for a match, { id: null, how, ambiguous: [ids] } when more than one parade fits,
// { ids: [..], how: "split" } for a name that covers two parades, or { id: null } for none.
export function matchName(name, region, index) {
  const r = index.get(region);
  if (!r) return { id: null };
  const whole = matchOne(normaliseName(name), r);
  if (whole?.id) return whole;
  // No single parade, or more than one: try the name as two parades joined with "&" or "and".
  const parts = String(name).replace(/\([^)]*\)/g, " ").split(/\s+(?:&|and)\s+/i);
  if (parts.length > 1) {
    const each = parts.map((p) => matchOne(normaliseName(p), r));
    const ids = each.map((m) => m?.id);
    if (ids.every(Boolean) && new Set(ids).size === ids.length) return { id: null, ids, how: "split" };
  }
  return whole ?? { id: null };
}

// Edits to turn one word into another: insert, delete, substitute, or swap two neighbours.
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// The parades in the region that a name is a small spelling slip from: the same words but one,
// and that one 5 letters or longer on both sides and within two edits. Shorter words are left
// out because two real parades can differ that little ("Iris", "Isis"). { id, word, near } is the
// parade, the candidate's word and the parade's word. A name that matches a parade exactly has
// no differing word, so it is never near.
export function nearNames(name, region, index) {
  const r = index.get(region);
  if (!r) return [];
  const kw = words(normaliseName(name));
  const out = [];
  for (const p of r.parades) {
    for (const key of [p.name, ...p.alias]) {
      const pw = words(key);
      if (pw.length !== kw.length) continue;
      const diff = kw.map((w, i) => i).filter((i) => kw[i] !== pw[i]);
      if (diff.length !== 1) continue;
      const [word, near] = [kw[diff[0]], pw[diff[0]]];
      if (word.length < 5 || near.length < 5 || editDistance(word, near) > 2) continue;
      out.push({ id: p.id, word, near });
      break;
    }
  }
  return out;
}

// Why a name is held when it is near a parade, and how to resolve it.
export function nearWhy(near, region, index) {
  const title = (id) => index.get(region).parades.find((p) => p.id === id).title;
  return `close to ${near.map((n) => `${n.id} ("${title(n.id)}")`).join(", ")}: add an alias in data/aliases.json if it is the same parade, or put the name in skip in data/seed.json if it is not. If it is a real, separate parade, put its normalized name in distinct in data/seed.json.`;
}

// Each candidate with its match, and a summary: how many matched, the names that did not (each a
// possible new parade), and the names more than one parade fits.
export function matchCandidates(candidates, data, aliases = {}) {
  const index = buildIndex(data, aliases);
  const matched = candidates.map((c) => ({ ...c, match: matchName(c.name, c.region, index) }));
  const unmatched = [];
  const ambiguous = [];
  let count = 0;
  for (const c of matched) {
    if (c.match.id || c.match.ids) count++;
    else if (c.match.ambiguous) ambiguous.push({ name: c.name, parades: c.match.ambiguous });
    else unmatched.push(c.name);
  }
  return { candidates: matched, matched: count, unmatched: [...new Set(unmatched)], ambiguous };
}

// Alias table problems: a key that is not a series id, or a list that is not names.
export function checkAliases(aliases, data) {
  const ids = new Set(data.events.map((p) => p.id));
  const problems = [];
  for (const [id, list] of Object.entries(aliases)) {
    if (!ids.has(id)) problems.push(`aliases: "${id}" is not a series id`);
    if (!Array.isArray(list) || !list.length || !list.every((n) => typeof n === "string" && normaliseName(n))) problems.push(`aliases: "${id}" needs a non-empty list of names`);
  }
  return problems;
}
