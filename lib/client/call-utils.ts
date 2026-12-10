import { archivedContinuationTool, toolNames } from "@/lib/tool-names";
import type { CardDraftProgress, ContextBytes, ModelStreamEvent, ProbeError } from "@/lib/probe-events";
import { asRecord as record } from "@/lib/json";
import type { ReasoningOption } from "@/lib/model-options";
import type { ModelCost, ModelUsage, PromptCache } from "@/lib/model-usage";

export { record };

type CallTrace = {
  id: string;
  name: string;
  input: unknown;
  output?: unknown;
  error?: ProbeError;
  durationMs?: number;
  interrupted?: boolean;
};

export type ModelDraft =
  | { kind: "cards"; progress: CardDraftProgress }
  | { kind: "question" }
  | { kind: "continuation" };

export type CanvasDraftKind = "question" | "thought" | "experiment" | "note" | "continuation";
export type CanvasDraft = { kind: CanvasDraftKind; beforeGroups: boolean };
// 画布占位的完整观察记录。回放拖动进度条时会从头重放事件，因此必须作为事件状态累计，
// 不能留在组件内部，否则跳过的时机就会丢掉已经出现过的占位。
export type CanvasDrafts = { kinds: CanvasDraft[]; revision: number; groupsSeen: boolean };

function draftFallbackKind(progress?: CardDraftProgress): Exclude<CanvasDraftKind, "continuation"> | undefined {
  if (!progress || progress.operation === "update" || progress.operation === "remove" || progress.operation === "layout") return;
  const { operation, thoughts, questions, experiments, notes, groups, people } = progress;
  if (operation === "notes" || (!operation && notes && !groups && !people)) return "note";
  if (operation === "thoughts" || (!operation && thoughts && !questions && !experiments && !groups && !people)) return "thought";
  if (operation === "questions" || (!operation && questions && !experiments && !groups && !people)) return "question";
  if (operation === "experiments" || (!operation && experiments)) return "experiment";
}

export function observeCardProgress(state: CanvasDrafts | undefined, progress: CardDraftProgress, revision: number): CanvasDrafts | undefined {
  if (progress.operation === "continuations" || progress.continuations) state = addContinuationDraft(state, revision);
  const groupsSeen = Boolean(state?.groupsSeen) || progress.operation === "groups";
  const kind = draftFallbackKind(progress);
  if (!kind) {
    return groupsSeen === state?.groupsSeen ? state
      : { kinds: state?.kinds ?? [], revision: state?.revision ?? revision, groupsSeen };
  }
  const kinds = state?.kinds ?? [];
  return {
    kinds: kinds.some((entry) => entry.kind === kind) ? kinds : [...kinds, { kind, beforeGroups: !groupsSeen }],
    revision, groupsSeen,
  };
}

export function addContinuationDraft(state: CanvasDrafts | undefined, revision: number): CanvasDrafts {
  const kinds = state?.kinds ?? [];
  if (state && kinds.some(({ kind }) => kind === "continuation")) {
    return state.revision === revision ? state : { ...state, revision };
  }
  return {
    kinds: [...kinds, { kind: "continuation", beforeGroups: false }],
    revision, groupsSeen: Boolean(state?.groupsSeen),
  };
}

export type ModelCall = CallTrace & {
  kind: "model";
  streamedThought?: string;
  streamPhase?: Extract<ModelStreamEvent["update"], { kind: "phase" }>["phase"];
  drafts?: Record<number, ModelDraft>;
  httpStatus?: number;
  finishReason?: string;
  reasoning?: ReasoningOption;
  contextBytes?: ContextBytes;
  historyLength?: number;
  inputPreview?: boolean;
  cache?: PromptCache;
  usage?: ModelUsage;
  cost?: ModelCost;
};

export type ToolCall = CallTrace & {
  kind: "tool";
  modelId: string;
  callId: string;
  label?: string;
};

export type ToolCallView = Omit<ToolCall, "modelId" | "callId">;
export type Call = ModelCall | ToolCall;
export type AssistantText = { kind: "assistant"; id: string; text: string };
export type CallState = "running" | "done" | "failed" | "muted";

export function responseMessage(output: unknown) {
  const choices = record(output)?.choices;
  const first = Array.isArray(choices) ? record(choices[0]) : undefined;
  return record(first?.message);
}

export function thinkingText(message: ReturnType<typeof responseMessage>) {
  const text = message?.reasoning_content;
  return typeof text === "string" && text.trim() ? text : undefined;
}

export function modelThought(call: ModelCall) {
  return thinkingText(responseMessage(call.output)) ?? call.streamedThought;
}

export function modelResponseParts(call: ModelCall, entries: readonly (Call | AssistantText)[]) {
  const message = responseMessage(call.output);
  const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : undefined;
  const outputIds = new Set(toolCalls?.map((tool) => record(tool)?.id));
  const fallbackCalls = entries.filter((entry): entry is ToolCall =>
    entry.kind === "tool" && entry.modelId === call.id && !outputIds.has(entry.callId));
  const content = typeof message?.content === "string" && message.content ? message.content
    : entries.flatMap((entry) => entry.kind === "assistant" && entry.id === call.id ? [entry.text] : []).join("") || undefined;
  return { thought: modelThought(call), content, toolCalls, fallbackCalls };
}

export function toolLabel(call: ToolCallView) {
  const { name } = call;
  if (name === toolNames.readCanvas) return "读取画布";
  if (name === toolNames.editCanvas) return record(call.input)?.writeMode === "preview" ? "试运行画布编辑" : "整理画布";
  if (name === archivedContinuationTool) return "留下继续邀请";
  const scope = record(call.input)?.scope ?? record(call.output)?.scope;
  if (scope === "web" || /(?:web|global)/i.test(call.name)) return "全网搜索";
  if (scope === "zhihu" || /zhihu/i.test(call.name)) return "知乎站内搜索";
  return call.name;
}

export function toolQuery(call: ToolCallView) {
  const input = record(call.input);
  return typeof input?.query === "string" ? input.query : "";
}

export function resultItems(output: unknown): unknown[] | undefined {
  const items = record(output)?.items;
  return Array.isArray(items) ? items : undefined;
}

export function elapsedLabel(ms: number) {
  if (ms < 1_000) return "不到 1 秒";
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

export function statusText(call: ModelCall | ToolCallView, ended: boolean) {
  if (call.error) return call.error.code.includes("timeout") ? "超时" : "失败";
  if (call.durationMs === undefined) return ended ? "中断" : "进行中";
  const output = call.kind === "tool" ? record(call.output) : undefined;
  if (output?.outcome === "preview") return output.valid ? "校验通过" : "校验有提示";
  if (output?.outcome === "rejected") return "整批未写入";
  if (Array.isArray(output?.warnings) && output.warnings.length) return "完成 · 有提示";
  const items = call.kind === "tool" ? resultItems(call.output) : undefined;
  return items ? `${items.length} 条结果` : "完成";
}

export function callState(call: ModelCall | ToolCallView, ended: boolean): CallState {
  if (call.error) return "failed";
  if (call.durationMs === undefined) return ended ? "muted" : "running";
  return "done";
}
