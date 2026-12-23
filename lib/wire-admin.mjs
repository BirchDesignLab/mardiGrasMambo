// The admin calls of version 1, for the backend. Importing this adds them to CALLS (lib/wire.mjs), so `validate`
// knows them too. They are apart because the page never makes one: its admin screen talks to the backend by path.
import { CALLS, date, field, https, int, num, occ, one, opt, str, what } from "./wire.mjs";

export { CALLS };

// Checked by its own module (named in `wants`); the wire passes the value on as sent.
const own = (by) => ({ wants: `checked by ${by}`, check: (v) => (v === undefined ? { ok: false } : { ok: true, value: v }) });

const either = (a, b) => ({
  wants: `${a.wants}, or ${b.wants}`,
  check: (v, fromQuery) => {
    const first = a.check(v, fromQuery);
    return first.ok ? first : b.check(v, fromQuery);
  },
});

// A nested object of declared fields, checked as strictly as the top level.
const obj = (fields) => ({ wants: "an object", fields });

const status = one(["rolled", "delayed", "cancelled", "moved", "postponed", "ended"]);

// `capability` lists the capabilities any one of which opens the call; [] is any valid key.
const ADMIN = (method, path, capability, parts = {}) => ({ method, path, auth: true, capability, ...parts });

Object.assign(CALLS, {
  "admin.me": ADMIN("GET", "/v1/admin/me", []),
  "admin.notes.add": ADMIN("POST", "/v1/admin/notes", ["notes:write"], { body: { notes: field(own("validateNote")) } }),
  "admin.notes.list": ADMIN("GET", "/v1/admin/notes", ["notes:read", "notes:write"], {
    query: { since: field(opt(int(0, Number.MAX_SAFE_INTEGER))), status: field(opt(own("NOTE_STATUSES"))), limit: field(opt(int(1, 500))) },
  }),
  "admin.notes.status": ADMIN("PATCH", "/v1/admin/notes/<id>", ["notes:write"], { body: { status: field(own("NOTE_STATUSES")) } }),
  "admin.photo.put": ADMIN("PUT", "/v1/admin/notes/<id>/photo", ["notes:write"], { bytes: true }),
  "admin.photo.get": ADMIN("GET", "/v1/admin/notes/<id>/photo", ["notes:read", "notes:write"]),
  "admin.photo.delete": ADMIN("DELETE", "/v1/admin/notes/<id>/photo", ["notes:write"]),
  "admin.keys.list": ADMIN("GET", "/v1/admin/keys", ["keys:manage"]),
  "admin.keys.make": ADMIN("POST", "/v1/admin/keys", ["keys:manage"], {
    body: Object.fromEntries(["name", "label", "capabilities", "scope", "expires"].map((n) => [n, field(own("validateNewKey"))])),
  }),
  "admin.keys.revoke": ADMIN("POST", "/v1/admin/keys/<id>/revoke", ["keys:manage"]),
  "admin.status.set": ADMIN("POST", "/v1/admin/status", ["live:status"], {
    body: {
      o: field(occ),
      state: field(status),
      note: field(opt(str(0, 200))),
      newDate: field(opt(date)),
      source: field(obj({ name: field(str(1, 80)), url: field(opt(https(300))) })),
    },
  }),
  "admin.status.clear": ADMIN("DELETE", "/v1/admin/status/<o>", ["live:status"]),
  "admin.status.list": ADMIN("GET", "/v1/admin/status", ["live:status"], { query: { since: field(opt(int(0, Number.MAX_SAFE_INTEGER))) } }),
  "admin.sighting": ADMIN("POST", "/v1/admin/sighting", ["live:post"], { body: { o: field(occ), what: field(what), miles: field(num(0, 30, 0.01)) } }),
  "admin.hold.set": ADMIN("POST", "/v1/admin/hold", ["live:hide"], {
    body: {
      target: field(either(occ, one(["*"]))),
      kinds: field(one(["sighting", "parking", "all"])),
      hours: field(int(1, 48)),
      note: field(opt(str(0, 200))),
    },
  }),
  "admin.hold.clear": ADMIN("DELETE", "/v1/admin/hold/<target>", ["live:hide"]),
  "admin.clear": ADMIN("POST", "/v1/admin/clear", ["live:hide"], { body: { o: field(occ) } }),
  "admin.reports.list": ADMIN("GET", "/v1/admin/reports", ["reports:read"], { query: { page: field(opt(int(1, 1000))) } }),
  "admin.reports.done": ADMIN("DELETE", "/v1/admin/reports/<id>", ["reports:read"]),
  "admin.counts": ADMIN("GET", "/v1/admin/counts", [], { query: { day: field(opt(date)) } }),
});
