import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expectedSchema } from "../scripts/deploy/schema-diff.mjs";

const init = readFileSync(new URL("../worker/migrations/0001_init.sql", import.meta.url), "utf8");

test("expectedSchema reads every table, column and index of the first migration", () => {
  assert.deepEqual(expectedSchema([init]), {
    tables: {
      sightings: ["parade", "kind", "miles", "at"],
      parking: ["lat", "lon", "state", "at"],
      admin_keys: ["id", "hash", "name", "role", "made", "revoked"],
      notes: ["id", "key_id", "kind", "parade", "region", "at", "received", "lat", "lon", "acc", "text", "fields", "status", "photo"],
      note_photos: ["note_id", "type", "bytes"],
    },
    indexes: {
      sightings_parade_at: { table: "sightings", columns: ["parade", "at"] },
      sightings_at: { table: "sightings", columns: ["at"] },
      parking_at: { table: "parking", columns: ["at"] },
      notes_received: { table: "notes", columns: ["received"] },
    },
  });
});

test("expectedSchema adds later files in order: tables, added columns, indexes; skips comments, constraints and data", () => {
  const later = [
    "-- a comment; with a semicolon and CREATE TABLE words",
    "CREATE TABLE IF NOT EXISTS \"pins\" (",
    "  a TEXT NOT NULL DEFAULT 'x, y',",
    "  `b` INTEGER CHECK (b IN (1, 2)),",
    "  PRIMARY KEY (a, b),",
    "  UNIQUE (b),",
    "  CONSTRAINT c CHECK (a <> ''),",
    "  FOREIGN KEY (a) REFERENCES notes (id)",
    ");",
    "create unique index if not exists pins_b on pins (b DESC, a COLLATE NOCASE);",
    "ALTER TABLE notes ADD COLUMN check_only TEXT;",
    "ALTER TABLE pins ADD c REAL;",
    "INSERT INTO pins (a, b) VALUES ('q', 1);",
  ].join("\n");
  const s = expectedSchema([init, later]);
  assert.deepEqual(s.tables.pins, ["a", "b", "c"]);
  assert.deepEqual(s.tables.notes.at(-1), "check_only");
  assert.deepEqual(s.indexes.pins_b, { table: "pins", columns: ["b", "a"] });
  assert.equal(Object.keys(s.tables).length, 6);
});

test("expectedSchema refuses schema statements it cannot read", () => {
  for (const sql of ["CREATE VIEW v AS SELECT 1;", "CREATE TRIGGER t AFTER INSERT ON notes BEGIN SELECT 1; END;", "ALTER TABLE notes RENAME TO n;", "ALTER TABLE gone ADD COLUMN x TEXT;"]) {
    assert.throws(() => expectedSchema([init, sql]), /cannot read/, sql);
  }
});
