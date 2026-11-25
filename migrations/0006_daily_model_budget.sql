CREATE TABLE daily_model_budget_calls (
  id TEXT PRIMARY KEY,
  day_start INTEGER NOT NULL,
  units INTEGER NOT NULL CHECK (units >= 0),
  pending_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX daily_model_budget_day ON daily_model_budget_calls(day_start);

-- Carry today's known spend forward. The budget survives account and conversation deletion.
WITH today AS (
  SELECT ((unixepoch() + 28800) / 86400 * 86400 - 28800) * 1000 AS start
)
INSERT INTO daily_model_budget_calls (id, day_start, units)
SELECT 'before-budget', today.start, SUM(cost_units)
FROM today JOIN model_usage_calls ON requested_at >= today.start AND requested_at < today.start + 86400000
WHERE cost_units IS NOT NULL
GROUP BY today.start;
