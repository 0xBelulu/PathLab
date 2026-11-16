import type { ModelCatalog } from "./model-options";

export type AccountSummary = { id: string; name: string };
export type SessionView = { account: AccountSummary; modelCatalog: ModelCatalog; zhihuReady: boolean };
