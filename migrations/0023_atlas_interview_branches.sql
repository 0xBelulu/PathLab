ALTER TABLE atlas_interviews ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'original';

CREATE TABLE atlas_interview_branches (
  owner TEXT NOT NULL REFERENCES atlas_interviews(owner) ON DELETE CASCADE,
  id TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id)
);

CREATE TABLE atlas_interview_branch_turns (
  owner TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  operation_id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (owner, branch_id, revision),
  FOREIGN KEY (owner, branch_id) REFERENCES atlas_interview_branches(owner, id) ON DELETE CASCADE
);
