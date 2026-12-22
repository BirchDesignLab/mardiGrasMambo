export function weekendOf(today, timeZone) {
  const date = typeof today === "string" && /^\d{4}-\d\d-\d\d$/.test(today) ? today
    : new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date(today));
  const day = new Date(date + "T00:00:00Z");
  const friday = 5 - (day.getUTCDay() || 7);
  const plus = n => new Date(day.getTime() + n * 86400000).toISOString().slice(0, 10);
  return { from: plus(friday), to: plus(friday + 2) };
}

function timeLabel({ time, timeIsUsual }) {
  if (!time) return "Time not published";
  const [h, m] = time.split(":");
  return `${h % 12 || 12}:${m} ${h >= 12 ? "pm" : "am"}${timeIsUsual ? " (usual time)" : ""}`;
}

export function weekendRows(feedEvents, from, to) {
  const rows = [];
  for (const { id, kind, name, place, occurrences } of feedEvents) {
    if (kind !== "parade") continue;
    for (const run of occurrences) {
      const date = run.state === "postponed" ? run.movedFrom : run.date;
      if (!date || date < from || date > to) continue;
      rows.push({ ...run, id, name, place, date, timeLabel: timeLabel(run),
        statusLabel: run.evidence === "confirmed" ? "Confirmed" : "Expected" });
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) ||
    (a.time ?? "99").localeCompare(b.time ?? "99") || a.name.localeCompare(b.name));
}

export function weekendList(events, { from, to }) {
  const rows = weekendRows(events, from, to);
  const next = rows.length ? null : weekendRows(events, to, "9999-12-31")
    .find(row => row.date > to && ["scheduled", "moved"].includes(row.state)) ?? null;
  return { rows, next };
}

export function savedNote(at, timeZone) {
  if (!at || Number.isNaN(Date.parse(at))) return null;
  const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(at));
  return `No signal. This list was saved ${when}. Changes since then are not shown.`;
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function link(href, text) {
  const a = element("a", text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

const dates = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" });
const display = day => dates.format(new Date(day + "T00:00:00Z"));

function item(row, next = false) {
  const li = element("li", next ? "Nothing scheduled this weekend. Next: " : "");
  li.className = "notice-item";
  const state = { moved: row.movedFrom ? `Moved from ${display(row.movedFrom)}` : "Moved",
    cancelled: "Canceled", postponed: "Postponed from this date" }[row.state];
  li.append(element("strong", display(row.date)), ", ", link(`/p/${encodeURIComponent(row.id)}/`, row.name),
    `, ${row.place}. ${row.statusLabel}. ${state ? state + ". " : ""}${row.timeLabel}.`);
  const credit = element("p", row.evidence === "expected" ? "Expected from the usual slot. " : "");
  for (const source of row.sources) {
    if (/^https?:\/\//i.test(source.url)) credit.append(link(source.url, source.name), ". ");
  }
  credit.append(row.checked ? `Checked ${display(row.checked)}.` : "No check recorded.");
  li.append(credit);
  return li;
}

async function fill(list) {
  try {
    const response = await fetch(list.dataset.feed, { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Feed unavailable");
    const feed = await response.json();
    const { rows, next } = weekendList(feed.events, weekendOf(Date.now(), list.dataset.zone));
    if (rows.length) list.replaceChildren(...rows.map(row => item(row)));
    else list.replaceChildren(next ? item(next, true) : element("li", "Nothing scheduled this weekend."));
    document.getElementById("credit").textContent = feed.attribution;
    // The service worker dates the copies it kept: with no signal the list says how old it is.
    const saved = savedNote(response.headers.get("x-saved"), list.dataset.zone);
    if (saved) list.before(element("p", saved));
  } catch {
    document.getElementById("fallback").hidden = false;
  }
}

if (typeof document !== "undefined") fill(document.getElementById("weekend"));
