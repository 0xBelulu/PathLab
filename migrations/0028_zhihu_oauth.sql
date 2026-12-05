ALTER TABLE accounts ADD COLUMN zhihu_subject TEXT;
CREATE UNIQUE INDEX accounts_zhihu_subject ON accounts(zhihu_subject);

CREATE TABLE zhihu_oauth_attempts (
  fingerprint TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX zhihu_oauth_expiry ON zhihu_oauth_attempts(expires_at);
