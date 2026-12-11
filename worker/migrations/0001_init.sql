-- The first migration: the schema as first applied by hand. Applied by the deploy workflow with `wrangler d1 migrations apply`.
-- `at` is milliseconds since 1970. Rows older than 24 hours are deleted by the hourly trigger.
CREATE TABLE IF NOT EXISTS sightings (
  parade TEXT NOT NULL,
  kind   TEXT NOT NULL,
  miles  REAL NOT NULL,
  at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sightings_parade_at ON sightings (parade, at);
CREATE INDEX IF NOT EXISTS sightings_at ON sightings (at);

CREATE TABLE IF NOT EXISTS parking (
  lat   REAL NOT NULL,
  lon   REAL NOT NULL,
  state TEXT NOT NULL,
  at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS parking_at ON parking (at);

-- The admin screen (lib/admin.mjs). One row per device key: only the key's SHA-256 is kept.
-- Kept until revoked; never deleted by the hourly trigger.
CREATE TABLE IF NOT EXISTS admin_keys (
  id      TEXT PRIMARY KEY,
  hash    TEXT NOT NULL UNIQUE,
  name    TEXT NOT NULL,
  role    TEXT NOT NULL,
  made    INTEGER NOT NULL,
  revoked INTEGER
);

-- Notes from the ground (lib/admin-notes.mjs), made on the admin screen with a device key. `id` is
-- made on the phone, so a note sent twice is stored once. `fields` is JSON. Kept until deleted by hand.
CREATE TABLE IF NOT EXISTS notes (
  id       TEXT PRIMARY KEY,
  key_id   TEXT NOT NULL,
  kind     TEXT NOT NULL,
  parade   TEXT,
  region   TEXT,
  at       INTEGER NOT NULL,
  received INTEGER NOT NULL,
  lat      REAL,
  lon      REAL,
  acc      INTEGER,
  text     TEXT NOT NULL,
  fields   TEXT NOT NULL,
  status   TEXT NOT NULL DEFAULT 'open',
  photo    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS notes_received ON notes (received);

-- At most one photo per note, already shrunk and re-encoded on the phone.
CREATE TABLE IF NOT EXISTS note_photos (
  note_id TEXT PRIMARY KEY,
  type    TEXT NOT NULL,
  bytes   BLOB NOT NULL
);
