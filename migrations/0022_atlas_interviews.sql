CREATE TABLE atlas_interviews (
  owner TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0,
  rounds INTEGER NOT NULL DEFAULT 0,
  phase TEXT NOT NULL DEFAULT 'interview',
  recommendations TEXT NOT NULL DEFAULT '[]',
  claim_token TEXT,
  claim_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE atlas_interview_turns (
  owner TEXT NOT NULL REFERENCES atlas_interviews(owner) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  operation_id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (owner, revision),
  UNIQUE (owner, operation_id)
);
