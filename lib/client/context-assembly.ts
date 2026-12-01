import { archivedContinuationTool, recordedToolName, toolNames } from "@/lib/tool-names";
import type { CanvasSubmission } from "@/lib/canvas-interactions";
import { record, responseMessage, type AssistantText, type Call, type ModelCall } from "@/lib/client/call-utils";

export type SegmentKind = "system" | "history" | "user" | "injection" | "tool" | "call" | "answer" | "tools";
export type SegmentDiff = "same" | "added";

export type ContextSegment = {
  key: string;
  kind: SegmentKind;
  label: string;
  detail?: string;
  bytes: number;
  content: unknown;
  messageIndex: number;
  diff: SegmentDiff;
};

export type ContextSnapshot = {
  call: ModelCall;
  segments: ContextSegment[];
  messages: unknown[];
  totalBytes: number;
  removed: number;
  rewritten: boolean;
};

type TurnLike = {
  message?: string;
  canvasSubmission?: CanvasSubmission;
  entries: (Call | AssistantText)[];
};

const checkpointMark = "【画布状态】";
const encoder = new TextEncoder();
const bytesFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

function jsonBytes(value: unknown) {
  return encoder.encode(JSON.stringify(value) ?? "").length;
}

export function formatContextBytes(bytes: number) {
  return bytes < 1_024 ? `${bytes} B` : `${bytesFormat.format(bytes / 1_024)} KB`;
}

function preview(value: unknown, length = 32) {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > length ? line.slice(0, length) + "…" : line;
}

function toolDetail(content: unknown) {
  if (typeof content !== "string") return preview(content);
  try {
    const body = record(JSON.parse(content));
    if (body?.error) return "调用失败";
    if (Array.isArray(body?.notes) && body.notes.length) {
      const people = Array.isArray(body.items) && body.items.length;
      return `${people ? `${people} 张人物卡片 · ` : ""}${body.notes.length} 份参考文档`;
    }
    if (Array.isArray(body?.items)) return `${body.items.length} 条结果`;
    if (body?.outcome === "rejected") return "整批未写入";
    if (body?.outcome === "preview") return body.valid ? "校验通过" : "校验有提示";
    if (Array.isArray(body?.changes)) return `写入 ${body.changes.length} 项`;
    return preview(content);
  } catch {
    return preview(content);
  }
}

function toolName(rawName: string) {
  const name = recordedToolName(rawName);
  if (name === toolNames.searchZhihu) return "知乎搜索";
  if (name === toolNames.searchWeb) return "全网搜索";
  if (name === toolNames.readCanvas) return "读取画布";
  if (name === toolNames.editCanvas) return "整理画布";
  if (name === archivedContinuationTool) return "继续邀请";
  return name;
}

function checkpointRevision(content: unknown) {
  if (typeof content !== "string" || !content.startsWith(checkpointMark)) return;
  try {
    const revision = record(JSON.parse(content.slice(checkpointMark.length).trim()))?.revision;
    return typeof revision === "number" ? revision : undefined;
  } catch {
    return;
  }
}

function isRuntimeMessage(content: unknown) {
  return typeof content === "string" && content.startsWith("【");
}

/** 轮结束时的最后一条模型请求，就是这一轮的最终上下文快照。 */
export function turnSnapshot(turn: TurnLike) {
  const models = turn.entries.filter((entry): entry is ModelCall => entry.kind === "model");
  return models.findLast((call) => Array.isArray(record(call.input)?.messages)) ?? models.at(-1);
}

/** 请求正文加上该次请求的最终回复，构成下一轮实际继承的消息序列。 */
export function snapshotMessages(call: ModelCall) {
  const body = record(call.input);
  const messages = Array.isArray(body?.messages) ? [...body.messages] : [];
  const message = responseMessage(call.output);
  if (message && !Array.isArray(message.tool_calls) && typeof message.content === "string" && message.content) {
    messages.push({ role: "assistant", content: message.content });
  }
  return messages;
}

function messageKey(message: unknown) {
  const entry = record(message);
  if (!entry) return JSON.stringify(message);
  const parts = [String(entry.role ?? ""), String(entry.content ?? "")];
  if (Array.isArray(entry.tool_calls)) parts.push(JSON.stringify(entry.tool_calls));
  if (entry.tool_call_id !== undefined) parts.push(String(entry.tool_call_id));
  return parts.join("\u0000");
}

function commonPrefix(left: unknown[], right: unknown[]) {
  const limit = Math.min(left.length, right.length);
  let index = 0;
  while (index < limit && messageKey(left[index]) === messageKey(right[index])) index += 1;
  return index;
}

function historyEnd(call: ModelCall, messages: unknown[], message?: string) {
  if (call.historyLength !== undefined && call.historyLength >= 0) return Math.min(1 + call.historyLength, messages.length - 1);
  const text = message?.trim();
  for (let index = messages.length - 1; index >= 1; index -= 1) {
    const entry = record(messages[index]);
    if (entry?.role !== "user" || checkpointRevision(entry.content) !== undefined || isRuntimeMessage(entry.content)) continue;
    if (!text || String(entry.content ?? "").startsWith(text)) return index;
  }
  return Math.min(1, Math.max(0, messages.length - 1));
}

/** 把一次请求的 messages 还原成可读的上下文段落。 */
export function contextSegments(call: ModelCall, turn: Pick<TurnLike, "message"> = {}) {
  const body = record(call.input);
  const messages = snapshotMessages(call);
  if (!messages.length) return [];
  const toolNames = new Map<string, string>();
  for (const message of messages) {
    const entry = record(message);
    if (entry?.role !== "assistant" || !Array.isArray(entry.tool_calls)) continue;
    for (const value of entry.tool_calls) {
      const tool = record(value);
      const name = record(tool?.function)?.name;
      if (typeof tool?.id === "string" && typeof name === "string") toolNames.set(tool.id, name);
    }
  }

  const segments: ContextSegment[] = [];
  const push = (key: string, kind: SegmentKind, label: string, content: unknown, detail?: string, messageIndex = -1) => {
    segments.push({ key, kind, label, detail, bytes: jsonBytes(content), content, messageIndex, diff: "same" });
  };

  push("system", "system", "系统提示词", record(messages[0])?.content ?? messages[0], undefined, 0);

  const userIndex = historyEnd(call, messages, turn.message);
  for (let index = 1; index < userIndex; index += 1) {
    const entry = record(messages[index]);
    const revision = checkpointRevision(entry?.content);
    if (revision !== undefined) {
      push(`history:${index}`, "history", "历史 · 画布索引", messages[index], `v${revision}`, index);
    } else if (entry?.role === "user") {
      push(`history:${index}`, "history", "历史 · 用户", messages[index], preview(entry.content), index);
    } else if (entry?.role === "assistant") {
      const toolsCalled = Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0;
      push(`history:${index}`, "history", toolsCalled ? "历史 · 模型调用" : "历史 · 模型回复", messages[index],
        toolsCalled ? "发起工具调用" : preview(entry.content), index);
    } else {
      push(`history:${index}`, "history", "历史 · 工具结果", messages[index], toolDetail(entry?.content), index);
    }
  }

  const current = record(messages[userIndex]);
  const content = typeof current?.content === "string" ? current.content : "";
  const source = turn.message?.trim() ?? "";
  const userText = source && content.startsWith(source) ? source : content;
  if (userText) push("user", "user", "本轮消息", userText, preview(userText), userIndex);
  const rest = content.slice(userText.length);
  if (rest) {
    const mark = rest.indexOf(checkpointMark);
    const origin = mark >= 0 ? rest.slice(0, mark) : rest;
    const checkpoint = mark >= 0 ? rest.slice(mark) : "";
    if (origin.trim()) push("origin", "injection", "继续邀请", origin.trim(), "系统补入", userIndex);
    if (checkpoint) push("checkpoint:0", "injection", "画布索引", checkpoint, `v${checkpointRevision(checkpoint) ?? "?"}`, userIndex);
  }

  let tools = 0;
  let checkpoints = 1;
  for (let index = userIndex + 1; index < messages.length; index += 1) {
    const entry = record(messages[index]);
    const revision = checkpointRevision(entry?.content);
    if (entry?.role === "user" && revision !== undefined) {
      push(`checkpoint:${checkpoints++}`, "injection", "画布索引", messages[index], `v${revision}`, index);
    } else if (entry?.role === "user") {
      push(`note:${index}`, "injection", "系统补充", messages[index], preview(entry.content), index);
    } else if (entry?.role === "tool") {
      const name = toolName(toolNames.get(String(entry.tool_call_id)) ?? "工具");
      push(`tool:${tools++}`, "tool", `工具结果 · ${name}`, messages[index], toolDetail(entry.content), index);
    } else if (entry?.role === "assistant") {
      if (Array.isArray(entry.tool_calls) && entry.tool_calls.length) {
        const counts = new Map<string, number>();
        for (const value of entry.tool_calls) {
          const name = toolName(toolNames.get(String(record(value)?.id)) ?? "工具");
          counts.set(name, (counts.get(name) ?? 0) + 1);
        }
        const detail = Array.from(counts, ([name, amount]) => amount > 1 ? `${name} ×${amount}` : name).join(" · ");
        push(`call:${index}`, "call", "模型发起工具调用", entry.tool_calls, detail, index);
        continue;
      }
      push(`answer:${index}`, "answer", "模型回复", messages[index], preview(entry.content), index);
    }
  }

  if (body?.tools !== undefined) {
    push("tools", "tools", "工具定义", body.tools, `${Array.isArray(body.tools) ? body.tools.length : 0} 个`);
  }
  return segments;
}

/** 第 0 轮：还没有对话，只有系统提示词和工具定义。 */
export function initialSnapshot(call: ModelCall): ContextSnapshot {
  const body = record(call.input);
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const segments: ContextSegment[] = [];
  if (messages[0] !== undefined) {
    const content = record(messages[0])?.content ?? messages[0];
    segments.push({ key: "system", kind: "system", label: "系统提示词",
      bytes: jsonBytes(content), content, messageIndex: 0, diff: "same" });
  }
  if (body?.tools !== undefined) {
    segments.push({ key: "tools", kind: "tools", label: "工具定义",
      detail: `${Array.isArray(body.tools) ? body.tools.length : 0} 个`,
      bytes: jsonBytes(body.tools), content: body.tools, messageIndex: -1, diff: "same" });
  }
  return { call, segments, messages: messages.slice(0, 1), totalBytes: segments.reduce((sum, segment) => sum + segment.bytes, 0),
    removed: 0, rewritten: false };
}

/** 两次快照的公共消息前缀原样保留，其后都是这一轮新增的内容。 */
export function diffSegments(current: ContextSegment[], previous: ContextSegment[], prefixLength: number) {
  const hasTools = previous.some(({ kind }) => kind === "tools");
  return current.map((segment): ContextSegment => {
    if (segment.kind === "tools") return hasTools ? segment : { ...segment, diff: "added" };
    return segment.messageIndex >= 0 && segment.messageIndex < prefixLength ? segment : { ...segment, diff: "added" };
  });
}

export function buildSnapshot(call: ModelCall, turn: TurnLike, previous?: ContextSnapshot): ContextSnapshot {
  const segments = contextSegments(call, turn);
  const messages = snapshotMessages(call);
  const previousMessages = previous?.messages ?? [];
  const prefixLength = previous ? commonPrefix(messages, previousMessages) : 0;
  const currentKeys = new Set(messages.map(messageKey));
  const removed = previousMessages.filter((message) => !currentKeys.has(messageKey(message))).length;
  return {
    call,
    segments: previous ? diffSegments(segments, previous.segments, prefixLength) : segments,
    messages,
    totalBytes: segments.reduce((sum, segment) => sum + segment.bytes, 0),
    removed,
    rewritten: Boolean(previous && previous.call.name !== call.name && removed > 0),
  };
}
