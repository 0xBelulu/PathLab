import type { ModelSelection, ReasoningOption } from "@/lib/model-options";
import type { ConversationDetail, ConversationSummary } from "@/lib/probe-events";
import {
  defaultResearchTitle, emptyCanvas, type PendingQuestions, type QuestionAnswers,
  type ResearchCanvas, type ResearchSource,
} from "@/lib/research-document";
import { ApiError } from "../http";
import { newSimulation, snapshot, type Simulation } from "./simulation";
import { newExperiences } from "./experiences";
import { withHistoricalModelCost } from "./model-cost";
import { newExplorationTitle, type ExperienceCollection } from "@/lib/experiences";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ModelMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; reasoning_content?: string }
  | { role: "tool"; tool_call_id: string; content: string };

export type Turn = { modelId: string; messages: ModelMessage[]; historyIndex?: number };
export type ActiveRun = Turn & {
  reasoning?: ReasoningOption;
  userTextLength?: number;
  modelCalls: number;
  elapsedMs?: number;
  focusNodeId?: string;
  offeredContinuationId?: string;
  // 工作台状态改为接缝注入后，新运行在请求组装时现拼画布状态；旧档等待中的运行没有该标记，沿用已烘焙的后缀。
  seamWorkbench?: true;
  toolBatch?: { modelId: string; results: ModelMessage[]; index: number; userMessages?: string[] };
  waiting?: { pending: PendingQuestions; callId: string; startedAt: number; answers?: QuestionAnswers; message?: string };
};

export type Conversation = {
  id: string;
  session: string;
  updatedAt: number;
  revision: number;
  title: string;
  busy: boolean;
  turns: Turn[];
  history: ConversationDetail["turns"];
  canvas: ResearchCanvas;
  simulation?: Simulation;
  experiences?: ExperienceCollection;
  modelSelection?: ModelSelection;
  sources: Map<string, ResearchSource>;
  run?: ActiveRun;
};

export function assertIdle(conversation: Conversation) {
  if (conversation.busy) throw new ApiError(409, "conversation_busy", "这条研究正在运行。");
}

export function createConversation(session: string, id: string, idea: string, mode?: "simulation" | "experiences"): Conversation {
  return {
    id, session, updatedAt: Date.now(), revision: 0, title: mode === "experiences" ? "" : defaultResearchTitle(idea), busy: false,
    turns: [], history: [], canvas: emptyCanvas(idea), sources: new Map(),
    ...(mode === "simulation" && { simulation: newSimulation(idea) }),
    ...(mode === "experiences" && { experiences: newExperiences(idea) }),
  };
}

export function summarize(conversation: Conversation): ConversationSummary {
  const { id, title, updatedAt, revision, busy, run } = conversation;
  return { id, title: title || newExplorationTitle, updatedAt, revision, status: busy ? "running" : run?.waiting ? "waiting" : "ready" };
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
    ...summarize(conversation), canvas: conversation.canvas,
    turns: history.map(({ message, events }) => ({ message, events: events.map(withHistoricalModelCost) })),
    modelSelection: selection,
    activeRunId,
    ...(conversation.simulation && { simulation: snapshot(conversation.simulation) }),
    ...(conversation.experiences && { experiences: conversation.experiences }),
  };
}
