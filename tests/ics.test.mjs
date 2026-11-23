import { test } from "node:test";
import assert from "node:assert/strict";
import { paradeIcs, seasonIcs, icsFileName } from "../lib/ics.mjs";

const config = { origin: "https://example.test", timeZone: "America/Chicago" };
const stamp = "2027-01-05T12:30:45Z";
const base = {
  id: "os-night", name: "Night Parade", city: "Ocean Springs", date: "2027-02-06", time: "18:30",
  status: "confirmed", statusLabel: "Confirmed", statusMeaning: "Read on the organiser's page.",
  sourceLinks: [{ name: "City page", url: "https://example.test/city" }],
  checkedText: "Mon, Jan 4, 2027",
};
const BS = String.fromCharCode(92);
const unfold = (t) => t.replace(/\r\n /g, "");

test("timed event", () => {
  const t = paradeIcs(base, config, { stamp });
  assert.ok(t.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(t.endsWith("END:VCALENDAR\r\n"));
  for (const l of ["VERSION:2.0", "PRODID:-//parade-day//EN", "CALSCALE:GREGORIAN", "UID:os-night-2027@parade-day",
    "DTSTAMP:20270105T123045Z", "DTSTART;TZID=America/Chicago:20270206T183000", "SUMMARY:Night Parade",
    "LOCATION:Ocean Springs"]) assert.ok(t.split("\r\n").includes(l), l);
  assert.ok(!t.includes("DTEND"));
  assert.ok(!t.replace(/\r\n/g, "").includes("\n"));
  const u = unfold(t);
  assert.ok(u.includes("City page: https://example.test/city"));
  assert.ok(u.includes("Not official. Parades get moved and rained out: check the source on the day.".replace(/[,;]/g, `${BS}$&`)));
  assert.ok(u.includes(`Mon${BS}, Jan 4${BS}, 2027`));
  assert.ok(u.includes("https://example.test/#/p/os-night"));
  assert.ok(u.includes("Confirmed"));
});

test("all-day event, no origin, no checked", () => {
  const row = { ...base, time: null, checkedText: null, sourceLinks: [] };
  const t = paradeIcs(row, { ...config, origin: null }, { stamp });
  assert.ok(t.includes("DTSTART;VALUE=DATE:20270206\r\n"));
  assert.ok(!t.includes("TZID"));
  assert.ok(!unfold(t).includes("example.test"));
  assert.ok(!unfold(t).includes("Checked"));
});

test("summary prefixes", () => {
  const s = (status) => paradeIcs({ ...base, status }, config, { stamp }).split("\r\n").find((l) => l.startsWith("SUMMARY:"));
  assert.equal(s("confirmed"), "SUMMARY:Night Parade");
  assert.equal(s("expected"), "SUMMARY:Expected: Night Parade");
  assert.equal(s("reported"), "SUMMARY:Reported: Night Parade");
});

test("folding at 75 octets, escaping", () => {
  const row = { ...base, name: `A, B; C${BS}D ` + "long".repeat(40) + " ייי", city: "Bay St. Louis" };
  const t = paradeIcs(row, config, { stamp });
  for (const l of t.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75, l);
  assert.ok(t.includes("\r\n "));
  assert.ok(unfold(t).includes(`SUMMARY:A${BS}, B${BS}; C${BS}${BS}D long`));
  const nl = paradeIcs({ ...base, statusMeaning: "one\ntwo" }, config, { stamp });
  assert.ok(unfold(nl).includes(`one${BS}ntwo`));
});

test("season: order kept, none skipped, file name", () => {
  const rows = [base, { ...base, id: "b-day", name: "B", date: "2027-02-01", time: null }, { ...base, id: "c", status: "expected" }];
  const t = seasonIcs(rows, config, { stamp });
  assert.equal(t.match(/BEGIN:VEVENT/g).length, 3);
  assert.equal(t.match(/BEGIN:VCALENDAR/g).length, 1);
  const uids = t.split("\r\n").filter((l) => l.startsWith("UID:"));
  assert.deepEqual(uids, ["UID:os-night-2027@parade-day", "UID:b-day-2027@parade-day", "UID:c-2027@parade-day"]);
  assert.equal(icsFileName(base), "os-night-2027.ics");
});

test("no em dash in output", () => {
  const t = seasonIcs([base], config, { stamp });
  assert.ok(!t.includes(String.fromCharCode(0x2014)));
});
