CREATE TABLE notebooks (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id)
);

INSERT INTO notebooks (owner, id, title, created_at)
  SELECT id, 'default', '随手记', 0 FROM accounts;

CREATE TRIGGER account_default_notebook AFTER INSERT ON accounts BEGIN
  INSERT INTO notebooks (owner, id, title, created_at) VALUES (NEW.id, 'default', '随手记', 0);
END;

CREATE TRIGGER notebook_book_added AFTER INSERT ON notebooks WHEN NEW.id <> 'default' BEGIN
  UPDATE accounts SET notebook_version = notebook_version + 1 WHERE id = NEW.owner;
END;

CREATE TABLE notebook_entries_by_book (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  notebook_id TEXT NOT NULL DEFAULT 'default',
  source_key TEXT,
  entry TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id),
  UNIQUE (owner, notebook_id, source_key),
  FOREIGN KEY (owner, notebook_id) REFERENCES notebooks(owner, id) ON DELETE CASCADE
);

INSERT INTO notebook_entries_by_book (owner, id, source_key, entry, created_at)
  SELECT owner, id, source_key, entry, created_at FROM notebook_entries;

DROP TABLE notebook_entries;
ALTER TABLE notebook_entries_by_book RENAME TO notebook_entries;

CREATE INDEX notebook_entries_recent ON notebook_entries(owner, created_at DESC, id DESC) WHERE entry IS NOT NULL;

CREATE TRIGGER notebook_entry_added AFTER INSERT ON notebook_entries BEGIN
  UPDATE accounts SET notebook_version = notebook_version + 1 WHERE id = NEW.owner;
END;

CREATE TRIGGER notebook_entry_removed AFTER UPDATE OF entry ON notebook_entries BEGIN
  UPDATE accounts SET notebook_version = notebook_version + 1 WHERE id = NEW.owner;
END;
