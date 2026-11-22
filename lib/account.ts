import type { ModelCatalog } from "./model-options";

export type AccountStatus = "pending" | "active" | "rejected" | "disabled";
export type AccountDecision = "approve" | "reject" | "disable";
export type AccountAction = AccountDecision | "delete";
export type AccountSummary = { id: string; name: string };
export type SessionView = { account: AccountSummary; modelCatalog: ModelCatalog; zhihuReady: boolean };

export type ManagedAccount = {
  id: string;
  username: string;
  name: string;
  status: AccountStatus;
  createdAt: number;
  changedAt: number | null;
  changedBy: string | null;
};

export type UsageRange = "today" | "7d" | "30d";
export type UsageCounts = {
  conversations: number;
  questions: number;
  calls: number;
  input: number;
  output: number;
  cost: number;
  unpriced: number;
};
export type UsageDashboard = {
  startedAt: number;
  totals: UsageCounts & { activeAccounts: number };
  accounts: (UsageCounts & { id: string; username: string; name: string })[];
};
