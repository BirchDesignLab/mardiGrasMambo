-- Live protocol version 1. This file only adds: every table is new and sits beside the old ones, so
-- the backend before this change still runs on the same database after a rollback. The old tables
-- (sightings, parking, admin_keys) are removed by a later clean-up migration, not here.
-- No BEGIN or COMMIT: D1 runs a migration file as one unit.
-- `at`, `until`, `expires`, `made` and `received` are milliseconds since 1970.

-- A sighting of a parade's front or end, keyed by occurrence (<series>@<date>). Nothing here says who sent it.
CREATE TABLE IF NOT EXISTS sighting_reports (
  o       TEXT NOT NULL,
  what    TEXT NOT NULL,
  miles   REAL NOT NULL,
  at      INTEGER NOT NULL,
  trusted INTEGER NOT NULL DEFAULT 0,
  label   TEXT
);
CREATE INDEX IF NOT EXISTS sighting_reports_o_at ON sighting_reports (o, at);
CREATE INDEX IF NOT EXISTS sighting_reports_at ON sighting_reports (at);

-- A parking report: `cell` is a spot rounded to 3 decimals, "lat,lon".
CREATE TABLE IF NOT EXISTS parking_reports (
  o     TEXT NOT NULL,
  cell  TEXT NOT NULL,
  state TEXT NOT NULL,
  at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS parking_reports_o_at ON parking_reports (o, at);
CREATE INDEX IF NOT EXISTS parking_reports_at ON parking_reports (at);

-- One counter row per day, scope and kind. `scope` is '' for the whole day or an occurrence key.
CREATE TABLE IF NOT EXISTS counts (
  day   TEXT NOT NULL,
  scope TEXT NOT NULL,
  kind  TEXT NOT NULL,
  n     INTEGER NOT NULL,
  PRIMARY KEY (day, scope, kind)
);

-- A same-day status for one occurrence, set by a keyed hand.
CREATE TABLE IF NOT EXISTS statuses (
  o           TEXT PRIMARY KEY,
  series      TEXT NOT NULL,
  region      TEXT NOT NULL,
  date        TEXT NOT NULL,
  new_date    TEXT,
  state       TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL,
  source_url  TEXT,
  key_id      TEXT NOT NULL,
  at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS statuses_region_date ON statuses (region, date);
CREATE INDEX IF NOT EXISTS statuses_region_new_date ON statuses (region, new_date);
CREATE INDEX IF NOT EXISTS statuses_at ON statuses (at);

-- A pause on intake: `target` is an occurrence key or '*', `kinds` is sighting, parking or all.
CREATE TABLE IF NOT EXISTS holds (
  target TEXT PRIMARY KEY,
  kinds  TEXT NOT NULL,
  until  INTEGER NOT NULL,
  note   TEXT NOT NULL DEFAULT '',
  key_id TEXT NOT NULL,
  at     INTEGER NOT NULL
);

-- A visitor's correction, kept until it is read, or for 90 days.
CREATE TABLE IF NOT EXISTS reports (
  id       TEXT PRIMARY KEY,
  event    TEXT NOT NULL,
  kind     TEXT NOT NULL,
  text     TEXT NOT NULL,
  source   TEXT NOT NULL DEFAULT '',
  received INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_received ON reports (received);

-- Device keys: only the key's SHA-256 is kept. `capabilities` and `scope` are JSON.
CREATE TABLE IF NOT EXISTS keys (
  id           TEXT PRIMARY KEY,
  hash         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  label        TEXT NOT NULL DEFAULT 'volunteer',
  capabilities TEXT NOT NULL,
  scope        TEXT NOT NULL DEFAULT '{}',
  expires      INTEGER NOT NULL,
  made         INTEGER NOT NULL,
  made_by      TEXT,
  revoked      INTEGER
);

-- Keys made before this file keep their id, so notes still join them. An owner gets every
-- capability, a qa key may write notes; both expire 400 days after they were made.
INSERT OR IGNORE INTO keys (id, hash, name, label, capabilities, scope, expires, made, made_by, revoked)
SELECT id, hash, name, 'volunteer',
  CASE role
    WHEN 'owner' THEN '["live:post","live:status","live:hide","reports:read","notes:read","notes:write","flags:device","keys:manage"]'
    ELSE '["notes:write"]'
  END,
  '{}', made + 400 * 86400000, made, NULL, revoked
FROM admin_keys;
