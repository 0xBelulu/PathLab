ALTER TABLE favorites ADD COLUMN canonical_id TEXT;

DROP TRIGGER favorite_added;
CREATE TRIGGER favorite_added AFTER INSERT ON favorites WHEN NEW.entry IS NOT NULL BEGIN
  UPDATE accounts SET favorites_version = favorites_version + 1 WHERE id = NEW.owner;
END;
