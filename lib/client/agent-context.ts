import { modelResponseParts, record, responseMessage, thinkingText, type AssistantText, type Call, type ModelCall } from "@/lib/client/call-utils";

export type SegmentKind = "system" | "user" | "injection" | "thought" | "tool" | "call" | "answer" | "tools";
export type SegmentDiff = "same" | "added";

export type ContextSegment = {
  key: string;
  kind: SegmentKind;
  label: string;
  detail?: string;
  bytes: number;
  content: unknown;
  historical?: boolean;
  unavailable?: boolean;
  messageIndex: number;
  diff: SegmentDiff;
};

export type ContextSnapshot = {
  call: ModelCall;
  segments: ContextSegment[];
  output: ContextSegment[];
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

function segment(key: string, kind: SegmentKind, label: string, content: unknown, detail?: string, messageIndex = -1,
  historical = false): ContextSegment {
  return { key, kind, label: historical ? `历史 · ${label}` : label, content, detail, bytes: jsonBytes(content),
    messageIndex, historical, diff: "same" };
}

function systemSegment(entry: Record<string, unknown>, messageIndex: number): ContextSegment {
  const unavailable = entry.contentUnavailable === true;
  const content = unavailable ? undefined : entry.content;
  return { key: "system", kind: "system", label: "系统提示词", content, bytes: jsonBytes(content),
    ...(unavailable && { unavailable: true, detail: "未保存" }), messageIndex, diff: "same" };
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

function toolCallDetail(calls: unknown[], label: (call: unknown) => string) {
  const counts = new Map<string, number>();
  for (const call of calls) {
    const name = label(call);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return Array.from(counts, ([name, amount]) => amount > 1 ? `${name} ×${amount}` : name).join(" · ");
}

function assistantSegments(key: string, { thought, content, toolCalls, callsDetail }: {
  thought?: string; content?: unknown; toolCalls: unknown[]; callsDetail?: string;
}, messageIndex = -1, historical = false) {
  const segments: ContextSegment[] = [];
  if (thought) segments.push(segment(`${key}:thought`, "thought", "模型思考", thought, preview(thought), messageIndex, historical));
  if (toolCalls.length) {
    segments.push(segment(`${key}:call`, "call", "模型发起工具调用", toolCalls, callsDetail, messageIndex, historical));
  }
  if (typeof content === "string" && content.trim()) {
    segments.push(segment(`${key}:answer`, "answer", "模型回复", content, preview(content), messageIndex, historical));
  }
  return segments;
}

function turnOutputSegments(call: ModelCall, turn: TurnLike, presentation?: ContextPresentation) {
  const models = turn.entries.filter((entry) => entry.kind === "model");
  // 没有输入快照的旧录制，仍可按请求顺序展示留下来的思考、工具与回复。
  const shown = snapshotMessages(call).length ? [call] : models;
  const labels = new Map(turn.entries.flatMap((entry) => entry.kind === "tool" && entry.label ? [[entry.callId, entry.label] as const] : []));
  const output = shown.flatMap((model) => {
    const { thought, content, toolCalls, fallbackCalls } = modelResponseParts(model, turn.entries);
    const calls = [...(toolCalls ?? []), ...fallbackCalls.map(({ callId, name, input }) => ({ id: callId, name, input }))];
    const names = toolCallDetail(calls, (value) => {
      const tool = record(value);
      const name = String(record(tool?.function)?.name ?? tool?.name ?? "工具");
      return labels.get(String(tool?.id)) ?? presentation?.toolName?.(name) ?? name;
    });
    return assistantSegments(`output:${model.id}`, { thought, content, toolCalls: calls,
      callsDetail: fallbackCalls.length ? `${names} · 含工具回执` : names });
  });

  // 写稿确认和推荐卡的提示随对话保存，来源可以是工具回执或应用生成的文本。
  const last = models.at(-1);
  if (last && shown.at(-1) === last) {
    const hasModelReply = output.some(({ key }) => key === `output:${last.id}:answer`);
    const knownIds = new Set(turn.entries.flatMap((entry) => entry.kind !== "assistant" ? [entry.id] : []));
    const toolIds = new Set(turn.entries.flatMap((entry) => entry.kind === "tool" && entry.modelId === last.id ? [entry.id] : []));
    const text = turn.entries.flatMap((entry) => entry.kind === "assistant" &&
      (toolIds.has(entry.id) || (!hasModelReply && !knownIds.has(entry.id))) ? [entry.text] : []).join("");
    if (text.trim()) output.push(segment("output:conversation", "answer", "对话回复", text, preview(text)));
  }
  return output;
}

/** 轮结束时的最后一条模型请求，就是这一轮的最终上下文快照。 */
export function turnSnapshot(turn: TurnLike) {
  const models = turn.entries.filter((entry): entry is ModelCall => entry.kind === "model");
  return models.findLast((call) => snapshotMessages(call).length > 0) ?? models.at(-1);
}

export function snapshotMessages(call: ModelCall) {
  const messages = record(call.input)?.messages;
  return Array.isArray(messages) ? messages : [];
}

function messageKey(message: unknown) {
  const entry = record(message);
  if (!entry) return JSON.stringify(message);
  const parts = [String(entry.role ?? ""), String(entry.content ?? "")];
  if (Array.isArray(entry.tool_calls)) parts.push(JSON.stringify(entry.tool_calls));
  if (entry.tool_call_id !== undefined) parts.push(String(entry.tool_call_id));
  if (typeof entry.reasoning_content === "string") parts.push(JSON.stringify({ reasoning_content: entry.reasoning_content }));
  return parts.join("\u0000");
}

function commonPrefix(left: unknown[], right: unknown[]) {
  const limit = Math.min(left.length, right.length);
  let index = 0;
  while (index < limit && messageKey(left[index]) === messageKey(right[index])) index += 1;
  return index;
}

function historyEnd(call: ModelCall, messages: unknown[], message: string | undefined, presentation: ContextPresentation) {
  const start = Number(record(messages[0])?.role === "system");
  const index = start + (call.historyLength ?? -1);
  if (index >= start && record(messages[index])?.role === "user") return index;
  const text = message?.trim();
  let lastUser = -1;
  for (let index = messages.length - 1; index >= start; index -= 1) {
    const entry = record(messages[index]);
    if (entry?.role !== "user" || presentation.isRuntimeNote?.(entry.content) || presentation.checkpoint?.(entry.content)) continue;
    if (lastUser < 0) lastUser = index;
    if (!text || String(entry.content ?? "").startsWith(text)) return index;
  }
  return lastUser;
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
  const labels = new Map((turn.entries ?? []).flatMap((entry) =>
    entry.kind === "tool" && entry.label ? [[entry.callId, entry.label] as const] : []));
  const toolLabel = (id: unknown) => {
    const callId = String(id);
    const name = toolNames.get(callId) ?? "工具";
    return labels.get(callId) ?? presentation.toolName?.(name) ?? name;
  };
  const pushAssistant = (entry: Record<string, unknown>, index: number, historical = false) => {
    const toolCalls = Array.isArray(entry.tool_calls) ? entry.tool_calls : [];
    segments.push(...assistantSegments(`assistant:${index}`, {
      thought: thinkingText(entry), content: entry.content, toolCalls,
      callsDetail: toolCallDetail(toolCalls, (tool) => toolLabel(record(tool)?.id)),
    }, index, historical));
  };

  const system = record(messages[0]);
  const start = system?.role === "system" ? 1 : 0;
  if (system?.role === "system") segments.push(systemSegment(system, 0));

  const userIndex = historyEnd(call, messages, turn.message, presentation);
  for (let index = start; index < userIndex; index += 1) {
    const entry = record(messages[index]);
    const checkpoint = presentation.checkpoint?.(entry?.content);
    if (checkpoint) {
      segments.push(segment(`history:${index}`, "injection", checkpoint.label, messages[index], checkpoint.detail, index, true));
    } else if (entry?.role === "user") {
      segments.push(segment(`history:${index}`, "user", "用户", messages[index], preview(entry.content), index, true));
    } else if (entry?.role === "assistant") {
      pushAssistant(entry, index, true);
    } else {
      segments.push(segment(`history:${index}`, "tool", "工具结果", messages[index], toolDetail(entry?.content, presentation), index, true));
    }
  }

  const current = record(messages[userIndex]);
  const content = typeof current?.content === "string" ? current.content : "";
  const source = turn.message?.trim() ?? "";
  const userText = source && content.startsWith(source) ? source : content;
  if (current?.role === "user") segments.push(segment("user", "user", "本轮消息", userText, preview(source || userText), userIndex));
  const rest = content.slice(userText.length);
  if (rest.trim()) {
    const annotations = presentation.splitUserSuffix?.(rest) ?? [{ key: "note:0", label: "系统补充", content: rest.trim(), detail: undefined }];
    for (const { key, label, content: annotation, detail } of annotations) {
      segments.push(segment(key, "injection", label, annotation, detail, userIndex));
    }
  }

  let tools = 0;
  let checkpoints = 1;
  for (let index = Math.max(start, userIndex + 1); index < messages.length; index += 1) {
    const entry = record(messages[index]);
    const checkpoint = presentation.checkpoint?.(entry?.content);
    if (entry?.role === "user" && checkpoint) {
      segments.push(segment(`checkpoint:${checkpoints++}`, "injection", checkpoint.label, messages[index], checkpoint.detail, index));
    } else if (entry?.role === "user") {
      segments.push(segment(`note:${index}`, "injection", "系统补充", messages[index], preview(entry.content), index));
    } else if (entry?.role === "tool") {
      const name = toolLabel(entry.tool_call_id);
      segments.push(segment(`tool:${tools++}`, "tool", `工具结果 · ${name}`, messages[index], toolDetail(entry.content, presentation), index));
    } else if (entry?.role === "assistant") {
      pushAssistant(entry, index);
    }
  }

  if (body?.tools !== undefined) {
    segments.push(segment("tools", "tools", "工具定义", body.tools, `${Array.isArray(body.tools) ? body.tools.length : 0} 个`));
  }
  return segments;
}

/** 第 0 轮：还没有对话，只有系统提示词和工具定义。 */
export function initialSnapshot(call: ModelCall): ContextSnapshot {
  const body = record(call.input);
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const segments: ContextSegment[] = [];
  const system = record(messages[0]);
  if (system?.role === "system") segments.push(systemSegment(system, 0));
  if (body?.tools !== undefined) {
    segments.push({ key: "tools", kind: "tools", label: "工具定义",
      detail: `${Array.isArray(body.tools) ? body.tools.length : 0} 个`,
      bytes: jsonBytes(body.tools), content: body.tools, messageIndex: -1, diff: "same" });
  }
  return { call, segments, output: [], messages: system?.role === "system" ? messages.slice(0, 1) : [], totalBytes: segments.reduce((sum, segment) => sum + segment.bytes, 0),
    removed: 0, rewritten: false };
}

/** 两次快照的公共消息前缀原样保留，其后都是这一轮新增的内容。 */
export function diffSegments(current: ContextSegment[], previous: ContextSegment[], prefixLength: number) {
  const oldTools = previous.find(({ kind }) => kind === "tools");
  const oldSystem = previous.find(({ kind }) => kind === "system");
  return current.map((segment): ContextSegment => {
    if (segment.kind === "tools") return JSON.stringify(oldTools?.content) === JSON.stringify(segment.content) ? segment : { ...segment, diff: "added" };
    if (segment.kind === "system") return oldSystem?.content === segment.content ? segment : { ...segment, diff: "added" };
    return segment.messageIndex >= 0 && segment.messageIndex < prefixLength ? segment : { ...segment, diff: "added" };
  });
}

export function buildAgentSnapshot(call: ModelCall, turn: TurnLike, previous?: ContextSnapshot,
  presentation?: ContextPresentation): ContextSnapshot {
  const segments = agentContextSegments(call, turn, presentation);
  const messages = snapshotMessages(call);
  const previousMessages = [...(previous?.messages ?? [])];
  // 上一轮的回复只有出现在本轮请求里时，才视为保留的上下文。
  const reply = previousMessages.some((message) => record(message)?.role === "user") && previous &&
    !previous.call.error && responseMessage(previous.call.output);
  if (reply && typeof reply.content === "string" && reply.content && !reply.tool_calls) {
    previousMessages.push({ ...reply, role: "assistant" });
  }
  const first = Number(record(messages[0])?.role === "system");
  const priorFirst = Number(record(previousMessages[0])?.role === "system");
  const prefixLength = first + commonPrefix(messages.slice(first), previousMessages.slice(priorFirst));
  const currentKeys = new Set(messages.map(messageKey));
  const removed = (previous?.messages ?? []).filter((message) => record(message)?.role !== "system" && !currentKeys.has(messageKey(message))).length;
  const comparable = Boolean(previous?.segments.length && !previous.call.inputPreview && !call.inputPreview);
  return {
    call,
    segments: comparable && previous ? diffSegments(segments, previous.segments, prefixLength) : segments,
    output: turnOutputSegments(call, turn, presentation),
    messages,
    totalBytes: segments.reduce((sum, segment) => sum + segment.bytes, 0),
    removed: comparable && messages.length ? removed : 0,
    rewritten: Boolean(comparable && messages.length && previous && previous.call.name !== call.name && removed > 0),
  };
}
