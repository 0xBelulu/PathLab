import "server-only";
import { randomUUID } from "node:crypto";
import type { ModelSelection, ReasoningOption } from "@/lib/model-options";
import type { ConversationDetail, ConversationSummary } from "@/lib/probe-events";
import {
  defaultResearchTitle, emptyCanvas, type PendingQuestions, type QuestionAnswers,
  type ResearchCanvas, type ResearchSource,
} from "@/lib/research-document";
import { ApiError } from "../http";
import { newSimulation, simulationBusy, snapshot, type Simulation } from "./simulation";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ModelMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; reasoning_content?: string }
  | { role: "tool"; tool_call_id: string; content: string };

type Turn = { modelId: string; messages: ModelMessage[] };
export type ActiveRun = Turn & {
  reasoning?: ReasoningOption;
  userTextLength?: number;
  modelCalls: number;
  elapsedMs?: number;
  focusNodeId?: string;
  toolBatch?: { modelId: string; results: ModelMessage[]; index: number };
  waiting?: { pending: PendingQuestions; callId: string; startedAt: number; answers?: QuestionAnswers };
};

export type Conversation = {
  id: string;
  session: string;
  updatedAt: number;
  title: string;
  busy: boolean;
  turns: Turn[];
  history: ConversationDetail["turns"];
  canvas: ResearchCanvas;
  simulation?: Simulation;
  modelSelection?: ModelSelection;
  sources: Map<string, ResearchSource>;
  run?: ActiveRun;
  activeRequest?: { id: string; stop: AbortController };
};

const state = globalThis as typeof globalThis & { pathLabConversations?: Map<string, Conversation> };
const conversations = state.pathLabConversations ??= new Map();
const retentionMs = 8 * 60 * 60 * 1_000;

function pruneConversations() {
  const now = Date.now();
  for (const [key, value] of conversations) {
    if (!value.busy && !simulationBusy(value.simulation) && now - value.updatedAt > retentionMs) conversations.delete(key);
  }
}

// Upgrade live conversations kept by Next.js across development reloads.
function initialize(conversation: Conversation) {
  if (!conversation.history) {
    const id = conversation.id;
    conversation.history = conversation.turns.flatMap((turn, index) => {
      const messages: ModelMessage[] = Array.isArray(turn) ? turn : turn.messages;
      const user = messages.find((message) => message.role === "user");
      if (typeof user?.content !== "string") return [];
      const events: ConversationDetail["turns"][number]["events"] = [{ type: "run.start", conversationId: id }];
      for (const [position, message] of messages.entries()) {
        if (message.role === "assistant" && message.content) {
          events.push({ type: "assistant.delta", id: `legacy-${index}-${position}`, text: message.content });
        }
      }
      events.push({ type: "run.end" });
      return [{ message: user.content, events }];
    });
    const idea = conversation.history[0]?.message ?? "研究";
    conversation.title = defaultResearchTitle(idea);
    conversation.sources = new Map();
  }
  return conversation;
}

export function findConversation(session: string, id: unknown) {
  pruneConversations();
  const conversation = typeof id === "string" ? conversations.get(id) : undefined;
  if (!conversation || conversation.session !== session) {
    throw new ApiError(404, "conversation_missing", "这条研究记录已失效或已删除。");
  }
  return initialize(conversation);
}

export function assertIdle(conversation: Conversation) {
  if (conversation.busy) throw new ApiError(409, "conversation_busy", "这条研究正在运行。");
}

export function createConversation(session: string, idea: string, mode?: "simulation") {
  pruneConversations();
  if (conversations.size >= 64) {
    const oldest = [...conversations.values()].filter((value) => !value.busy && !value.run?.waiting && !simulationBusy(value.simulation))
      .sort((a, b) => a.updatedAt - b.updatedAt)[0];
    if (!oldest) throw new ApiError(503, "probe_busy", "当前运行较多，请稍后重试。");
    conversations.delete(oldest.id);
  }
  const conversation: Conversation = {
    id: randomUUID(), session, updatedAt: Date.now(), title: defaultResearchTitle(idea), busy: false,
    turns: [], history: [], canvas: emptyCanvas(idea), sources: new Map(),
    ...(mode === "simulation" && { simulation: newSimulation(idea) }),
  };
  conversations.set(conversation.id, conversation);
  return conversation;
}

export function summarize(conversation: Conversation): ConversationSummary {
  const { id, title, updatedAt, busy, run } = conversation;
  return { id, title, updatedAt, status: busy ? "running" : run?.waiting ? "waiting" : "ready" };
}

export function listConversations(session: string) {
  pruneConversations();
  return [...conversations.values()].filter((conversation) => conversation.session === session)
    .map((conversation) => summarize(initialize(conversation))).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function conversationDetail(conversation: Conversation): ConversationDetail {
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
    ...summarize(conversation), canvas: conversation.canvas, turns: history, modelSelection: selection,
    activeRunId: conversation.activeRequest?.id,
    ...(conversation.simulation && { simulation: snapshot(conversation.simulation) }),
  };
}

export function deleteConversation(conversation: Conversation) {
  assertIdle(conversation);
  if (simulationBusy(conversation.simulation)) throw new ApiError(409, "simulation_busy", "等这一幕处理完再删除预演。");
  conversations.delete(conversation.id);
}
