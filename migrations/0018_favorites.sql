DROP TRIGGER account_default_notebook;
DROP TABLE notebook_entries;
DROP TABLE notebooks;
ALTER TABLE accounts DROP COLUMN notebook_version;

ALTER TABLE accounts ADD COLUMN favorites_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE favorites (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  source_key TEXT,
  entry TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id),
  UNIQUE (owner, source_key)
);

CREATE INDEX favorites_recent ON favorites(owner, created_at DESC, id DESC) WHERE entry IS NOT NULL;

CREATE TRIGGER favorite_added AFTER INSERT ON favorites BEGIN
  UPDATE accounts SET favorites_version = favorites_version + 1 WHERE id = NEW.owner;
END;

CREATE TRIGGER favorite_removed AFTER UPDATE OF entry ON favorites BEGIN
  UPDATE accounts SET favorites_version = favorites_version + 1 WHERE id = NEW.owner;
END;
