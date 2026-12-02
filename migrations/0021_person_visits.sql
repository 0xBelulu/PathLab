CREATE TABLE person_visits (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  person_key TEXT NOT NULL,
  card_id TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (owner, conversation_id, person_key)
);

CREATE INDEX person_visits_recent ON person_visits(owner, viewed_at DESC);
CREATE INDEX person_visits_conversation ON person_visits(conversation_id);
