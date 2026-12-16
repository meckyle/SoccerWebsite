-- Session settings: a single row.
CREATE TABLE settings (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  title      TEXT    NOT NULL DEFAULT 'Tonight''s Match',
  date       TEXT    NOT NULL DEFAULT '',
  time       TEXT    NOT NULL DEFAULT '19:00',
  location   TEXT    NOT NULL DEFAULT 'Main Pitch',
  notes      TEXT    NOT NULL DEFAULT '',
  capacity   INTEGER NOT NULL DEFAULT 21,
  open       INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT INTO settings (id) VALUES (1);

-- Everyone who signed up, in sign-up order. The first `capacity` rows (by seq)
-- are on the team sheet; the rest are on the bench. Status is derived, so
-- removals and capacity changes promote/demote automatically.
CREATE TABLE players (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  id         TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL,
  name_key   TEXT    NOT NULL UNIQUE,
  token_hash TEXT    NOT NULL,
  joined_at  INTEGER NOT NULL
);

-- Failed organizer PIN attempts, for lockout.
CREATE TABLE pin_attempts (
  ip           TEXT    PRIMARY KEY,
  failures     INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
