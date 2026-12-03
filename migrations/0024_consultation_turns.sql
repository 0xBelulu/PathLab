CREATE TABLE consultation_turns (
  seq INTEGER PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  session_branch_id TEXT NOT NULL,
  previous_id TEXT,
  submitted_at INTEGER NOT NULL,
  request_hash TEXT NOT NULL,
  claim_until INTEGER NOT NULL,
  body TEXT,
  UNIQUE (conversation_id, branch_id, card_id, operation_id)
);

CREATE INDEX consultation_turns_archive
  ON consultation_turns(conversation_id, branch_id, card_id, seq DESC)
  WHERE body IS NOT NULL;
