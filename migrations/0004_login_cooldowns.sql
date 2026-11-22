CREATE TABLE login_cooldowns (
  username TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  retry_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempt_id TEXT
);
CREATE INDEX login_cooldowns_expiry ON login_cooldowns(expires_at);
