CREATE TABLE probe_diagnostics (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  owner TEXT,
  conversation_id TEXT,
  run_id TEXT,
  http_status INTEGER,
  elapsed_ms INTEGER,
  since_last_ms INTEGER,
  d1_queries INTEGER,
  ray_id TEXT
);
CREATE INDEX probe_diagnostics_created ON probe_diagnostics(created_at DESC);
