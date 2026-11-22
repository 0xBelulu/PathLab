import type { CanvasSubmission } from "./canvas-interactions";
import type { ModelSelection, ReasoningOption } from "./model-options";
import type { SimulationView } from "./simulation";
import type { ExperienceCollection, ExperienceDraftPath } from "./experiences";
import type { PendingQuestions, ResearchCanvas } from "./research-document";
import type { ModelCost, PromptCache } from "./model-usage";

export type ProbeError = { code: string; message: string };

export type ContextBytes = {
  system: number;
  history: number;
  user: number;
  workbench: number;
  exchange: number;
  tools: number;
};

export type CardDraftField = "sourceRef" | "title" | "nickname" | "personLabel" | "gender" | "tags"
  | "identity" | "summary" | "relevance" | "sections";

export type CardDraftProgress = {
  argumentChars: number;
  groups: number;
  people: number;
  operation?: "groups" | "update" | "remove" | "questions" | "experiments" | "thoughts" | "layout";
  group?: number;
  person?: number;
  section?: number;
  field?: CardDraftField;
  experiments?: number;
  experiment?: number;
  experimentField?: "title" | "description" | "inputs" | "outputs";
  questions?: number;
  question?: number;
  thoughts?: number;
};

export type ModelStreamEvent = {
  type: "model.stream";
  id: string;
  update:
    | { kind: "reasoning"; text: string }
    | { kind: "phase"; phase: "answer" | "tool_arguments" | "finishing" }
    | { kind: "card_progress"; index: number; progress: CardDraftProgress; paths?: ExperienceDraftPath[] }
    | { kind: "question_draft"; index: number }
    | { kind: "continuation_draft"; index: number };
};

export type ProbeEvent =
  | { type: "run.start"; conversationId: string; runId?: string; message?: string; canvasSubmission?: CanvasSubmission }
  | { type: "model.start"; id: string; model: string; input: unknown; reasoning?: ReasoningOption; role?: "main"; contextBytes?: ContextBytes }
  | { type: "model.finish"; id: string; output?: unknown; error?: ProbeError; durationMs: number; httpStatus?: number; finishReason?: string; cache?: PromptCache; cost?: ModelCost | null }
  | { type: "assistant.delta"; id: string; text: string }
  | ModelStreamEvent
  | { type: "tool.start"; id: string; modelId: string; callId: string; name: string; input: unknown }
  | { type: "tool.finish"; id: string; output?: unknown; error?: ProbeError; durationMs: number }
  | { type: "canvas.update"; canvas: ResearchCanvas }
  | { type: "simulation.update"; simulation: SimulationView }
  | { type: "experiences.update"; experiences: ExperienceCollection; conversation?: ConversationSummary }
  | ({ type: "run.waiting"; elapsedMs?: number } & PendingQuestions)
  | { type: "run.end"; elapsedMs?: number }
  | { type: "run.stopped"; elapsedMs?: number }
  | { type: "run.error"; error: ProbeError; elapsedMs?: number };

export type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: number;
  revision: number;
  status: "ready" | "running" | "waiting";
};

export type ConversationDetail = ConversationSummary & {
  canvas: ResearchCanvas;
  simulation?: SimulationView;
  experiences?: ExperienceCollection;
  modelSelection?: ModelSelection;
  activeRunId?: string;
  hasReplay?: boolean;
  turns: { message: string; events: ProbeEvent[] }[];
};
