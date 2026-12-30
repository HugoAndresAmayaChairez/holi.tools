-- People have no name or email here: only the fingerprint of the key they keep.
CREATE TABLE owners (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL
);

-- A row is never removed, so an address that was printed is never given to someone else.
CREATE TABLE links (
  id TEXT PRIMARY KEY,
  owner TEXT,
  -- on, paused by its owner, blocked by Holi, or gone for good
  state TEXT NOT NULL DEFAULT 'on',
  target TEXT,
  page TEXT,
  rules TEXT NOT NULL DEFAULT '{}',
  -- Name, folder and design, so the code can be drawn again on another device.
  look TEXT NOT NULL DEFAULT '{}',
  zone TEXT NOT NULL DEFAULT 'UTC',
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX links_owner ON links (owner);

-- Totals only. Nothing here points to one visit or one person.
CREATE TABLE scans (
  link TEXT NOT NULL,
  day TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (link, day, country, device)
) WITHOUT ROWID;

CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  link TEXT NOT NULL,
  why TEXT NOT NULL,
  created INTEGER NOT NULL
);
