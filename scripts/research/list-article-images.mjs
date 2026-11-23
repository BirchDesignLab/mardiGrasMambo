// Lists the images in a news article in reading order, with the nearest heading-like line
// before each, so route-map images can be matched to parades.
// Written 11-23-26 for the WLOX 2026 parade list (an Arc-published page).
// Run: node scripts/research/list-article-images.mjs <article url>

const url = process.argv[2];
if (!url) {
  console.error("usage: node scripts/research/list-article-images.mjs <article url>");
  process.exit(1);
}

const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
if (!res.ok) {
  console.error(`fetch failed: ${res.status}`);
  process.exit(1);
}
const html = await res.text();
const m = /Fusion\.globalContent=(\{.*?\});Fusion\./s.exec(html);
if (!m) {
  console.error("no article content found in the page");
  process.exit(1);
}
const content = JSON.parse(m[1]);
const strip = (s) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();

let n = 0;
let last = "";
for (const e of content.content_elements ?? []) {
  n += 1;
  if (e.type === "text" || e.type === "header") {
    const t = strip(e.content);
    if (/^[A-Z][A-Z .'’-]{3,}:/.test(t) || /^(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, /.test(t)) {
      last = t.slice(0, 100);
      console.log(`${n}  ${last}`);
    }
  } else if (e.type === "image") {
    console.log(`${n}    IMAGE ${e.url}`);
    if (e.caption) console.log(`${n}      caption: ${strip(e.caption).slice(0, 120)}`);
  }
}
