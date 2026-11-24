import { costUnitsPerYuan, type ModelUsageRecord } from "@/lib/model-usage";
import type { AssistantText, Call, ModelCall } from "@/lib/client/call-utils";

export function contextTokens(call: ModelCall) {
  const { input, output } = call.usage ?? {};
  if (input !== undefined && output !== undefined) return input + output;
}

export function completedModelCalls(turn: { status: string; entries: (Call | AssistantText)[] }) {
  const pending = turn.status === "running" || turn.status === "waiting";
  return turn.entries.filter((call): call is ModelCall => call.kind === "model" && (!pending || call.durationMs !== undefined));
}

export function summarizeModelUsage(records: ModelUsageRecord[]) {
  const calls = new Map(records.map((call) => [call.id, call]));
  let input: number | undefined;
  let output: number | undefined;
  let hit: number | undefined;
  let miss: number | undefined;
  let coveredInput = 0;
  let coveredHit = 0;
  let cost: number | undefined;
  let missingCost = 0;
  let missingUsage = 0;
  for (const call of calls.values()) {
    const usage = call.usage;
    if (usage?.input !== undefined) input = (input ?? 0) + usage.input;
    if (usage?.output !== undefined) output = (output ?? 0) + usage.output;
    if (usage?.hit !== undefined) hit = (hit ?? 0) + usage.hit;
    if (usage?.miss !== undefined) miss = (miss ?? 0) + usage.miss;
    if (usage?.input !== undefined && usage.hit !== undefined) {
      coveredInput += usage.input;
      coveredHit += usage.hit;
    }
    if (usage?.input === undefined || usage.output === undefined || usage.hit === undefined || usage.miss === undefined) missingUsage++;
    if (call.cost) cost = (cost ?? 0) + call.cost.units;
    else missingCost++;
  }
  return { input, output, hit, miss, hitRate: coveredInput > 0 ? coveredHit / coveredInput : undefined, cost, missingCost, missingUsage };
}

export type UsageSummary = ReturnType<typeof summarizeModelUsage>;

const yuan = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const thousands = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const smallThousands = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const count = new Intl.NumberFormat("zh-CN");
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });

export function formatCost(units?: number) {
  if (units === undefined) return "—";
  if (units > 0 && units < costUnitsPerYuan / 10_000) return "< ¥0.0001";
  return `约 ${yuan.format(units / costUnitsPerYuan)}`;
}

export function formatK(tokens?: number) {
  return tokens === undefined ? "—" : `${(tokens < 100 ? smallThousands : thousands).format(tokens / 1_000)}K`;
}

export function formatTokens(tokens?: number) {
  return tokens === undefined ? "—" : count.format(tokens);
}

export function formatHitRate(rate?: number) {
  return rate === undefined ? "—" : percent.format(rate);
}
