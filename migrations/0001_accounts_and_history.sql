CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  disabled INTEGER NOT NULL DEFAULT 0,
  history_version INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  waiting INTEGER NOT NULL DEFAULT 0,
  active_run TEXT,
  lease_until INTEGER,
  commit_id TEXT
);
CREATE INDEX conversations_owner ON conversations(owner, updated_at DESC);

CREATE TABLE conversation_parts (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  section TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  chunk INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (conversation_id, section, ordinal, chunk)
);

CREATE TABLE operations (
  owner TEXT NOT NULL REFERENCES accounts(id),
  id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  PRIMARY KEY (owner, id)
);
