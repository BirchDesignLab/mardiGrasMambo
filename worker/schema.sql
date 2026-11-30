-- Apply once to the D1 database: wrangler d1 execute <database name> --remote --file worker/schema.sql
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
