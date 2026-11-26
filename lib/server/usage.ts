import type { UsageCounts, UsageDashboard, UsageRange } from "@/lib/account";
import type { ModelCost, ModelUsage } from "@/lib/model-usage";
import { beijingDayStart, dayMs } from "./daily-budget";
import { environment, serverEnvironment, type Database } from "./environment";

export function recordModelUsageStatement(db: Database, owner: string, id: string, model: string, requestedAt: number,
  usage?: ModelUsage, cost?: ModelCost) {
  return db.prepare(`INSERT INTO model_usage_calls
    (id, owner, requested_at, model, input_tokens, output_tokens, cached_tokens, uncached_tokens, cost_units)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
    .bind(id, owner, requestedAt, model, usage?.input ?? null, usage?.output ?? null,
      usage?.hit ?? null, usage?.miss ?? null, cost?.units ?? null);
}

export async function recordModelUsage(owner: string, id: string, model: string, requestedAt: number,
  usage?: ModelUsage, cost?: ModelCost) {
  const db = environment.getStore()?.DB;
  if (!db) return;
  try {
    await recordModelUsageStatement(db, owner, id, model, requestedAt, usage, cost).run();
  } catch {
    console.error("could not record model usage", id);
  }
}

const rangeDays: Record<UsageRange, number> = { today: 1, "7d": 7, "30d": 30 };

export async function usageDashboard(range: UsageRange): Promise<UsageDashboard> {
  const { DB } = serverEnvironment();
  const midnight = beijingDayStart(Date.now());
  const start = midnight - (rangeDays[range] - 1) * dayMs;
  const [tracking, { results: accounts }] = await Promise.all([
    DB.prepare("SELECT started_at AS startedAt FROM usage_tracking WHERE id = 1").first<{ startedAt: number }>(),
    DB.prepare(`WITH activity AS (
      SELECT owner, COUNT(DISTINCT conversation_id) AS conversations, COUNT(*) AS questions
      FROM operations WHERE submitted_at >= ? GROUP BY owner
    ), models AS (
      SELECT owner, COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
        SUM(cost_units) AS cost, COUNT(*) - COUNT(cost_units) AS unpriced
      FROM model_usage_calls WHERE requested_at >= ? GROUP BY owner
    )
    SELECT a.id, a.username, a.name, COALESCE(activity.conversations, 0) AS conversations,
      COALESCE(activity.questions, 0) AS questions, COALESCE(models.calls, 0) AS calls,
      COALESCE(models.input, 0) AS input, COALESCE(models.output, 0) AS output,
      COALESCE(models.cost, 0) AS cost, COALESCE(models.unpriced, 0) AS unpriced
    FROM accounts a LEFT JOIN activity ON activity.owner = a.id LEFT JOIN models ON models.owner = a.id
    WHERE activity.owner IS NOT NULL OR models.owner IS NOT NULL
    ORDER BY cost DESC, calls DESC, a.username`).bind(start, start).all<UsageDashboard["accounts"][number]>(),
  ]);
  const counts: UsageCounts = { conversations: 0, questions: 0, calls: 0, input: 0, output: 0, cost: 0, unpriced: 0 };
  for (const account of accounts) {
    for (const key of Object.keys(counts) as (keyof UsageCounts)[]) counts[key] += account[key];
  }
  if (!tracking) throw new Error("Usage tracking has not been initialized");
  return { startedAt: tracking.startedAt, totals: { ...counts, activeAccounts: accounts.length }, accounts };
}
