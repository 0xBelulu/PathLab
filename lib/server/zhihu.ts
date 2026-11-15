import "server-only";
import type { SearchResponse, SearchResult, SearchScope } from "@/lib/search-types";
import { ApiError, asRecord } from "./http";
import { limit } from "./rate-limit";
import { invalidUpstream, upstreamJson, upstreamStatus } from "./upstream";

const apiRoot = "https://developer.zhihu.com/api/v1/content/";
const paths = { zhihu: "zhihu_search", web: "global_search" } as const;
const cache = new Map<string, { expiresAt: number; result: SearchResponse }>();
const pending = new Map<string, Promise<SearchResponse>>();
const cacheTtl = 5 * 60 * 1_000;

export function zhihuConfigured() {
  return Boolean(process.env.ZHIHU_ACCESS_SECRET?.trim());
}

function plainText(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/<\/?em>/gi, "").trim().slice(0, max) : "";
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

function parseResult(value: unknown): SearchResult {
  const item = asRecord(value);
  if (!item || typeof item.Title !== "string") throw invalidUpstream("知乎");
  return {
    id: plainText(item.ContentID, 128),
    title: plainText(item.Title, 300),
    summary: plainText(item.ContentText, 1600),
    url: safeLink(item.Url),
    author: plainText(item.AuthorName, 100),
    contentType: plainText(item.ContentType, 32),
    authorityLevel: plainText(item.AuthorityLevel, 32),
    votes: countValue(item.VoteUpCount),
    comments: countValue(item.CommentCount),
  };
}

async function fetchResults(scope: SearchScope, query: string, count: number, secret: string) {
  const url = new URL(paths[scope], apiRoot);
  url.searchParams.set("Query", query);
  url.searchParams.set("Count", String(count));
  const body = asRecord(await upstreamJson("知乎", url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${secret}`,
      "X-Request-Timestamp": String(Math.floor(Date.now() / 1_000)),
      "Content-Type": "application/json",
    },
  }, 12_000));
  if (!body || typeof body.Code !== "number") throw invalidUpstream("知乎");
  if (body.Code !== 0) {
    if ([401, 402, 403, 429].includes(body.Code)) throw upstreamStatus("知乎", body.Code);
    throw new ApiError(502, "zhihu_rejected", "知乎未完成搜索，请在开放平台检查凭证、接口权限和剩余额度。");
  }
  const data = asRecord(body.Data);
  if (!Array.isArray(data?.Items)) throw invalidUpstream("知乎");
  return { scope, hasMore: data.HasMore === true, items: data.Items.slice(0, count).map(parseResult) };
}

export async function search(scope: SearchScope, query: string, count: number, { fresh = false } = {}) {
  const secret = process.env.ZHIHU_ACCESS_SECRET?.trim();
  if (!secret) {
    throw new ApiError(503, "zhihu_not_configured", "请在服务端填写 ZHIHU_ACCESS_SECRET。");
  }
  const key = JSON.stringify([scope, query, count]);
  const hit = cache.get(key);
  if (hit && hit.expiresAt <= Date.now()) cache.delete(key);
  else if (hit && !fresh) return hit.result;

  const active = pending.get(key);
  if (active) return active;
  limit("search:all", 240, 3600);
  const request = fetchResults(scope, query, count, secret);
  pending.set(key, request);
  try {
    const result = await request;
    const oldest = cache.keys().next().value;
    if (cache.size >= 128 && oldest !== undefined) cache.delete(oldest);
    cache.set(key, { expiresAt: Date.now() + cacheTtl, result });
    return result;
  } finally {
    pending.delete(key);
  }
}
