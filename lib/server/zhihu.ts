import { setTimeout as delay } from "node:timers/promises";
import type { SearchResponse, SearchResult, SearchScope } from "@/lib/search-types";
import { ApiError, asRecord } from "./http";
import { invalidUpstream, upstreamJson, upstreamStatus } from "./upstream";
import { serverEnvironment, setting } from "./environment";

const apiRoot = "https://developer.zhihu.com/api/v1/content/";
const paths = { zhihu: "zhihu_search", web: "global_search" } as const;
const cache = new Map<string, { expiresAt: number; result: SearchResponse }>();
type SearchFlight = { controller: AbortController; result: Promise<SearchResponse>; waiters: number };
const pending = new Map<string, SearchFlight>();
const cacheTtl = 5 * 60 * 1_000;
const defaultSearchStartIntervalMs = 400;
const defaultTimeoutMs = 12_000;
let nextSearchAt = 0;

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

async function fetchResults(scope: SearchScope, query: string, count: number, secret: string, signal: AbortSignal) {
  const url = new URL(paths[scope], setting(serverEnvironment(), "ZHIHU_BASE_URL") ?? apiRoot);
  url.searchParams.set("Query", query);
  url.searchParams.set("Count", String(count));
  // Recheck after waking because another search may have started first.
  while (nextSearchAt > Date.now()) {
    await delay(nextSearchAt - Date.now(), undefined, { signal });
  }
  signal.throwIfAborted();
  nextSearchAt = Date.now() + durationSetting("ZHIHU_SEARCH_INTERVAL_MS", defaultSearchStartIntervalMs);
  const body = asRecord(await upstreamJson("知乎", url, {
    method: "GET",
    signal,
    headers: {
      Authorization: `Bearer ${secret}`,
      "X-Request-Timestamp": String(Math.floor(Date.now() / 1_000)),
      "Content-Type": "application/json",
    },
  }, durationSetting("ZHIHU_TIMEOUT_MS", defaultTimeoutMs)));
  if (!body || typeof body.Code !== "number") throw invalidUpstream("知乎");
  if (body.Code !== 0) {
    if ([401, 402, 403, 429].includes(body.Code)) throw upstreamStatus("知乎", body.Code);
    throw new ApiError(502, "zhihu_rejected", "知乎未完成搜索，请在开放平台检查凭证、接口权限和剩余额度。");
  }
  const data = asRecord(body.Data);
  if (!Array.isArray(data?.Items)) throw invalidUpstream("知乎");
  const parsed = data.Items.map(parseResult);
  const items = parsed.filter((item): item is SearchResult => item !== undefined);
  if (data.Items.length && !items.length) throw invalidUpstream("知乎");
  return { scope, hasMore: data.HasMore === true, items: items.slice(0, count),
    ...(items.length < parsed.length && { warnings: ["部分搜索结果缺少有效标题，已略过。"] }),
  };
}

function startSearch(scope: SearchScope, query: string, count: number, secret: string, key: string) {
  const controller = new AbortController();
  const result = fetchResults(scope, query, count, secret, controller.signal).then((result) => {
    controller.signal.throwIfAborted();
    const oldest = cache.keys().next().value;
    if (cache.size >= 128 && oldest !== undefined) cache.delete(oldest);
    cache.set(key, { expiresAt: Date.now() + cacheTtl, result });
    return result;
  }).finally(() => {
    if (pending.get(key)?.controller === controller) pending.delete(key);
  });
  const flight = { controller, result, waiters: 0 };
  pending.set(key, flight);
  return flight;
}

export async function search(scope: SearchScope, query: string, count: number,
  { fresh = false, signal }: { fresh?: boolean; signal?: AbortSignal } = {}) {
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
  const flight = (fresh ? undefined : pending.get(key)) ?? startSearch(scope, query, count, secret, key);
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
    if (flight.waiters === 0 && pending.get(key) === flight) {
      pending.delete(key);
      flight.controller.abort();
    }
  }
}
