export type DailyQuota = {
  remainingPercent: number;
  resetAt: number;
  status: "available" | "busy" | "exhausted";
};

export const quotaExhausted = "今日额度已用完，明日 00:00（北京时间）恢复。";
export const quotaBusy = "今日剩余额度暂被进行中的探索占用，请稍后再试。";
