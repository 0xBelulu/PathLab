import type { ModelCatalog } from "./model-options";
import type { KanshanAvatarVariant } from "./person-avatars";

export type AccountStatus = "pending" | "active" | "rejected" | "disabled";
export type AccountDecision = "approve" | "reject" | "disable";
export type AccountAction = AccountDecision | "delete";
export type AccountSummary = { id: string; name: string; avatar?: KanshanAvatarVariant };
export type SessionView = { account: AccountSummary; modelCatalog: ModelCatalog; zhihuReady: boolean };

export type ManagedAccount = {
  id: string;
  username: string | null;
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
  accounts: (UsageCounts & { id: string; username: string | null; name: string })[];
};

export type ProbeDiagnostic = {
  id: string;
  createdAt: number;
  source: "server" | "client";
  code: string;
  message: string;
  owner: string | null;
  username: string | null;
  accountName: string | null;
  conversationId: string | null;
  runId: string | null;
  httpStatus: number | null;
  elapsedMs: number | null;
  sinceLastMs: number | null;
  d1Queries: number | null;
  rayId: string | null;
};
