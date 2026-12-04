import { setTimeout as delay } from "node:timers/promises";
import type { SearchResponse } from "@/lib/search-types";
import type { ModelExchange } from "../agent/model-call";
import type { LocalProviders, ProviderModel } from "../environment";
import { ApiError } from "../http";
import { providerJobTimeoutMs } from "../provider-jobs";

export type RemoteFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type LocalCatalog = { models: ProviderModel[]; defaultId?: string; zhihuReady: boolean; ready: boolean };

export async function readRemote<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => undefined);
  if (!response.ok || !data) {
    const info = data?.error;
    if (response.status === 401) throw new ApiError(401, "provider_session_required", "网站登录已过期，请在本机重新登录以继续调用模型和搜索。");
    throw new ApiError(response.ok ? 502 : response.status, info?.code ?? "gateway_unavailable",
      info?.message ?? "暂时无法连接供应商网关，本机记录已保留。");
  }
  return data as T;
}

export function createLocalProviders(origin: string, catalog: LocalCatalog, remote: RemoteFetch): LocalProviders {
  const path = "/api/local-provider";
  async function run<T>(id: string, job: object, caller?: AbortSignal) {
    const deadline = AbortSignal.timeout(providerJobTimeoutMs + 5_000);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    const request = async <TResponse>(path: string, init?: RequestInit) => {
      const requestTimeout = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
      try {
        return await readRemote<TResponse>(await remote(path, { ...init, signal: requestTimeout }));
      } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof ApiError) || (error.status >= 500 && ["gateway_unavailable", "internal_error"].includes(error.code))) return;
        throw error;
      }
    };
    try {
      const payload = JSON.stringify({ id, ...job });
      while (!await request<{ id: string }>(path, { method: "POST", body: payload })) await delay(750, undefined, { signal });
      for (let poll = 0; ; poll++) {
        const result = await request<{ status: "queued" | "running" | "done" | "failed"; result: T;
          error?: { status: number; code: string; message: string } }>(`${path}?id=${id}`);
        if (result?.status === "done") return result.result;
        if (result?.status === "failed") throw new ApiError(result.error?.status ?? 502, result.error?.code ?? "provider_failed",
          result.error?.message ?? "供应商调用中断，本机记录已保留。");
        await delay(poll < 3 ? 600 : 1500, undefined, { signal });
      }
    } catch (error) {
      if (caller?.aborted) void remote(path, { method: "DELETE", body: JSON.stringify({ id }), signal: AbortSignal.timeout(4_000) })
        .then((response) => response.body?.cancel()).catch(() => {});
      caller?.throwIfAborted();
      if (deadline.aborted) throw new ApiError(504, "upstream_timeout", "暂时无法取回供应商结果，本机记录已保留。");
      throw error;
    }
  }

  return {
    origin, models: catalog.models, defaultId: catalog.defaultId, zhihuReady: catalog.zhihuReady,
    model: (modelId, input, id, signal) => run<ModelExchange>(id, { kind: "model", modelId, input }, signal),
    search: (scope, query, count, fresh, signal) => run<SearchResponse>(crypto.randomUUID(), { kind: "search", scope, query, count, fresh }, signal),
  };
}
