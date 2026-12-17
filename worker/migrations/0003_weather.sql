CREATE TABLE IF NOT EXISTS forecast_points (
  corner TEXT PRIMARY KEY,
  cell TEXT NOT NULL,
  forecast_url TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  last_checked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS forecasts (
  o TEXT PRIMARY KEY,
  region TEXT NOT NULL,
  date TEXT NOT NULL,
  period TEXT NOT NULL,
  time_word TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS forecasts_day ON forecasts (date, region);
