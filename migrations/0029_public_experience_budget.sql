ALTER TABLE daily_model_budget_calls ADD COLUMN public_pool INTEGER NOT NULL DEFAULT 0;

UPDATE daily_model_budget_calls
SET public_pool = 1
WHERE owner IN (SELECT id FROM accounts WHERE zhihu_subject IS NOT NULL);

CREATE INDEX daily_model_budget_public_pending ON daily_model_budget_calls(day_start, pending_until)
WHERE public_pool = 1 AND pending_until > 0;

CREATE TABLE public_model_days (
  day_start INTEGER PRIMARY KEY,
  units INTEGER NOT NULL
);

INSERT INTO public_model_days (day_start, units)
SELECT day_start, SUM(units) FROM daily_model_budget_calls WHERE public_pool = 1 GROUP BY day_start;

CREATE TRIGGER daily_model_budget_public_insert AFTER INSERT ON daily_model_budget_calls WHEN NEW.public_pool = 1
BEGIN
  INSERT INTO public_model_days (day_start, units) VALUES (NEW.day_start, NEW.units)
  ON CONFLICT(day_start) DO UPDATE SET units = units + NEW.units;
END;

CREATE TRIGGER daily_model_budget_public_update AFTER UPDATE OF units, day_start, public_pool ON daily_model_budget_calls
WHEN OLD.public_pool = 1 OR NEW.public_pool = 1
BEGIN
  UPDATE public_model_days SET units = units - OLD.units WHERE day_start = OLD.day_start AND OLD.public_pool = 1;
  INSERT INTO public_model_days (day_start, units) SELECT NEW.day_start, NEW.units WHERE NEW.public_pool = 1
  ON CONFLICT(day_start) DO UPDATE SET units = units + NEW.units;
END;

CREATE TRIGGER daily_model_budget_public_delete AFTER DELETE ON daily_model_budget_calls WHEN OLD.public_pool = 1
BEGIN
  UPDATE public_model_days SET units = units - OLD.units WHERE day_start = OLD.day_start;
END;

CREATE TABLE public_search_days (
  day_start INTEGER PRIMARY KEY,
  requests INTEGER NOT NULL
);
