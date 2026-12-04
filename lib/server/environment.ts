import { AsyncLocalStorage } from "node:async_hooks";
import type { SearchResponse, SearchScope } from "@/lib/search-types";
import type { ModelOptions } from "@/lib/model-options";

type QueryResult<T = unknown> = {
  results: T[];
  meta: { changes: number };
};

export interface Statement {
  bind(...parameters: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<QueryResult<T>>;
  run(): Promise<QueryResult>;
}

export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<QueryResult[]>;
}

export type ProviderModel = ModelOptions & { model: string; profileId: string; tokenField: "max_tokens" | "max_completion_tokens" };

export interface LocalProviders {
  origin: string;
  defaultId?: string;
  models: ProviderModel[];
  zhihuReady: boolean;
  model(id: string, input: Record<string, unknown>, callId: string, signal?: AbortSignal): Promise<{
    output?: unknown; httpStatus?: number; finishReason?: string; requestedAt?: number;
  }>;
  search(scope: SearchScope, query: string, count: number, fresh: boolean, signal?: AbortSignal): Promise<SearchResponse>;
}

export type ServerEnvironment = Record<string, unknown> & { DB: Database; localProviders?: LocalProviders };

export const environment = new AsyncLocalStorage<ServerEnvironment>();

export function serverEnvironment() {
  const env = environment.getStore();
  if (!env) throw new Error("Server environment is unavailable");
  return env;
}

export function setting(env: ServerEnvironment, key: string) {
  const value = env[key];
  return typeof value === "string" ? value.trim() || undefined : undefined;
}
