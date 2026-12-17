import { test } from "node:test";
import assert from "node:assert/strict";
import { paradeIcs, seasonIcs, icsFileName, eventsIcs } from "../lib/ics.mjs";

const config = { origin: "https://example.test", timeZone: "America/Chicago" };
const stamp = "2027-01-05T12:30:45Z";
const base = {
  id: "os-night", name: "Night Parade", city: "Ocean Springs", date: "2027-02-06", time: "18:30",
  status: "confirmed", statusLabel: "Confirmed", statusMeaning: "Read on the organizer's page.",
  sourceLinks: [{ name: "City page", url: "https://example.test/city" }],
  checkedText: "Mon, Jan 4, 2027", season: "2027", index: 0,
};
const BS = String.fromCharCode(92);
const unfold = (t) => t.replace(/\r\n /g, "");

test("timed event", () => {
  const t = paradeIcs(base, config, { stamp });
  assert.ok(t.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(t.endsWith("END:VCALENDAR\r\n"));
  for (const l of ["VERSION:2.0", "PRODID:-//mambo//EN", "CALSCALE:GREGORIAN", "UID:os-night-2027@mambo",
    "DTSTAMP:20270105T123045Z", "DTSTART;TZID=America/Chicago:20270206T183000", "SUMMARY:Night Parade",
    "LOCATION:Ocean Springs"]) assert.ok(t.split("\r\n").includes(l), l);
  assert.ok(!t.includes("DTEND"));
  assert.ok(!t.replace(/\r\n/g, "").includes("\n"));
  const u = unfold(t);
  assert.ok(u.includes("City page: https://example.test/city"));
  assert.ok(u.includes("Parades get moved and rained out: check the source on the day.".replace(/[,;]/g, `${BS}$&`)));
  assert.ok(u.includes(`Mon${BS}, Jan 4${BS}, 2027`));
  assert.ok(u.includes("Page: https://example.test/p/os-night/"));
  assert.ok(t.split("\r\n").includes("URL:https://example.test/p/os-night/"));
  assert.ok(u.includes("Confirmed"));
  assert.doesNotMatch(u, /Time not published/);
});

test("a confirmed day with no published time identifies the usual start in both calendars", () => {
  const row = { ...base, timeIsUsual: true };
  for (const text of [paradeIcs(row, config, { stamp }), seasonIcs([row], config, { stamp })]) {
    assert.ok(text.includes("DTSTART;TZID=America/Chicago:20270206T183000"));
    assert.match(unfold(text), /DESCRIPTION:.*Time not published.*usual/i);
  }
});

test("all-day event, no origin, no checked", () => {
  const row = { ...base, time: null, checkedText: null, sourceLinks: [] };
  const t = paradeIcs(row, { ...config, origin: null }, { stamp });
  assert.ok(t.includes("DTSTART;VALUE=DATE:20270206\r\n"));
  assert.ok(!t.includes("TZID"));
  assert.ok(!unfold(t).includes("example.test"));
  assert.ok(!t.includes("URL:"));
  assert.ok(!unfold(t).includes("Checked"));
});

test("summary prefixes", () => {
  const s = (status) => paradeIcs({ ...base, status }, config, { stamp }).split("\r\n").find((l) => l.startsWith("SUMMARY:"));
  assert.equal(s("confirmed"), "SUMMARY:Night Parade");
  assert.equal(s("expected"), "SUMMARY:Expected: Night Parade");
  assert.equal(s("reported"), "SUMMARY:Expected: Night Parade");
});

test("folding at 75 octets, escaping", () => {
  const row = { ...base, name: `A, B; C${BS}D ` + "long".repeat(40) + " " + String.fromCharCode(0xe9).repeat(3), city: "Bay St. Louis" };
  const t = paradeIcs(row, config, { stamp });
  for (const l of t.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  assert.ok(t.includes("\r\n "));
  assert.ok(unfold(t).includes(`SUMMARY:A${BS}, B${BS}; C${BS}${BS}D long`));
  const nl = paradeIcs({ ...base, statusMeaning: "one\ntwo" }, config, { stamp });
  assert.ok(unfold(nl).includes(`one${BS}ntwo`));
});

test("folding keeps URL schemes together so a continuation cannot look like a drive path", () => {
  for (const scheme of ["http://", "https://"]) {
    const name = "x".repeat(67 - scheme.indexOf(":")) + " " + scheme + "example.test/";
    const text = paradeIcs({ ...base, name }, config, { stamp });
    assert.ok(unfold(text).includes("SUMMARY:" + name));
    assert.ok(text.includes("\r\n  " + scheme + "example.test/"));
    assert.doesNotMatch(text, /\r\n [a-z]:\//i);
    for (const line of text.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  }
});

test("season: order kept, none skipped, file name", () => {
  const rows = [base, { ...base, id: "b-day", name: "B", date: "2027-02-01", time: null }, { ...base, id: "c", status: "expected" }];
  const t = seasonIcs(rows, config, { stamp });
  assert.equal(t.match(/BEGIN:VEVENT/g).length, 3);
  assert.equal(t.match(/BEGIN:VCALENDAR/g).length, 1);
  const uids = t.split("\r\n").filter((l) => l.startsWith("UID:"));
  assert.deepEqual(uids, ["UID:os-night-2027@mambo", "UID:b-day-2027@mambo", "UID:c-2027@mambo"]);
  assert.equal(icsFileName(base), "os-night-2027.ics");
});

test("file name and UID come from the row's season; a second and third run by date add -2 and -3", () => {
  const december = { ...base, date: "2027-12-31", season: "2028" };
  assert.equal(icsFileName(december), "os-night-2028.ics");
  assert.ok(paradeIcs(december, config, { stamp }).includes("\r\nUID:os-night-2028@mambo\r\n"));
  const t = seasonIcs([base, { ...base, date: "2027-02-13", index: 1 }, { ...base, date: "2027-02-20", index: 2 }], config, { stamp });
  assert.deepEqual(t.split("\r\n").filter((l) => l.startsWith("UID:")), ["UID:os-night-2027@mambo", "UID:os-night-2027-2@mambo", "UID:os-night-2027-3@mambo"]);
});

test("no em dash in output", () => {
  const t = seasonIcs([base], config, { stamp });
  assert.ok(!t.includes(String.fromCharCode(0x2014)));
});

test("eventsIcs writes generic all-day and timed feature events without changing parade files", () => {
  const t = eventsIcs([
    { uid: "run.one@mambo", date: "2027-02-06", time: null, summary: "Near the route", description: ["Straight line", "Check the source on the day."], location: "Ocean Springs", status: null, url: "https://example.test/p/os-night/" },
    { uid: "run.two@mambo", date: "2027-02-13", time: "18:30", summary: "Cancelled: Near the route", description: ["Moved"], location: "Ocean Springs", status: "CANCELLED" },
  ], config, { stamp });
  assert.equal(t.match(/BEGIN:VEVENT/g).length, 2);
  assert.ok(t.includes("DTSTART;VALUE=DATE:20270206"));
  assert.ok(t.includes("DTSTART;TZID=America/Chicago:20270213T183000"));
  assert.ok(t.includes("UID:run.one@mambo"));
  assert.ok(t.includes("STATUS:CANCELLED"));
  assert.ok(t.includes("URL:https://example.test/p/os-night/"));
  assert.ok(!t.includes("DTEND"));
});

test("time zone block: once for timed events, none for all-day only", () => {
  const timed = seasonIcs([base, { ...base, id: "b" }], config, { stamp });
  assert.equal(timed.match(/BEGIN:VTIMEZONE/g).length, 1);
  assert.equal(timed.split("\r\n").filter((l) => l === "TZID:America/Chicago").length, 1);
  assert.ok(timed.indexOf("END:VTIMEZONE") < timed.indexOf("BEGIN:VEVENT"));
  const allDay = paradeIcs({ ...base, time: null }, config, { stamp });
  assert.ok(!allDay.includes("VTIMEZONE"));
});

test("an unknown time zone throws for a timed event", () => {
  assert.throws(() => paradeIcs(base, { ...config, timeZone: "Mars/Olympus" }, { stamp }), /time zone/);
});

test("runs where there is no Buffer, as in a browser", () => {
  const saved = globalThis.Buffer;
  globalThis.Buffer = undefined;
  try {
    const t = paradeIcs({ ...base, name: "x".repeat(200) }, config, { stamp });
    assert.ok(t.includes("\r\n "));
  } finally {
    globalThis.Buffer = saved;
  }
});

test("a lone carriage return in text does not break a line", () => {
  const t = paradeIcs({ ...base, statusMeaning: "one\rtwo" }, config, { stamp });
  assert.ok(unfold(t).includes("one" + BS + "ntwo"));
  assert.ok(!t.replace(/\r\n/g, "").includes("\r"));
});

test("a cancelled run is marked cancelled; a postponed one has no single download", () => {
  const t = unfold(paradeIcs({ ...base, state: "cancelled" }, config, { stamp }));
  assert.ok(t.includes("\r\nSUMMARY:Cancelled: Night Parade\r\nSTATUS:CANCELLED\r\n"));
  assert.ok(t.includes("DESCRIPTION:Cancelled.\\nOcean Springs"));
  assert.throws(() => paradeIcs({ ...base, state: "postponed", date: "2027-02-06", time: null }, config, { stamp }), /postponed/);
  const s = unfold(seasonIcs([{ ...base, state: "postponed", time: null }], config, { stamp }));
  assert.ok(s.includes("\r\nUID:os-night-2027@mambo\r\n"));
  assert.ok(s.includes("DTSTART;VALUE=DATE:20270206"));
  assert.ok(s.includes("\r\nSUMMARY:Postponed: Night Parade\r\nSTATUS:CANCELLED\r\n"));
  assert.ok(s.includes("DESCRIPTION:New date not published yet.\\n"));
});

test("a moved run keeps its UID and says where it moved from", () => {
  const row = { ...base, state: "moved", movedFrom: "2027-02-05", stateText: "Moved from Fri, Feb 5, 2027." };
  const t = unfold(paradeIcs(row, config, { stamp }));
  assert.ok(t.includes("\r\nUID:os-night-2027@mambo\r\n"));
  assert.ok(t.includes("DTSTART;TZID=America/Chicago:20270206T183000"));
  assert.ok(t.includes("Moved from Fri\\, Feb 5\\, 2027. See City page (checked Mon\\, Jan 4\\, 2027)."));
  assert.ok(!t.includes("STATUS:"));
});

test("not-held runs have no event, and the one-parade file throws", () => {
  assert.throws(() => paradeIcs({ ...base, state: "not-held", date: null }, config, { stamp }), /not-held/);
  const t = seasonIcs([base, { ...base, id: "x", state: "not-held", date: null }], config, { stamp });
  assert.equal(t.match(/BEGIN:VEVENT/g).length, 1);
});

test("season file headers; the one-parade file has none", () => {
  const t = seasonIcs([base], config, { stamp, title: "Mambo: Coast", description: "Data by Mambo. ODbL 1.0." });
  const lines = t.split("\r\n");
  for (const l of ["NAME:Mambo: Coast", "X-WR-CALNAME:Mambo: Coast", "X-WR-CALDESC:Data by Mambo. ODbL 1.0.",
    "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H", "X-WR-TIMEZONE:America/Chicago"]) assert.ok(lines.includes(l), l);
  assert.ok(lines.indexOf("X-WR-TIMEZONE:America/Chicago") < lines.indexOf("BEGIN:VEVENT"));
  assert.ok(!paradeIcs(base, config, { stamp }).includes("X-WR-CALNAME"));
});

test("a 200-character calendar name folds at 75 octets", () => {
  const t = seasonIcs([base], config, { stamp, title: "N".repeat(200), description: "d" });
  for (const l of t.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  assert.ok(unfold(t).includes("X-WR-CALNAME:" + "N".repeat(200)));
});

test("a postponed run in the season file is cancelled on its own date and links its page", () => {
  const t = unfold(seasonIcs([{ ...base, state: "postponed" }], config, { stamp }));
  assert.ok(t.includes("SUMMARY:Postponed: Night Parade\r\nSTATUS:CANCELLED"));
  assert.ok(t.includes("\r\nURL:https://example.test/p/os-night/\r\n"));
});
