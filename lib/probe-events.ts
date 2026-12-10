import type { CanvasActionRequest, CanvasSubmission } from "./canvas-interactions";
import type { ModelSelection, ReasoningOption } from "./model-options";
import type { ExperienceCollection, ExperienceDraftPath } from "./experiences";
import type { MessageQuote } from "./message-quotes";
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
  operation?: "groups" | "update" | "remove" | "questions" | "experiments" | "thoughts" | "notes" | "continuations" | "layout";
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
  notes?: number;
  note?: number;
  noteField?: "title" | "content";
  continuations?: number;
};

export type ModelStreamEvent = {
  type: "model.stream";
  id: string;
  update:
    | { kind: "reasoning"; text: string }
    | { kind: "phase"; phase: "answer" | "tool_arguments" | "finishing" }
    | { kind: "card_progress"; index: number; progress: CardDraftProgress; paths?: ExperienceDraftPath[] }
    | { kind: "continuation_draft"; index: number };
};

export type ProbeEvent =
  | { type: "run.start"; conversationId: string; runId?: string; message?: string; canvasSubmission?: CanvasSubmission;
      quotes?: MessageQuote[]; operationId?: string;
      turnRevision?: number; fork?: { branchId: string; turnIndex: number };
      resume?: { runId: string; discardedModelId?: string; handoff?: true } }
  | { type: "model.start"; id: string; model: string; input: unknown; inputPreview?: boolean; reasoning?: ReasoningOption; role?: "main"; contextBytes?: ContextBytes; historyLength?: number }
  | { type: "model.finish"; id: string; output?: unknown; error?: ProbeError; durationMs: number; httpStatus?: number; finishReason?: string; cache?: PromptCache; cost?: ModelCost | null }
  | { type: "assistant.delta"; id: string; text: string }
  | ModelStreamEvent
  | { type: "tool.start"; id: string; modelId: string; callId: string; name: string; label?: string; input: unknown }
  | { type: "tool.finish"; id: string; output?: unknown; error?: ProbeError; durationMs: number }
  | { type: "experiences.update"; experiences: ExperienceCollection; conversation?: ConversationSummary }
  | { type: "run.handoff"; runId: string; elapsedMs: number }
  | { type: "run.end"; elapsedMs?: number }
  | { type: "run.stopped"; elapsedMs?: number }
  | { type: "run.error"; error: ProbeError; elapsedMs?: number };

export type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: number;
  revision: number;
  status: "ready" | "running";
  atlas?: { slot: number; question: string };
};

export type ConversationDetail = ConversationSummary & {
  experiences?: ExperienceCollection;
  modelSelection?: ModelSelection;
  activeRunId?: string;
  resumableRunId?: string;
  hasReplay?: boolean;
  revertibleTurns?: number[];
  revertedAtRevision?: number;
  branchId?: string;
  turnVersions?: Record<number, TurnVersions>;
  otherBranches?: { id: string; title: string }[];
  turns: { message: string; events: ProbeEvent[] }[];
};

export type TurnVersions = { index: number; ids: string[] };

export type TurnInput = ({ message: string; canvasAction?: never } | { message?: never; canvasAction: CanvasActionRequest }) & { quotes?: MessageQuote[] };
export type ConversationRevert = { conversation: ConversationDetail; input: TurnInput };

export type ConversationPreview = {
  revision: number;
  experiences?: ExperienceCollection;
  turnCount: number;
};

export type ConversationStatus = {
  status: "ready" | "running";
  revision: number;
  activeRunId?: string;
};
