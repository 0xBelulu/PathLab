import type { ProbeEvent } from "./probe-events";
import { askUserQuestionName, type AgentQuestionAnswer } from "./agent-questions";
import type { FavoriteTarget } from "./favorites";
import type { ModelMessage } from "./model-messages";

export const consultationPath = "/api/consultation";
export const consultationTimeoutMs = 75_000;
export const consultationMessageLimit = 800;
export const consultationDraftLimit = 1_200;
export const consultationHistoryLimit = 8;
export const consultationReplayBytes = 384 * 1024;
export const consultationQuoteCount = 3;
export const consultationQuoteLimit = 1_200;
export const consultationCommentLimit = 300;
export const consultationOpeningMessage = "想向这篇原文的作者请教";
export const consultationTools = {
  read: "read_context",
  readDraft: "read_draft",
  ask: askUserQuestionName,
  write: "write_draft",
  edit: "edit_draft",
} as const;

export type ConsultationTarget = { conversationId: string; branchId: string; cardId: string };
export type ConsultationAction = "open" | "chat" | "draft";
export type ConsultationQuote = { text: string; comment?: string } &
  ({ source: "draft"; start: number } | { source: FavoriteTarget });
export type ConsultationExchange = { message: string; quotes?: ConsultationQuote[]; reply?: string; question?: string; questions?: string[] };
export type ConsultationReplayTurn = { modelId: string; sourceKey?: string; messages: ModelMessage[] };
export type ConsultationRequest = ConsultationTarget & {
  action: ConsultationAction;
  message?: string;
  answers?: AgentQuestionAnswer[];
  quotes?: ConsultationQuote[];
  history: ConsultationExchange[];
  draft: string;
  draftBase?: string;
  replay?: ConsultationReplayTurn[];
  modelId?: string;
  reasoningLevel?: string;
};
export type ConsultationEvent = Extract<ProbeEvent, {
  type: "assistant.delta" | "model.start" | "model.stream" | "model.finish" | "tool.start" | "tool.finish" | "run.end" | "run.error";
}> | { type: "consultation.draft.preview"; body: string }
  | { type: "consultation.draft"; body: string }
  | { type: "consultation.replay"; turn: ConsultationReplayTurn };

export function consultationMessage(action: ConsultationAction, message?: string) {
  return action === "open" ? consultationOpeningMessage : action === "draft" ? "先写一版" : message ?? "";
}

export function consultationSourceUrl(value: string) {
  try {
    const url = new URL(value);
    if ((url.hostname === "zhihu.com" || url.hostname.endsWith(".zhihu.com")) &&
        (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch { /* 旧来源可能缺少有效的原文地址。 */ }
}
