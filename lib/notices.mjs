// Which series a published notice covers, and which series no notice covers. Pure.

// The source kinds that count as a primary source: the organizer, the city or the transit authority.
export const PRIMARY_SOURCE_KINDS = ["organiser", "city", "transit"];

// The series a notice names, and every series in a place it names in its own region, so a rule a
// town posts for its whole season also covers series added later, with no edit.
export function noticeEvents(notice, events) {
  const ids = new Set(Array.isArray(notice?.events) ? notice.events : []);
  if (Array.isArray(notice?.places) && notice.places.length > 0) {
    for (const e of events ?? []) if (e.region === notice.region && notice.places.includes(e.place)) ids.add(e.id);
  }
  return [...ids];
}

// The list the yearly recheck of closures and parking rules works from. Posted conduct rules and
// help lines do not count.
const RECHECK_KINDS = ["closure", "bus", "tow"];
export function eventsWithoutNotice(data, season) {
  const notices = Array.isArray(data.notices) ? data.notices : [];
  const covered = new Set(notices.filter((n) => n.season === String(season) && RECHECK_KINDS.includes(n.kind)).flatMap((n) => noticeEvents(n, data.events)));
  return data.events.filter((e) => !covered.has(e.id));
}
