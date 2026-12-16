// Read the follow-up pages exposed by Modern Events Calendar's list-skin Load More button.
// Other pages, and MEC pages without that control, are returned untouched.
const MAX_EXTRA_PAGES = 5;

function quoted(config, key) {
  const match = config.match(new RegExp(`\\b${key}\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
  return match?.[1]?.replace(/\\(["\\])/g, "$1") ?? null;
}

function mecLoadMoreConfig(html) {
  if (!/class=["'][^"']*mec-load-more-button/i.test(html)) return null;
  for (const match of html.matchAll(/mecListView\s*\(\s*\{([\s\S]*?)\}\s*\)/g)) {
    const block = match[1];
    if (quoted(block, "pagination") !== "loadmore") continue;
    const config = Object.fromEntries(["end_date", "offset", "current_month_divider", "atts", "ajax_url"].map((key) => [key, quoted(block, key)]));
    if (config.ajax_url && config.atts && config.end_date && Number.isFinite(Number(config.offset))) return config;
  }
  return null;
}

// The plugin's own request: `atts` is already a query string and goes in as it is; each reply
// carries the next start date and offset, and a count of 0 when there is nothing more.
function requestBody(config, startDate, offset) {
  const head = new URLSearchParams({ action: "mec_list_load_more", mec_start_date: startDate, mec_offset: String(offset) });
  const tail = new URLSearchParams({ current_month_divider: config.current_month_divider ?? "", apply_sf_date: "0" });
  return `${head}&${config.atts}&${tail}`;
}

function parseReply(body) {
  try {
    const reply = JSON.parse(String(body ?? "").trim());
    return typeof reply?.html === "string" ? reply : null;
  } catch {
    return null;
  }
}

export async function readMecListing(html, { fetchPage, pageUrl }) {
  const config = mecLoadMoreConfig(html);
  if (!config || typeof fetchPage !== "function") return html;
  let startDate = config.end_date;
  let offset = Number(config.offset);
  let combined = html;
  const seen = new Set();
  for (let page = 0; page < MAX_EXTRA_PAGES; page += 1) {
    try {
      const response = await fetchPage(config.ajax_url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", "x-requested-with": "XMLHttpRequest", referer: pageUrl },
        body: requestBody(config, startDate, offset),
        signal: AbortSignal.timeout(25000),
      });
      if (!response.ok) break;
      const reply = parseReply(await response.text());
      if (!reply || !Number(reply.count) || !reply.html.trim() || seen.has(reply.html)) break;
      seen.add(reply.html);
      combined += `\n${reply.html}`;
      if (!reply.end_date || reply.end_date === startDate && Number(reply.offset) === offset) break;
      startDate = reply.end_date;
      offset = Number(reply.offset);
    } catch {
      break;
    }
  }
  return combined;
}

export const mecListingPageLimit = MAX_EXTRA_PAGES;
