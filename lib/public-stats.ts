export type PublicStats = {
  startedAt: number;
  zhihuUsers: number;
  interactions: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
};

const integerFormat = new Intl.NumberFormat("zh-CN");
const wanFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const yiFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

export function formatStatCount(value?: number): string {
  return value === undefined ? "—" : integerFormat.format(value);
}

export function formatCompactTokens(tokens?: number): string {
  if (tokens === undefined) return "—";
  if (tokens >= 100_000_000) return `${yiFormat.format(tokens / 100_000_000)} 亿`;
  if (tokens >= 10_000) return `${wanFormat.format(tokens / 10_000)} 万`;
  return integerFormat.format(tokens);
}
