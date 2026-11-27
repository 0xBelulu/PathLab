WITH ranked AS MATERIALIZED (
  SELECT owner, id, notebook_id, ROW_NUMBER() OVER (
    PARTITION BY owner, notebook_id ORDER BY created_at DESC, id DESC
  ) - 1 AS slot,
    CASE
      WHEN json_extract(entry, '$.kind') = 'card' THEN 192
      WHEN instr(json_extract(entry, '$.text'), char(10)) OR instr(json_extract(entry, '$.text'), char(13)) THEN 182
      WHEN length(json_extract(entry, '$.text')) <= 12 THEN 32
      WHEN length(json_extract(entry, '$.text')) <= 36 THEN 84
      ELSE 182
    END + 14 AS height
  FROM notebook_entries
  WHERE entry IS NOT NULL
), positioned AS MATERIALIZED (
  SELECT owner, id, 24 + slot % 2 * 260 AS x,
    24 + COALESCE(SUM(height) OVER (
      PARTITION BY owner, notebook_id, slot % 2 ORDER BY slot ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ), 0) AS y
  FROM ranked
)
UPDATE notebook_entries AS note
SET entry = json_set(note.entry, '$.placement', json_object('x', positioned.x, 'y', positioned.y))
FROM positioned
WHERE note.owner = positioned.owner AND note.id = positioned.id
  AND json_extract(note.entry, '$.placement') IS NULL;
