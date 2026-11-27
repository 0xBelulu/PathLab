ALTER TABLE accounts ADD COLUMN notebook_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE notebook_entries (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  source_key TEXT,
  entry TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id),
  UNIQUE (owner, source_key)
);

CREATE INDEX notebook_entries_recent ON notebook_entries(owner, created_at DESC, id DESC) WHERE entry IS NOT NULL;

CREATE TRIGGER notebook_entry_added AFTER INSERT ON notebook_entries BEGIN
  UPDATE accounts SET notebook_version = notebook_version + 1 WHERE id = NEW.owner;
END;

CREATE TRIGGER notebook_entry_removed AFTER UPDATE OF entry ON notebook_entries BEGIN
  UPDATE accounts SET notebook_version = notebook_version + 1 WHERE id = NEW.owner;
END;
