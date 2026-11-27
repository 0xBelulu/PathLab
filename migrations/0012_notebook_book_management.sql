ALTER TABLE notebooks ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER notebook_book_changed AFTER UPDATE OF title, deleted ON notebooks
  WHEN OLD.title <> NEW.title OR OLD.deleted <> NEW.deleted
BEGIN
  DELETE FROM notebook_entries WHERE owner = NEW.owner AND notebook_id = NEW.id AND NEW.deleted = 1;
  UPDATE accounts SET notebook_version = notebook_version + 1 WHERE id = NEW.owner;
END;
