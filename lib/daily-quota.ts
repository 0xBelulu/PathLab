export type QuotaMeter = {
  remainingPercent: number;
  status: "available" | "busy" | "exhausted";
};

export type DailyQuota = QuotaMeter & {
  resetAt: number;
  shared?: QuotaMeter & { searchExhausted: boolean };
};

export const quotaExhausted = "今日额度已用完，明日 00:00（北京时间）恢复。";
export const quotaBusy = "今日剩余额度暂被进行中的探索占用，请稍后再试。";
export const sharedQuotaExhausted = "今日公示共享额度已用完，明日 00:00（北京时间）恢复。";
export const sharedQuotaBusy = "公示共享额度暂被进行中的探索占用，请稍后再试。";
export const publicSearchExhausted = "今日公示搜索额度已用完，明日 00:00（北京时间）恢复。";

export function quotaNotice(quota?: DailyQuota) {
  if (quota?.status === "exhausted") return quotaExhausted;
  if (quota?.shared?.status === "exhausted") return sharedQuotaExhausted;
  if (quota?.shared?.searchExhausted) return publicSearchExhausted;
  if (quota?.status === "busy") return quotaBusy;
  return quota?.shared?.status === "busy" ? sharedQuotaBusy : "";
}
