CREATE TABLE exploration_shares (
  token TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (conversation_id, revision)
);

CREATE TABLE exploration_share_parts (
  token TEXT NOT NULL REFERENCES exploration_shares(token) ON DELETE CASCADE,
  chunk INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (token, chunk)
);
