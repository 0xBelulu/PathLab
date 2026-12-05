import { setTimeout as delay } from "node:timers/promises";
import type { SearchResponse, SearchResult, SearchScope } from "@/lib/search-types";
import { ApiError, asRecord } from "./http";
import { invalidUpstream, readUpstream, upstreamStatus } from "./upstream";
import { serverEnvironment, setting } from "./environment";

const apiRoot = "https://developer.zhihu.com/api/v1/content/";
const paths = { zhihu: "zhihu_search", web: "global_search" } as const;
const cache = new Map<string, { expiresAt: number; result: SearchResponse }>();
type SearchFlight = { controller: AbortController; result: Promise<SearchResponse>; waiters: number };
const pending = new Map<string, SearchFlight>();
const cacheTtl = 5 * 60 * 1_000;
const defaultSearchStartIntervalMs = 500;
const defaultTimeoutMs = 12_000;
const maxCooldownWaitMs = 3_000;
let nextSearchAt = 0;
let cooldownUntil = 0;

// 测试环境可以把发送间隔和超时调短；生产保持默认值。
function durationSetting(key: string, fallback: number) {
  const raw = setting(serverEnvironment(), key);
  const value = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function zhihuConfigured() {
  return Boolean(setting(serverEnvironment(), "ZHIHU_ACCESS_SECRET"));
}

function plainText(value: unknown, max?: number) {
  const content = typeof value === "string" ? value.replace(/<\/?em>/gi, "").trim() : "";
  return max === undefined ? content : content.slice(0, max);
}

function safeLink(value: unknown) {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

function countValue(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parseResult(value: unknown): SearchResult | undefined {
  const item = asRecord(value);
  if (!item || !plainText(item.Title, 300)) return;
  return {
    id: plainText(item.ContentID, 128),
    title: plainText(item.Title, 300),
    summary: plainText(item.ContentText),
    url: safeLink(item.Url),
    author: plainText(item.AuthorName, 100),
    contentType: plainText(item.ContentType, 32),
    authorityLevel: plainText(item.AuthorityLevel, 32),
    votes: countValue(item.VoteUpCount),
    comments: countValue(item.CommentCount),
  };
}

function retryAfterMs(header: string | null, now: number) {
  if (!header) return;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Math.min(Number(value) * 1_000, Number.MAX_SAFE_INTEGER - now);
  if (!/^[a-z]{3,9}[, ]/i.test(value)) return;
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.max(0, at - now);
}

function searchRateLimited(now: number) {
  return new ApiError(429, "zhihu_rate_limited", "知乎搜索请求过于频繁，请稍后重试。",
    Math.ceil(Math.max(0, cooldownUntil - now) / 1_000));
}

async function requestSearch(url: URL, secret: string, signal: AbortSignal, intervalMs: number, timeoutMs: number,
  recordDispatch?: () => Promise<void>) {
  let cooldownDeadline: number | undefined;
  for (;;) {
    signal.throwIfAborted();
    const now = Date.now();
    if (cooldownUntil > now) {
      cooldownDeadline ??= now + maxCooldownWaitMs;
      if (cooldownUntil > cooldownDeadline) throw searchRateLimited(now);
    }
    const waitMs = Math.max(nextSearchAt, cooldownUntil) - now;
    if (waitMs <= 0) {
      nextSearchAt = now + intervalMs;
      break;
    }
    // Recheck after waking for both new sends and cooldowns reported by other searches.
    await delay(waitMs, undefined, { signal });
  }

  if (recordDispatch) {
    await recordDispatch();
    signal.throwIfAborted();
  }
  return readUpstream("知乎", url, {
    method: "GET",
    signal,
    headers: {
      Authorization: `Bearer ${secret}`,
      "X-Request-Timestamp": String(Math.floor(Date.now() / 1_000)),
      "Content-Type": "application/json",
    },
  }, timeoutMs, async (response) => {
    let body;
    try {
      body = asRecord(await response.json());
    } catch (error) {
      // HTTP 429 may come from a gateway with an empty or non-JSON body.
      if (response.status !== 429 || !(error instanceof SyntaxError)) throw error;
    }
    return { body, status: response.status, retryAfter: response.headers.get("Retry-After") };
  }, 429);
}

async function fetchResults(scope: SearchScope, query: string, count: number, secret: string, signal: AbortSignal,
  recordDispatch?: () => Promise<void>) {
  const url = new URL(paths[scope], setting(serverEnvironment(), "ZHIHU_BASE_URL") ?? apiRoot);
  url.searchParams.set("Query", query);
  url.searchParams.set("Count", String(count));
  const intervalMs = durationSetting("ZHIHU_SEARCH_INTERVAL_MS", defaultSearchStartIntervalMs);
  const timeoutMs = durationSetting("ZHIHU_TIMEOUT_MS", defaultTimeoutMs);
  for (let attempt = 1; ; attempt += 1) {
    const { body, status, retryAfter } = await requestSearch(url, secret, signal, intervalMs, timeoutMs, recordDispatch);
    const code = typeof body?.Code === "number" ? body.Code : undefined;
    if (status === 429 || (code !== undefined && code !== 0)) {
      console.warn("zhihu search rejected", { scope, status, code, attempt });
    }
    if (code === 402 || code === 30002) {
      throw new ApiError(429, "upstream_quota", "知乎搜索额度受限，请检查开放平台用量。");
    }
    if (code === 401 || code === 403 || code === 20001) throw upstreamStatus("知乎", 403);
    if (code === 10001) throw new ApiError(502, "upstream_request", "知乎未接受搜索请求，请检查搜索参数。");
    if (status === 429 || code === 429 || code === 30001) {
      const now = Date.now();
      const backoffMs = retryAfterMs(retryAfter, now) ?? (1_000 + Math.floor(Math.random() * 300));
      cooldownUntil = Math.max(cooldownUntil, now + backoffMs);
      if (attempt === 2) throw searchRateLimited(now);
      continue;
    }
    if (code === undefined) throw invalidUpstream("知乎");
    if (code !== 0) throw new ApiError(502, "zhihu_rejected", "知乎暂时未能完成搜索，请稍后重试。");
    return parseResults(scope, count, body?.Data);
  }
}

function parseResults(scope: SearchScope, count: number, payload: unknown) {
  const data = asRecord(payload);
  if (!Array.isArray(data?.Items)) throw invalidUpstream("知乎");
  const parsed = data.Items.map(parseResult);
  const items = parsed.filter((item): item is SearchResult => item !== undefined);
  if (data.Items.length && !items.length) throw invalidUpstream("知乎");
  return { scope, hasMore: data.HasMore === true, items: items.slice(0, count),
    ...(items.length < parsed.length && { warnings: ["部分搜索结果缺少有效标题，已略过。"] }),
  };
}

function startSearch(scope: SearchScope, query: string, count: number, secret: string, cacheKey: string, flightKey: string,
  recordDispatch?: () => Promise<void>) {
  const controller = new AbortController();
  const result = fetchResults(scope, query, count, secret, controller.signal, recordDispatch).then((result) => {
    controller.signal.throwIfAborted();
    const oldest = cache.keys().next().value;
    if (cache.size >= 128 && oldest !== undefined) cache.delete(oldest);
    cache.set(cacheKey, { expiresAt: Date.now() + cacheTtl, result });
    return result;
  }).finally(() => {
    if (pending.get(flightKey)?.controller === controller) pending.delete(flightKey);
  });
  const flight = { controller, result, waiters: 0 };
  pending.set(flightKey, flight);
  return flight;
}

export async function search(scope: SearchScope, query: string, count: number,
  { fresh = false, signal, recordDispatch }: { fresh?: boolean; signal?: AbortSignal; recordDispatch?: () => Promise<void> } = {}) {
  signal?.throwIfAborted();
  const secret = setting(serverEnvironment(), "ZHIHU_ACCESS_SECRET");
  if (!secret) {
    throw new ApiError(503, "zhihu_not_configured", "请在服务端填写 ZHIHU_ACCESS_SECRET。");
  }
  const key = JSON.stringify([scope, query, count]);
  const hit = cache.get(key);
  if (hit && hit.expiresAt <= Date.now()) cache.delete(key);
  else if (hit && !fresh) return hit.result;

  // fresh（no-cache）既绕过缓存，也不并入旧查询的在途请求，确保拿到新结果。
  // 公示额度拦截只影响公示请求。已成功的缓存仍可复用。
  const flightKey = recordDispatch ? "public:" + key : key;
  const flight = (fresh ? undefined : pending.get(flightKey)) ?? startSearch(scope, query, count, secret, key, flightKey, recordDispatch);
  flight.waiters += 1;
  const canceled = Promise.withResolvers<never>();
  const onAbort = () => canceled.reject(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) onAbort();
  try {
    return await Promise.race([flight.result, canceled.promise]);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    flight.waiters -= 1;
    if (flight.waiters === 0) {
      if (pending.get(flightKey) === flight) pending.delete(flightKey);
      flight.controller.abort();
    }
  }
}
