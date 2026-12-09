// The City of Mobile's Mardi Gras page, an ArcGIS StoryMap. Its parade schedule is a run of short
// text blocks: a heading ("2027 Mardi Gras Parade Schedule"), "All parades run on Route A unless
// otherwise specified", day headings ("Sunday, February 7 - JOE CAIN DAY") and one block per parade
// ("2:00 pm - King Elexis I (Route E)"). The page itself is drawn by script, so the parser reads the
// story's data (JSON from the ArcGIS item), in story order, and hands the lines to the same reader
// as Visit Mobile's printed list.
import { parseMobileLines } from "./visit-mobile.mjs";
import { htmlText } from "./common.mjs";

export function storyLines(story) {
  const nodes = story?.nodes ?? {};
  const out = [];
  const seen = new Set();
  const walk = (id) => {
    if (!id || seen.has(id) || !nodes[id]) return;
    seen.add(id);
    const n = nodes[id];
    if (typeof n.data?.text === "string") out.push(htmlText(n.data.text));
    for (const c of n.children ?? []) walk(c);
  };
  walk(story?.root);
  // A story without a root: the blocks in the order the file lists them.
  if (!out.length) for (const id of Object.keys(nodes)) walk(id);
  return out.filter(Boolean);
}

export function parseMobileCity(text, opts = {}) {
  const story = typeof text === "string" ? JSON.parse(text) : text;
  return parseMobileLines(storyLines(story), { ...opts, source: "mobile-city", wrap: false });
}
