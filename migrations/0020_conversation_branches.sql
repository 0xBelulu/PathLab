ALTER TABLE conversations ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'original';

CREATE TABLE conversation_branches (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  atlas_turn INTEGER NOT NULL,
  active_run TEXT,
  lease_until INTEGER,
  viewed_at INTEGER NOT NULL,
  turn_keys TEXT NOT NULL,
  PRIMARY KEY (conversation_id, id)
);

CREATE TABLE conversation_branch_parts (
  conversation_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  section TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  chunk INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (conversation_id, branch_id, section, ordinal, chunk),
  FOREIGN KEY (conversation_id, branch_id) REFERENCES conversation_branches(conversation_id, id) ON DELETE CASCADE
);
