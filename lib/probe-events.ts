import type { ModelSelection, ReasoningOption } from "./model-options";
import type { PendingQuestions, ResearchCanvas } from "./research-document";

export type ProbeError = { code: string; message: string };

export type ProbeEvent =
  | { type: "run.start"; conversationId: string; runId?: string }
  | { type: "model.start"; id: string; model: string; input: unknown; reasoning?: ReasoningOption }
  | { type: "model.finish"; id: string; output?: unknown; error?: ProbeError; durationMs: number; httpStatus?: number; finishReason?: string }
  | { type: "assistant.delta"; id: string; text: string }
  | { type: "tool.start"; id: string; modelId: string; callId: string; name: string; input: unknown }
  | { type: "tool.finish"; id: string; output?: unknown; error?: ProbeError; durationMs: number }
  | { type: "canvas.update"; canvas: ResearchCanvas }
  | ({ type: "run.waiting"; elapsedMs?: number } & PendingQuestions)
  | { type: "run.end"; elapsedMs?: number }
  | { type: "run.stopped"; elapsedMs?: number }
  | { type: "run.error"; error: ProbeError; elapsedMs?: number };

export type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: number;
  status: "ready" | "running" | "waiting";
};

export type ConversationDetail = ConversationSummary & {
  canvas: ResearchCanvas;
  modelSelection?: ModelSelection;
  activeRunId?: string;
  turns: { message: string; events: ProbeEvent[] }[];
};
