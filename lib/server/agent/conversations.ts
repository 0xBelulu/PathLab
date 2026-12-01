import type { ModelSelection, ReasoningOption } from "@/lib/model-options";
import type { ConversationDetail, ConversationSummary, TurnInput } from "@/lib/probe-events";
import { newExplorationTitle, type ExperienceCollection } from "@/lib/experiences";
import type { ResearchSource } from "@/lib/search-types";
import { ApiError } from "../http";
import { newExperiences } from "./experiences";
import { withHistoricalModelCost } from "./model-cost";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ModelMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; reasoning_content?: string }
  | { role: "tool"; tool_call_id: string; content: string };

export type Turn = { modelId: string; messages: ModelMessage[]; historyIndex?: number; canvasRevision?: number; canvasTitle?: string };
export type ToolResult = Extract<ModelMessage, { role: "tool" }>;
export type ActiveRun = Turn & {
  reasoning?: ReasoningOption;
  userTextLength?: number;
  modelCalls: number;
  elapsedMs?: number;
  handoffs?: number;
  offeredContinuationId?: string;
  // 上下文里最后一份画布索引对应的 revision 和标题；变化时在工具结果后追加新的检查点。
  canvasRevision?: number;
  canvasTitle?: string;
  toolBatch?: { modelId: string; results: ToolResult[]; canvasToolVersion?: 1 | 2 };
  resumeModel?: { model: string; endpoint: string; profileId: string };
  pendingModelId?: string;
  pendingCanvasToolId?: string;
  retriedToolFormat?: boolean;
};

export type Conversation = {
  id: string;
  session: string;
  updatedAt: number;
  revision: number;
  branchId?: string;
  revertedAtRevision?: number;
  title: string;
  busy: boolean;
  turns: Turn[];
  history: ConversationDetail["turns"];
  experiences: ExperienceCollection;
  modelSelection?: ModelSelection;
  sources: Map<string, ResearchSource>;
  run?: ActiveRun;
};

export type TurnSnapshot = Pick<Conversation, "title" | "experiences" | "revision"> & { input: TurnInput };

export function assertIdle(conversation: Conversation) {
  if (conversation.busy) throw new ApiError(409, "conversation_busy", "这条探索正在运行。");
}

export function createConversation(session: string, id: string, idea: string): Conversation {
  return {
    id, session, updatedAt: Date.now(), revision: 0, title: "", busy: false,
    turns: [], history: [], experiences: newExperiences(idea), sources: new Map(),
  };
}

export function summarize(conversation: Conversation): ConversationSummary {
  const { id, title, updatedAt, revision, busy } = conversation;
  return { id, title: title || newExplorationTitle, updatedAt, revision, status: busy ? "running" : "ready" };
}

const resumableErrors = new Set([
  "run_interrupted", "upstream_timeout", "upstream_unreachable", "upstream_response", "upstream_error",
  "upstream_quota", "rate_limited", "save_failed", "probe_failed",
  "daily_quota_exhausted", "daily_quota_busy", "quota_unavailable",
]);

export function resumableRunId(conversation: Conversation) {
  if (conversation.busy || !conversation.run?.resumeModel) return;
  const events = conversation.history.at(-1)?.events;
  const terminal = events?.at(-1);
  if (terminal?.type === "run.handoff") return terminal.runId;
  if (terminal?.type === "run.stopped" || (terminal?.type === "run.error" && resumableErrors.has(terminal.error.code))) {
    return events?.findLast((event) => event.type === "run.start")?.runId;
  }
}

export function conversationDetail(conversation: Conversation, activeRunId?: string): ConversationDetail {
  const { run, turns, history } = conversation;
  let selection = conversation.modelSelection;
  // Older in-memory records already carry the model alias and the reasoning used in their trace.
  if (!selection && run) selection = { modelId: run.modelId, reasoningLevel: run.reasoning?.id ?? null };
  if (!selection) {
    const modelId = turns.at(-1)?.modelId;
    const start = history.findLast(({ events }) => events.at(-1)?.type === "run.end")
      ?.events.findLast((event) => event.type === "model.start");
    if (modelId) {
      selection = { modelId, reasoningLevel: start?.reasoning && start.reasoning.id !== "default" ? start.reasoning.id : null };
    }
  }
  return {
    ...summarize(conversation),
    experiences: conversation.experiences,
    revertedAtRevision: conversation.revertedAtRevision,
    turns: history.map(({ message, events }) => ({ message, events: events.map(withHistoricalModelCost) })),
    modelSelection: selection,
    activeRunId,
    resumableRunId: resumableRunId(conversation),
  };
}
