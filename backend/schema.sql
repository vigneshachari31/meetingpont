-- One row per meetup.
CREATE TABLE IF NOT EXISTS rooms (
  code         TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  meet_date    TEXT NOT NULL,
  meet_time    TEXT NOT NULL,
  purpose      TEXT NOT NULL,
  hours        REAL NOT NULL,
  spend        REAL NOT NULL CHECK (spend >= 0),
  rank_mode    TEXT NOT NULL,
  w_longest    REAL NOT NULL,
  w_average    REAL NOT NULL,
  w_fare       REAL NOT NULL,
  w_comfort    REAL NOT NULL,
  w_uneven     REAL NOT NULL DEFAULT 0,
  final_area   TEXT,                 -- empty until the organiser decides
  final_venue  INTEGER,
  version      INTEGER NOT NULL,     -- goes up on every change; drives live updates
  updated_at   INTEGER NOT NULL
) STRICT;

-- One row per person in a room. Deleting a room deletes its people.
CREATE TABLE IF NOT EXISTS people (
  id           TEXT PRIMARY KEY,
  room_code    TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL,        -- the token itself is never stored
  is_organiser INTEGER NOT NULL CHECK (is_organiser IN (0, 1)),
  name         TEXT NOT NULL COLLATE NOCASE,
  color        TEXT NOT NULL,
  place        TEXT NOT NULL,
  lat          REAL,                 -- empty until they add a start; rounded to about 100 m
  lon          REAL,
  hide_start   INTEGER NOT NULL CHECK (hide_start IN (0, 1)),
  use_rail     INTEGER NOT NULL,
  use_metro    INTEGER NOT NULL,
  use_hire     INTEGER NOT NULL,
  use_car      INTEGER NOT NULL,
  use_bike     INTEGER NOT NULL,
  max_time     REAL NOT NULL,
  budget       REAL NOT NULL,
  max_walk     REAL NOT NULL,
  max_changes  REAL NOT NULL,
  UNIQUE (room_code, name)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_organiser ON people(room_code) WHERE is_organiser = 1;

-- One vote per person, for an area or a place inside it.
CREATE TABLE IF NOT EXISTS votes (
  person_id    TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  area         TEXT NOT NULL,
  venue        INTEGER
) STRICT;

-- Optional accounts, by email and password or by Google. Only a slow one-way hash of a password is kept.
CREATE TABLE IF NOT EXISTS users (
  id           TEXT PRIMARY KEY,
  google_id    TEXT UNIQUE,          -- empty for email accounts
  password     TEXT,                 -- salt and scrypt hash; empty for Google accounts
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,        -- shown to the person themself only
  settings     TEXT NOT NULL,        -- JSON: usual transport and limits
  created_at   INTEGER NOT NULL,
  seen_at      INTEGER NOT NULL,
  CHECK (google_id IS NOT NULL OR password IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_email ON users(email) WHERE password IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,     -- the token itself is never stored
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS session_user ON sessions(user_id);

-- Which person in a room belongs to which account. Goes when either one goes.
CREATE TABLE IF NOT EXISTS links (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_code    TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  person_id    TEXT NOT NULL UNIQUE REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, room_code)
) STRICT;

-- What stays in "My plans" after a room is deleted: no other people, no starting points.
CREATE TABLE IF NOT EXISTS history (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_code    TEXT NOT NULL,
  title        TEXT NOT NULL,
  meet_date    TEXT NOT NULL,
  meet_time    TEXT NOT NULL,
  place        TEXT,                 -- empty if the group never decided
  organiser    INTEGER NOT NULL,
  PRIMARY KEY (user_id, room_code)
) STRICT;

-- Plans someone made alone and confirmed. people: JSON with each name, leaving time, minutes, fare and directions. Never a start.
CREATE TABLE IF NOT EXISTS plans (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meet_date    TEXT NOT NULL,
  meet_time    TEXT NOT NULL,
  area         TEXT NOT NULL,
  venue        INTEGER,
  people       TEXT NOT NULL,
  created_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS plan_user ON plans(user_id);

-- Saved places (friend = 0) and the usual group (friend = 1). Starts are rounded to about 100 m.
CREATE TABLE IF NOT EXISTS saved (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend       INTEGER NOT NULL CHECK (friend IN (0, 1)),
  name         TEXT NOT NULL,
  place        TEXT NOT NULL,
  lat          REAL NOT NULL,
  lon          REAL NOT NULL,
  position     INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend, position)
) STRICT;
