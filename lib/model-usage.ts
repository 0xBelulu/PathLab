export type PromptCache = { hit?: number; miss?: number };

export type ModelUsage = PromptCache & { input?: number; output?: number };

export const costUnitsPerYuan = 100_000_000;

export type ModelCost = {
  units: number;
  at: number;
  period: "peak" | "off-peak";
  rates: { hit: number; miss: number; output: number };
};

export type ModelUsageRecord = { id: string; usage?: ModelUsage; cost?: ModelCost };

const flashModels = new Set(["deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp",
  "deepseek-v4.1-flash", "deepseek-v4.1-flash-1017"]);

export function isDeepSeekFlash(model: unknown) {
  return typeof model === "string" && flashModels.has(model.toLowerCase());
}

export const flashContextWindow = 1_048_576;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function tokens(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function readModelUsage(output: unknown, cache?: PromptCache): ModelUsage | undefined {
  const usage = record(record(output)?.usage);
  let input = tokens(usage?.prompt_tokens);
  const generated = tokens(usage?.completion_tokens);
  let hit = tokens(usage?.prompt_cache_hit_tokens) ?? tokens(record(usage?.prompt_tokens_details)?.cached_tokens) ?? tokens(cache?.hit);
  let miss = tokens(usage?.prompt_cache_miss_tokens) ?? tokens(cache?.miss);
  if (hit !== undefined && miss !== undefined) input ??= tokens(hit + miss);
  if (input !== undefined) {
    if (input === 0) {
      hit ??= 0;
      miss ??= 0;
    }
    if (hit !== undefined) miss ??= tokens(input - hit);
    if (miss !== undefined) hit ??= tokens(input - miss);
    if ((hit !== undefined || miss !== undefined) && (hit === undefined || miss === undefined || hit + miss !== input)) {
      hit = undefined;
      miss = undefined;
    }
  }
  if (input !== undefined || generated !== undefined || hit !== undefined || miss !== undefined) {
    return { input, output: generated, hit, miss };
  }
}
