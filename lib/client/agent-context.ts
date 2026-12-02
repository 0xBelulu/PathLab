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
  unavailable?: boolean;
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
  entries: (Call | AssistantText)[];
};

type ContextAnnotation = { label: string; detail?: string };

export type ContextPresentation = {
  toolName?: (name: string) => string;
  toolResultDetail?: (body: Record<string, unknown>) => string | undefined;
  checkpoint?: (content: unknown) => ContextAnnotation | undefined;
  isRuntimeNote?: (content: unknown) => boolean;
  splitUserSuffix?: (suffix: string) => (ContextAnnotation & { key: string; content: unknown })[];
};

const encoder = new TextEncoder();
const bytesFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

function jsonBytes(value: unknown) {
  return encoder.encode(JSON.stringify(value) ?? "").length;
}

function systemSegment(message: unknown): ContextSegment {
  const entry = record(message);
  const unavailable = entry?.role === "system" && entry.contentUnavailable === true;
  const content = unavailable ? undefined : entry?.content ?? message;
  return { key: "system", kind: "system", label: "系统提示词", content, bytes: jsonBytes(content),
    ...(unavailable && { unavailable: true, detail: "未保存" }), messageIndex: 0, diff: "same" };
}

export function formatContextBytes(bytes: number) {
  return bytes < 1_024 ? `${bytes} B` : `${bytesFormat.format(bytes / 1_024)} KB`;
}

function preview(value: unknown, length = 32) {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > length ? line.slice(0, length) + "…" : line;
}

function toolDetail(content: unknown, presentation: ContextPresentation) {
  if (typeof content !== "string") return preview(content);
  try {
    const body = record(JSON.parse(content));
    if (body?.error) return "调用失败";
    return (body && presentation.toolResultDetail?.(body)) ?? preview(content);
  } catch {
    return preview(content);
  }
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

function historyEnd(call: ModelCall, messages: unknown[], message: string | undefined, presentation: ContextPresentation) {
  if (call.historyLength !== undefined && call.historyLength >= 0) return Math.min(1 + call.historyLength, messages.length - 1);
  const text = message?.trim();
  for (let index = messages.length - 1; index >= 1; index -= 1) {
    const entry = record(messages[index]);
    if (entry?.role !== "user" || presentation.isRuntimeNote?.(entry.content) || presentation.checkpoint?.(entry.content)) continue;
    if (!text || String(entry.content ?? "").startsWith(text)) return index;
  }
  return Math.min(1, Math.max(0, messages.length - 1));
}

/** 把一次请求的 messages 还原成可读的上下文段落。 */
export function agentContextSegments(call: ModelCall, turn: Partial<TurnLike> = {}, presentation: ContextPresentation = {}) {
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

  segments.push(systemSegment(messages[0]));

  const userIndex = historyEnd(call, messages, turn.message, presentation);
  for (let index = 1; index < userIndex; index += 1) {
    const entry = record(messages[index]);
    const checkpoint = presentation.checkpoint?.(entry?.content);
    if (checkpoint) {
      push(`history:${index}`, "history", `历史 · ${checkpoint.label}`, messages[index], checkpoint.detail, index);
    } else if (entry?.role === "user") {
      push(`history:${index}`, "history", "历史 · 用户", messages[index], preview(entry.content), index);
    } else if (entry?.role === "assistant") {
      const toolsCalled = Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0;
      push(`history:${index}`, "history", toolsCalled ? "历史 · 模型调用" : "历史 · 模型回复", messages[index],
        toolsCalled ? "发起工具调用" : preview(entry.content), index);
    } else {
      push(`history:${index}`, "history", "历史 · 工具结果", messages[index], toolDetail(entry?.content, presentation), index);
    }
  }

  const current = record(messages[userIndex]);
  const content = typeof current?.content === "string" ? current.content : "";
  const source = turn.message?.trim() ?? "";
  const userText = source && content.startsWith(source) ? source : content;
  if (userText) push("user", "user", "本轮消息", userText, preview(userText), userIndex);
  const rest = content.slice(userText.length);
  if (rest.trim()) {
    const annotations = presentation.splitUserSuffix?.(rest) ?? [{ key: "note:0", label: "系统补充", content: rest.trim(), detail: undefined }];
    for (const { key, label, content: annotation, detail } of annotations) {
      push(key, "injection", label, annotation, detail, userIndex);
    }
  }

  let tools = 0;
  let checkpoints = 1;
  const registeredLabels = new Map((turn.entries ?? []).flatMap((entry) =>
    entry.kind === "tool" && entry.label ? [[entry.callId, entry.label] as const] : []));
  const toolLabel = (id: unknown) => {
    const callId = String(id);
    const name = toolNames.get(callId) ?? "工具";
    return registeredLabels.get(callId) ?? presentation.toolName?.(name) ?? name;
  };
  for (let index = userIndex + 1; index < messages.length; index += 1) {
    const entry = record(messages[index]);
    const checkpoint = presentation.checkpoint?.(entry?.content);
    if (entry?.role === "user" && checkpoint) {
      push(`checkpoint:${checkpoints++}`, "injection", checkpoint.label, messages[index], checkpoint.detail, index);
    } else if (entry?.role === "user") {
      push(`note:${index}`, "injection", "系统补充", messages[index], preview(entry.content), index);
    } else if (entry?.role === "tool") {
      const name = toolLabel(entry.tool_call_id);
      push(`tool:${tools++}`, "tool", `工具结果 · ${name}`, messages[index], toolDetail(entry.content, presentation), index);
    } else if (entry?.role === "assistant") {
      if (Array.isArray(entry.tool_calls) && entry.tool_calls.length) {
        const counts = new Map<string, number>();
        for (const value of entry.tool_calls) {
          const name = toolLabel(record(value)?.id);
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
    segments.push(systemSegment(messages[0]));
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

export function buildAgentSnapshot(call: ModelCall, turn: TurnLike, previous?: ContextSnapshot,
  presentation?: ContextPresentation): ContextSnapshot {
  const segments = agentContextSegments(call, turn, presentation);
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
