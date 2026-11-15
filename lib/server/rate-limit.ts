import "server-only";
import { ApiError } from "./http";

type Window = { used: number; resetAt: number };
const state = globalThis as typeof globalThis & { ideaBreakerRateWindows?: Map<string, Window> };
const windows = state.ideaBreakerRateWindows ??= new Map();

export function limit(key: string, max: number, periodSeconds: number) {
  const now = Date.now();
  for (const [entry, window] of windows) {
    if (window.resetAt <= now) windows.delete(entry);
  }
  const window = windows.get(key) ?? { used: 0, resetAt: now + periodSeconds * 1_000 };
  if (window.used >= max) {
    const retryAfter = Math.ceil((window.resetAt - now) / 1_000);
    throw new ApiError(429, "rate_limited", "请求较多，请稍后再试。", retryAfter);
  }
  window.used += 1;
  windows.set(key, window);
}
