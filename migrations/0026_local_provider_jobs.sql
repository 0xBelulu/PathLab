CREATE TABLE local_provider_jobs (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('model', 'search')),
  fingerprint TEXT NOT NULL,
  input TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  error TEXT,
  PRIMARY KEY (owner, id)
);

CREATE INDEX local_provider_jobs_window ON local_provider_jobs(owner, kind, created_at);
CREATE INDEX local_provider_jobs_expiry ON local_provider_jobs(created_at);

CREATE TABLE local_provider_results (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  offset INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (owner, id, offset),
  FOREIGN KEY (owner, id) REFERENCES local_provider_jobs(owner, id) ON DELETE CASCADE
);
