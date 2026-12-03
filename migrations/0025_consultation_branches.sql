CREATE TABLE consultation_branches (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  session_branch_id TEXT NOT NULL,
  head_id TEXT,
  position INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, branch_id, card_id, session_branch_id)
);

INSERT INTO consultation_branches (conversation_id, branch_id, card_id, session_branch_id, head_id, position)
SELECT conversation_id, branch_id, card_id, session_branch_id, operation_id, seq
FROM consultation_turns WHERE seq IN (
  SELECT MAX(seq) FROM consultation_turns WHERE body IS NOT NULL
  GROUP BY conversation_id, branch_id, card_id, session_branch_id
);

CREATE TRIGGER consultation_select_completed_turn
AFTER UPDATE OF body ON consultation_turns
WHEN OLD.body IS NULL AND NEW.body IS NOT NULL
BEGIN
  INSERT INTO consultation_branches (conversation_id, branch_id, card_id, session_branch_id, head_id, position)
  VALUES (NEW.conversation_id, NEW.branch_id, NEW.card_id, NEW.session_branch_id, NEW.operation_id,
    (SELECT COALESCE(MAX(position), 0) + 1 FROM consultation_branches
      WHERE conversation_id = NEW.conversation_id AND branch_id = NEW.branch_id AND card_id = NEW.card_id))
  ON CONFLICT (conversation_id, branch_id, card_id, session_branch_id) DO UPDATE
    SET head_id = excluded.head_id, position = excluded.position;
END;
