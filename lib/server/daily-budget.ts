import { quotaBusy, quotaExhausted, type DailyQuota } from "@/lib/daily-quota";
import { costUnitsPerYuan } from "@/lib/model-usage";
import { serverEnvironment, setting } from "./environment";
import { ApiError } from "./http";

export const dayMs = 86_400_000;
const beijingOffsetMs = 8 * 3_600_000;
const callHold = costUnitsPerYuan / 10;
const pendingMs = 120_000;

export function beijingDayStart(at: number) {
  return Math.floor((at + beijingOffsetMs) / dayMs) * dayMs - beijingOffsetMs;
}

function budgetUnits() {
  const value = setting(serverEnvironment(), "DAILY_MODEL_BUDGET_CNY") ?? "3";
  const units = Math.round(Number(value) * costUnitsPerYuan);
  if (!/^\d+(?:\.\d{1,8})?$/.test(value) || !Number.isSafeInteger(units) || units < 1) {
    throw new ApiError(503, "quota_unavailable", "暂时无法确认今日额度，请稍后重试。");
  }
  return units;
}

export async function dailyQuota(owner: string, now = Date.now()): Promise<DailyQuota> {
  const cap = budgetUnits();
  const start = beijingDayStart(now);
  const row = await serverEnvironment().DB.prepare(`SELECT COALESCE(SUM(units), 0) AS reserved,
    COALESCE(SUM(CASE WHEN pending_until <= ? THEN units ELSE 0 END), 0) AS spent
    FROM daily_model_budget_calls WHERE owner = ? AND day_start = ?`)
    .bind(now, owner, start).first<{ reserved: number; spent: number }>();
  if (!row) throw new Error("Daily model budget query returned no row");
  const remaining = Math.max(0, cap - row.reserved);
  return {
    remainingPercent: remaining > 0 ? Math.max(1, Math.floor(remaining / cap * 100)) : 0,
    resetAt: start + dayMs,
    status: remaining > 0 ? "available" : row.spent < cap ? "busy" : "exhausted",
  };
}

function assertAvailable(quota: DailyQuota, now: number) {
  if (quota.status === "exhausted") {
    throw new ApiError(429, "daily_quota_exhausted", quotaExhausted, Math.max(1, Math.ceil((quota.resetAt - now) / 1_000)));
  }
  if (quota.status === "busy") throw new ApiError(429, "daily_quota_busy", quotaBusy, 5);
}

export async function requireDailyBudget(owner: string, now = Date.now()) {
  assertAvailable(await dailyQuota(owner, now), now);
}

export async function holdModelBudget(owner: string, id: string, requestedAt: number, requiredUnits?: number) {
  const start = beijingDayStart(requestedAt);
  const { DB } = serverEnvironment();
  const cap = budgetUnits();
  // Admission and the hold share one SQLite write, including across Workers isolates.
  try {
    const result = await DB.prepare(`INSERT INTO daily_model_budget_calls (id, owner, day_start, units, pending_until)
      SELECT ?, ?, ?, MIN(?, ? - COALESCE(SUM(units), 0)), ?
      FROM daily_model_budget_calls WHERE owner = ? AND day_start = ?
      HAVING COALESCE(SUM(units), 0) <= ?`)
      .bind(id, owner, start, requiredUnits ?? callHold, cap, requestedAt + pendingMs, owner, start, cap - (requiredUnits ?? 1)).run();
    if (result.meta.changes) return;
    // A concurrent completion can free space after the write was declined. The caller can retry shortly.
    assertAvailable(await dailyQuota(owner, requestedAt), requestedAt);
    throw new ApiError(429, "daily_quota_busy", quotaBusy, 5);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, "quota_unavailable", "暂时无法确认今日额度，请稍后重试。");
  }
}

export function settleModelBudgetStatement(id: string, units?: number) {
  return serverEnvironment().DB.prepare(`UPDATE daily_model_budget_calls
    SET units = COALESCE(?, units), pending_until = 0 WHERE id = ?`).bind(units ?? null, id);
}

export async function settleModelBudget(id: string, units?: number) {
  const statement = settleModelBudgetStatement(id, units);
  try {
    await statement.run();
  } catch {
    await statement.run();
  }
}
