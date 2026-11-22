import type { CardDraftProgress, ContextBytes, ModelStreamEvent, ProbeError } from "@/lib/probe-events";
import type { ReasoningOption } from "@/lib/model-options";
import type { ModelCost, ModelUsage, PromptCache } from "@/lib/model-usage";
import type { UserQuestion } from "@/lib/research-document";

type CallTrace = {
  id: string;
  name: string;
  input: unknown;
  output?: unknown;
  error?: ProbeError;
  durationMs?: number;
};

export type ModelDraft =
  | { kind: "cards"; progress: CardDraftProgress }
  | { kind: "question" }
  | { kind: "continuation" };

export type CanvasDraftKind = "question" | "thought" | "experiment" | "continuation";
export type CanvasDraft = { kind: CanvasDraftKind; beforeGroups: boolean };
// 画布占位的完整观察记录。回放拖动进度条时会从头重放事件，因此必须作为事件状态累计，
// 不能留在组件内部，否则跳过的时机就会丢掉已经出现过的占位。
export type CanvasDrafts = { kinds: CanvasDraft[]; revision: number; groupsSeen: boolean };

function draftFallbackKind(progress?: CardDraftProgress): Exclude<CanvasDraftKind, "continuation"> | undefined {
  if (!progress || progress.operation === "update" || progress.operation === "remove" || progress.operation === "layout") return;
  const { operation, thoughts, questions, experiments, groups, people } = progress;
  return operation === "thoughts"
    || (!operation && thoughts && !questions && !experiments && !groups && !people) ? "thought"
    : operation === "questions"
      || (!operation && questions && !experiments && !groups && !people) ? "question"
      : operation === "experiments" || (!operation && experiments) ? "experiment"
        : undefined;
}

export function observeCardProgress(state: CanvasDrafts | undefined, progress: CardDraftProgress, revision: number): CanvasDrafts | undefined {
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
  return {
    kinds: kinds.some(({ kind }) => kind === "continuation") ? kinds
      : [...kinds, { kind: "continuation", beforeGroups: false }],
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
  cache?: PromptCache;
  usage?: ModelUsage;
  cost?: ModelCost;
};

export type ToolCall = CallTrace & {
  kind: "tool";
  modelId: string;
  callId: string;
  questions?: UserQuestion[];
};

export type Call = ModelCall | ToolCall;
export type AssistantText = { kind: "assistant"; id: string; text: string };
export type CallState = "running" | "done" | "failed" | "muted";

export function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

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

export function toolLabel(call: ToolCall) {
  if (call.name === "ask_user_questions") return "确认问题";
  if (call.name === "ask_canvas_question") return "在画布提问";
  if (call.name === "start_simulation") return "开始预演";
  if (call.name === "update_context") return "更新预演笔记";
  if (call.name === "read_path") return "读取一条路径";
  if (call.name === "read_experiences") return "读取画布";
  if (call.name === "edit_experiences") return record(call.input)?.writeMode === "preview" ? "试运行画布编辑" : "整理画布";
  if (call.name === "offer_continuation") return "留下继续邀请";
  if (call.name === "read_canvas") return "读取导图";
  if (call.name === "edit_canvas") return "编辑导图";
  if (call.name === "rewrite_canvas") return "重写导图";
  if (call.name === "upsert_document_block") return "更新文档";
  if (call.name === "remove_document_block") return "移除文档区块";
  const scope = record(call.input)?.scope ?? record(call.output)?.scope;
  if (scope === "web" || /(?:web|global)/i.test(call.name)) return "全网搜索";
  if (scope === "zhihu" || /zhihu/i.test(call.name)) return "知乎站内搜索";
  return call.name;
}

export function toolQuery(call: ToolCall) {
  const input = record(call.input);
  return typeof input?.query === "string" ? input.query : "";
}

export function resultItems(output: unknown): unknown[] | undefined {
  const items = record(output)?.items;
  return Array.isArray(items) ? items : undefined;
}

export function formatDuration(ms: number) {
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`;
}

export function elapsedLabel(ms: number) {
  if (ms < 1_000) return "不到 1 秒";
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

export function statusText(call: Call, ended: boolean) {
  if (call.error) return call.error.code.includes("timeout") ? "超时" : "失败";
  if (call.kind === "tool" && call.questions && !ended && call.durationMs === undefined) return "等待回答";
  if (call.durationMs === undefined) return ended ? "中断" : "进行中";
  const output = call.kind === "tool" ? record(call.output) : undefined;
  if (output?.outcome === "preview") return output.valid ? "校验通过" : "校验有提示";
  if (output?.outcome === "rejected") return "整批未写入";
  if (Array.isArray(output?.warnings) && output.warnings.length) return "完成 · 有提示";
  const items = call.kind === "tool" ? resultItems(call.output) : undefined;
  return items ? `${items.length} 条结果` : "完成";
}

export function callState(call: Call, ended: boolean): CallState {
  if (call.error) return "failed";
  if (call.durationMs === undefined) return ended ? "muted" : "running";
  return "done";
}
