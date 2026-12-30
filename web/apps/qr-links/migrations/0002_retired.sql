-- Fingerprints of keys that were changed or joined into another one. They never work again.
CREATE TABLE retired (
  key_hash TEXT PRIMARY KEY,
  at INTEGER NOT NULL
) WITHOUT ROWID;
