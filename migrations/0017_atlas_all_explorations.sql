UPDATE accounts SET history_version = history_version + 1
WHERE id IN (SELECT owner FROM conversations WHERE atlas_slot IS NULL OR atlas_turn < 0);

-- 已有落点和手动布局继续沿用。按账号给此前未落点的探索追加槽位。
WITH unplaced AS (
  SELECT c.id, c.owner, ROW_NUMBER() OVER (
    PARTITION BY c.owner ORDER BY COALESCE(o.submitted_at, c.updated_at), c.id
  ) AS position
  FROM conversations AS c
  LEFT JOIN operations AS o ON o.owner = c.owner AND o.id = c.id AND o.conversation_id = c.id
  WHERE c.atlas_slot IS NULL AND EXISTS (
    SELECT 1 FROM conversation_parts AS state
    WHERE state.conversation_id = c.id AND state.section = 'state' AND state.body LIKE '%"experiences"%'
      AND (state.body LIKE '%"revertedAtRevision":%' OR EXISTS (
        SELECT 1 FROM conversation_parts WHERE conversation_id = c.id
          AND section = 'message' AND ordinal = 0 AND chunk = 0
      ))
  )
), last_slots AS (
  SELECT owner, MAX(atlas_slot) AS slot FROM conversations WHERE atlas_slot IS NOT NULL GROUP BY owner
)
UPDATE conversations SET atlas_slot = COALESCE(last_slots.slot, -1) + unplaced.position, atlas_turn = 0
FROM unplaced LEFT JOIN last_slots ON last_slots.owner = unplaced.owner
WHERE conversations.id = unplaced.id;

-- 首条已提交消息和落点在同一次写入中保存，也适用于迁移后仍在服务的旧版本。
CREATE TRIGGER place_exploration_on_first_message
AFTER INSERT ON conversation_parts
WHEN NEW.section = 'message' AND NEW.ordinal = 0 AND NEW.chunk = 0
BEGIN
  UPDATE conversations SET atlas_slot = (
    SELECT COALESCE(MAX(placed.atlas_slot), -1) + 1 FROM conversations AS placed
    WHERE placed.owner = conversations.owner AND placed.atlas_slot IS NOT NULL
  )
  WHERE id = NEW.conversation_id AND atlas_slot IS NULL AND EXISTS (
    SELECT 1 FROM conversation_parts WHERE conversation_id = NEW.conversation_id
      AND section = 'state' AND body LIKE '%"experiences"%'
  );
END;
