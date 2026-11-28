ALTER TABLE daily_model_budget_calls ADD COLUMN owner TEXT NOT NULL DEFAULT '';

-- Match old rows to recorded calls. Unmatched rows retain the empty owner.
UPDATE daily_model_budget_calls AS budget
SET owner = usage.owner
FROM model_usage_calls AS usage
WHERE usage.id = budget.id;

DROP INDEX daily_model_budget_day;
CREATE INDEX daily_model_budget_owner_day ON daily_model_budget_calls(owner, day_start);
