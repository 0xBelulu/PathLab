import { publicSearchExhausted, quotaBusy, quotaExhausted, sharedQuotaBusy, sharedQuotaExhausted,
  type DailyQuota, type QuotaMeter } from "@/lib/daily-quota";
import { costUnitsPerYuan } from "@/lib/model-usage";
import { serverEnvironment, setting } from "./environment";
import { ApiError } from "./http";

export const dayMs = 86_400_000;
const beijingOffsetMs = 8 * 3_600_000;
const callHold = costUnitsPerYuan / 10;
const pendingMs = 120_000;
const accountQuery = "SELECT EXISTS (SELECT 1 FROM accounts WHERE id = ? AND zhihu_subject IS NOT NULL) AS public_account";

export function beijingDayStart(at: number) {
  return Math.floor((at + beijingOffsetMs) / dayMs) * dayMs - beijingOffsetMs;
}

function budgetUnits(key: string, fallback: string) {
  const value = setting(serverEnvironment(), key) ?? fallback;
  const units = Math.round(Number(value) * costUnitsPerYuan);
  return /^\d+(?:\.\d{1,8})?$/.test(value) && Number.isSafeInteger(units) && units > 0 ? units : 0;
}

function quotaUnavailable() {
  return new ApiError(503, "quota_unavailable", "暂时无法确认今日额度，请稍后重试。");
}

function meter(cap: number, reserved: number, spent: number): QuotaMeter {
  if (!cap) throw quotaUnavailable();
  const remaining = Math.max(0, cap - reserved);
  return {
    remainingPercent: remaining > 0 ? Math.max(1, Math.floor(remaining / cap * 100)) : 0,
    status: remaining > 0 ? "available" : spent < cap ? "busy" : "exhausted",
  };
}

function searchCap() {
  const value = setting(serverEnvironment(), "PUBLIC_DAILY_ZHIHU_SEARCH_LIMIT") ?? "3000";
  const cap = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(cap) || cap < 1) throw quotaUnavailable();
  return cap;
}

function retryAfterReset(resetAt: number, now: number) {
  return Math.max(1, Math.ceil((resetAt - now) / 1_000));
}

function searchLimitError(resetAt: number, now: number) {
  return new ApiError(429, "daily_quota_search_exhausted", publicSearchExhausted, retryAfterReset(resetAt, now));
}

export async function recordPublicSearch(now = Date.now()) {
  const day = beijingDayStart(now);
  const { DB } = serverEnvironment();
  const result = await DB.prepare(`INSERT INTO public_search_days (day_start, requests) VALUES (?, 1)
    ON CONFLICT(day_start) DO UPDATE SET requests = requests + 1 WHERE requests < ?`).bind(day, searchCap()).run();
  if (!result.meta.changes) throw searchLimitError(day + dayMs, now);
}

export async function isPublicAccount(owner: string) {
  const row = await serverEnvironment().DB.prepare(accountQuery).bind(owner).first<{ public_account: number }>();
  return Boolean(row?.public_account);
}

export async function dailyQuota(owner: string, now = Date.now()): Promise<DailyQuota> {
  const start = beijingDayStart(now);
  const sharedCap = budgetUnits("PUBLIC_DAILY_MODEL_BUDGET_CNY", "20");
  const row = await serverEnvironment().DB.prepare(`WITH account AS (${accountQuery}),
    personal AS (
      SELECT COALESCE(SUM(units), 0) AS reserved,
        COALESCE(SUM(CASE WHEN pending_until <= ? THEN units ELSE 0 END), 0) AS spent
      FROM daily_model_budget_calls WHERE owner = ? AND day_start = ?
    ), shared AS (
      SELECT public_account,
        CASE WHEN public_account THEN COALESCE((SELECT units FROM public_model_days WHERE day_start = ?), 0) END AS reserved
      FROM account
    )
    SELECT public_account, personal.reserved, personal.spent, shared.reserved AS shared_reserved,
      CASE WHEN shared.reserved >= ? THEN shared.reserved - COALESCE((
        SELECT SUM(units) FROM daily_model_budget_calls
        WHERE public_pool = 1 AND day_start = ? AND pending_until > 0 AND pending_until > ?
      ), 0) ELSE shared.reserved END AS shared_spent,
      CASE WHEN public_account THEN COALESCE((SELECT requests FROM public_search_days WHERE day_start = ?), 0) END AS searches
    FROM personal, shared`)
    .bind(owner, now, owner, start, start, sharedCap, start, now, start)
    .first<{ public_account: number; reserved: number; spent: number; shared_reserved: number; shared_spent: number; searches: number }>();
  if (!row) throw quotaUnavailable();
  return {
    ...meter(budgetUnits("DAILY_MODEL_BUDGET_CNY", "3"), row.reserved, row.spent),
    resetAt: start + dayMs,
    ...(row.public_account && { shared: {
      ...meter(sharedCap, row.shared_reserved, row.shared_spent),
      searchExhausted: row.searches >= searchCap(),
    } }),
  };
}

function assertAvailable(quota: DailyQuota, now: number, checkSearch = false) {
  const retryAfter = retryAfterReset(quota.resetAt, now);
  if (quota.status === "exhausted") throw new ApiError(429, "daily_quota_exhausted", quotaExhausted, retryAfter);
  if (quota.shared?.status === "exhausted") {
    throw new ApiError(429, "daily_quota_shared_exhausted", sharedQuotaExhausted, retryAfter);
  }
  if (checkSearch && quota.shared?.searchExhausted) throw searchLimitError(quota.resetAt, now);
  if (quota.status === "busy") throw new ApiError(429, "daily_quota_busy", quotaBusy, 5);
  if (quota.shared?.status === "busy") throw new ApiError(429, "daily_quota_shared_busy", sharedQuotaBusy, 5);
}

export async function requireDailyBudget(owner: string, checkSearch = false) {
  const now = Date.now();
  assertAvailable(await dailyQuota(owner, now), now, checkSearch);
}

export async function holdModelBudget(owner: string, id: string, requestedAt: number) {
  const start = beijingDayStart(requestedAt);
  const { DB } = serverEnvironment();
  const cap = budgetUnits("DAILY_MODEL_BUDGET_CNY", "3");
  const sharedCap = budgetUnits("PUBLIC_DAILY_MODEL_BUDGET_CNY", "20");
  // Admission and the hold share one SQLite write, including across Workers isolates.
  try {
    const result = await DB.prepare(`WITH account AS (${accountQuery}), totals AS (
        SELECT public_account,
          (SELECT COALESCE(SUM(units), 0) FROM daily_model_budget_calls WHERE owner = ? AND day_start = ?) AS personal,
          CASE WHEN public_account THEN
            COALESCE((SELECT units FROM public_model_days WHERE day_start = ?), 0)
          ELSE 0 END AS shared
        FROM account
      )
      INSERT INTO daily_model_budget_calls (id, owner, day_start, units, pending_until, public_pool)
      SELECT ?, ?, ?, MIN(?, ? - personal, CASE WHEN public_account THEN ? - shared ELSE ? END), ?, public_account
      FROM totals WHERE personal < ? AND (NOT public_account OR shared < ?)`)
      .bind(owner, owner, start, start, id, owner, start, callHold, cap, sharedCap, callHold, requestedAt + pendingMs,
        cap, sharedCap).run();
    if (result.meta.changes) return;
    // A concurrent completion can free space after the write was declined. The caller can retry shortly.
    assertAvailable(await dailyQuota(owner, requestedAt), requestedAt);
    throw new ApiError(429, "daily_quota_busy", quotaBusy, 5);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw quotaUnavailable();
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
