CREATE TABLE local_workspace_backups (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  digest TEXT NOT NULL,
  commit_id TEXT NOT NULL,
  PRIMARY KEY (owner, id)
);

CREATE TABLE local_workspace_backup_parts (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  offset INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (owner, id, offset),
  FOREIGN KEY (owner, id) REFERENCES local_workspace_backups(owner, id) ON DELETE CASCADE
);
