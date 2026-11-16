import { AsyncLocalStorage } from "node:async_hooks";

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

export type ServerEnvironment = Record<string, unknown> & { DB: Database };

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
