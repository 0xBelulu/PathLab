ALTER TABLE accounts DROP COLUMN key_hash;
ALTER TABLE accounts RENAME COLUMN key_version TO session_version;
ALTER TABLE accounts DROP COLUMN disabled;
ALTER TABLE accounts ADD COLUMN username TEXT;
ALTER TABLE accounts ADD COLUMN password_hash TEXT;
ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin'));
ALTER TABLE accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'disabled' CHECK (status IN ('pending', 'active', 'rejected', 'disabled'));
ALTER TABLE accounts ADD COLUMN created_at INTEGER;
ALTER TABLE accounts ADD COLUMN status_changed_at INTEGER;
ALTER TABLE accounts ADD COLUMN status_changed_by TEXT REFERENCES accounts(id);
CREATE UNIQUE INDEX accounts_username ON accounts(username);

CREATE TABLE account_reviews (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  admin_id TEXT NOT NULL REFERENCES accounts(id),
  status TEXT NOT NULL,
  reviewed_at INTEGER NOT NULL
);
CREATE TRIGGER accounts_record_review AFTER UPDATE OF status ON accounts
WHEN OLD.status <> NEW.status AND NEW.status_changed_by IS NOT NULL
BEGIN
  INSERT INTO account_reviews (account_id, admin_id, status, reviewed_at)
  VALUES (NEW.id, NEW.status_changed_by, NEW.status, NEW.status_changed_at);
END;

CREATE TABLE auth_rate_limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_rate_expiry ON auth_rate_limits(expires_at);

ALTER TABLE operations ADD COLUMN submitted_at INTEGER;
CREATE INDEX operations_usage ON operations(submitted_at) WHERE submitted_at IS NOT NULL;

CREATE TABLE model_usage_calls (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES accounts(id),
  requested_at INTEGER NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cached_tokens INTEGER,
  uncached_tokens INTEGER,
  cost_units INTEGER
);
CREATE INDEX model_usage_date ON model_usage_calls(requested_at);

CREATE TABLE usage_tracking (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at INTEGER NOT NULL
);
INSERT INTO usage_tracking (id, started_at) VALUES (1, unixepoch() * 1000);
