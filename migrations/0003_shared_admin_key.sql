DROP TRIGGER accounts_record_review;
ALTER TABLE account_reviews RENAME TO legacy_account_reviews;

CREATE TABLE account_reviews (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  actor TEXT NOT NULL,
  status TEXT NOT NULL,
  reviewed_at INTEGER NOT NULL
);
INSERT INTO account_reviews (account_id, actor, status, reviewed_at)
SELECT review.account_id, COALESCE(admin.username, admin.name), review.status, review.reviewed_at
FROM legacy_account_reviews AS review JOIN accounts AS admin ON admin.id = review.admin_id;
DROP TABLE legacy_account_reviews;

ALTER TABLE accounts ADD COLUMN status_changed_by_label TEXT;
UPDATE accounts SET status_changed_by_label = (
  SELECT COALESCE(admin.username, admin.name) FROM accounts AS admin WHERE admin.id = accounts.status_changed_by
) WHERE status_changed_by IS NOT NULL;
ALTER TABLE accounts DROP COLUMN status_changed_by;
ALTER TABLE accounts DROP COLUMN role;

CREATE TRIGGER accounts_record_review AFTER UPDATE OF status ON accounts
WHEN OLD.status <> NEW.status AND NEW.status_changed_by_label IS NOT NULL
BEGIN
  INSERT INTO account_reviews (account_id, actor, status, reviewed_at)
  VALUES (NEW.id, NEW.status_changed_by_label, NEW.status, NEW.status_changed_at);
END;
