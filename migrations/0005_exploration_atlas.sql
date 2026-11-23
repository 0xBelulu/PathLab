ALTER TABLE conversations ADD COLUMN atlas_slot INTEGER;

WITH placements AS (
  SELECT c.id, ROW_NUMBER() OVER (
    PARTITION BY c.owner ORDER BY COALESCE(o.submitted_at, c.updated_at), c.id
  ) - 1 AS slot
  FROM conversations AS c
  JOIN conversation_parts AS question
    ON question.conversation_id = c.id AND question.section = 'message'
      AND question.ordinal = 0 AND question.chunk = 0
  LEFT JOIN operations AS o ON o.owner = c.owner AND o.id = c.id AND o.conversation_id = c.id
  WHERE EXISTS (
    SELECT 1 FROM conversation_parts WHERE conversation_id = c.id
      AND section = 'state' AND body LIKE '%"experiences"%'
  )
)
UPDATE conversations SET atlas_slot = placements.slot
FROM placements WHERE conversations.id = placements.id;

CREATE UNIQUE INDEX conversations_atlas_slot ON conversations(owner, atlas_slot) WHERE atlas_slot IS NOT NULL;
