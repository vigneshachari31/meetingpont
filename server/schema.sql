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
  lat          REAL,                 -- empty until they add a start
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
