import { isDeepSeekFlash, readModelUsage, type ModelCost, type ModelUsage } from "@/lib/model-usage";
import type { ProbeEvent } from "@/lib/probe-events";
import { asRecord } from "../http";

// https://api-docs.deepseek.com/zh-cn/news/news260910/
const flashPricingStarts = Date.parse("2026-09-10T12:00:00+08:00");
const rates: Record<ModelCost["period"], ModelCost["rates"]> = {
  "off-peak": { hit: 0.02, miss: 1, output: 4 },
  peak: { hit: 0.04, miss: 2, output: 8 },
};

// 国务院公布的放假日期，MMDD，首尾均包含。周末调休上班仍按 DeepSeek 的周末规则。
// https://www.gov.cn/zhengce/content/202511/content_7047090.htm
// https://www.gov.cn/zhengce/content/202611/content_7085101.htm
const holidays: Partial<Record<number, [number, number][]>> = {
  2026: [[101, 103], [215, 223], [404, 406], [501, 505], [619, 621], [925, 927], [1001, 1007]],
  2027: [[101, 103], [205, 213], [403, 405], [501, 505], [609, 609], [915, 915], [1001, 1007]],
};

export function flashModelCost(model: unknown, at: number, usage?: ModelUsage): ModelCost | undefined {
  if (!isDeepSeekFlash(model) || !Number.isFinite(at) || at < flashPricingStarts) return;
  const { hit, miss, output } = usage ?? {};
  if (hit === undefined || miss === undefined || output === undefined) return;

  const beijing = new Date(at + 8 * 60 * 60 * 1_000);
  const day = beijing.getUTCDay();
  const hour = beijing.getUTCHours();
  const duringPeakHours = day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
  const yearHolidays = holidays[beijing.getUTCFullYear()];
  if (Number.isNaN(day) || (duringPeakHours && !yearHolidays)) return;
  const date = (beijing.getUTCMonth() + 1) * 100 + beijing.getUTCDate();
  const holiday = yearHolidays?.some(([first, last]) => date >= first && date <= last);
  const period = duringPeakHours && !holiday ? "peak" : "off-peak";
  const rate = rates[period];
  // Each listed CNY-per-million rate is an integer number of hundred-millionths of a yuan per token.
  const units = hit * Math.round(rate.hit * 100) + miss * Math.round(rate.miss * 100) + output * Math.round(rate.output * 100);
  if (Number.isSafeInteger(units)) return { units, at, period, rates: rate };
}

export function withHistoricalModelCost(event: ProbeEvent): ProbeEvent {
  if (event.type !== "model.finish" || event.cost !== undefined) return event;
  const response = asRecord(event.output);
  if (typeof response?.created !== "number") return event;
  const cost = flashModelCost(response.model, response.created * 1_000, readModelUsage(response, event.cache));
  return cost ? { ...event, cost } : event;
}

export function modelUsageTime(output: unknown, requestedAt: number) {
  const created = asRecord(output)?.created;
  return typeof created === "number" && Number.isFinite(created) && created > 0 ? created * 1_000 : requestedAt;
}
