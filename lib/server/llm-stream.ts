import { asRecord } from "./http";
import { invalidUpstream } from "./upstream";
import type { ToolCall } from "./agent/conversations";

export type ChatStreamDelta =
  | { kind: "reasoning"; text: string }
  | { kind: "tool"; index: number; name: string; arguments: string }
  | { kind: "answer" | "finishing" };
type ReceiveDelta = (delta: ChatStreamDelta) => void;

export function isEventStream(response: Response) {
  return response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "text/event-stream";
}

async function* eventData(body: ReadableStream<Uint8Array> | null) {
  if (!body) throw invalidUpstream("LLM");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fields: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let offset = 0;
      for (const match of buffer.matchAll(/\r\n|[\r\n]/g)) {
        const end = match.index + match[0].length;
        if (end === buffer.length && match[0] === "\r" && !done) break;
        const line = buffer.slice(offset, match.index);
        offset = end;
        if (!line && fields.length) {
          const data = fields.join("\n");
          fields = [];
          yield data;
        } else if (line === "data" || line.startsWith("data:")) {
          fields.push(line.slice(5).replace(/^ /, ""));
        }
      }
      if (done) return;
      buffer = buffer.slice(offset);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function mergeToolCalls(calls: Map<number, ToolCall>, fragments: unknown, onDelta?: ReceiveDelta) {
  if (fragments == null) return;
  if (!Array.isArray(fragments)) throw invalidUpstream("LLM");
  for (const fragment of fragments) {
    const part = asRecord(fragment);
    const index = part?.index;
    if (!part || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= 16 ||
      (part.type != null && part.type !== "function")) throw invalidUpstream("LLM");

    const call = calls.get(index) ?? { id: "", type: "function", function: { name: "", arguments: "" } };
    const fn = asRecord(part.function);
    if (typeof part.id === "string" && part.id) call.id = part.id;
    if (typeof fn?.name === "string" && fn.name) call.function.name = fn.name;
    if (typeof fn?.arguments === "string") call.function.arguments += fn.arguments;
    calls.set(index, call);
    onDelta?.({ kind: "tool", index, name: call.function.name, arguments: call.function.arguments });
  }
}

function firstChoice(choices: unknown[]) {
  for (const raw of choices) {
    const item = asRecord(raw);
    if (item && (item.index === 0 || item.index === undefined)) return item;
  }
}

export async function readChatStream(response: Response, checkError: (payload: Record<string, unknown>) => void,
  onText: (delta: string, content: string) => void | Promise<void>, onProgress?: () => void, onDelta?: ReceiveDelta) {
  const metadata: Record<string, unknown> = {};
  const calls = new Map<number, ToolCall>();
  let content: string | null = null;
  let reasoning: string | undefined;
  let finishReason: string | undefined;
  for await (const data of eventData(response.body)) {
    if (data === "[DONE]") {
      if (!finishReason) throw invalidUpstream("LLM");
      const toolCalls = [...calls].sort(([a], [b]) => a - b).map(([, call]) => call);
      return {
        ...metadata, object: "chat.completion",
        choices: [{ index: 0, finish_reason: finishReason, message: {
          role: "assistant", content, ...(reasoning !== undefined && { reasoning_content: reasoning }),
          ...(toolCalls.length && { tool_calls: toolCalls }),
        } }],
      };
    }
    const payload = asRecord(JSON.parse(data));
    if (!payload) throw invalidUpstream("LLM");
    checkError(payload);
    for (const key of ["id", "created", "model", "usage", "system_fingerprint", "service_tier"]) {
      if (payload[key] != null) metadata[key] = payload[key];
    }
    if (!Array.isArray(payload.choices)) throw invalidUpstream("LLM");
    const choice = firstChoice(payload.choices);
    if (!choice) continue;
    const delta = asRecord(choice.delta);
    const reasoningDelta = typeof delta?.reasoning_content === "string" ? delta.reasoning_content : undefined;
    const contentDelta = typeof delta?.content === "string" ? delta.content : undefined;
    const stopReason = typeof choice.finish_reason === "string" ? choice.finish_reason : undefined;
    if (reasoningDelta || contentDelta || (Array.isArray(delta?.tool_calls) && delta.tool_calls.length) || stopReason) {
      onProgress?.();
    }
    if (reasoningDelta !== undefined) reasoning = (reasoning ?? "") + reasoningDelta;
    if (reasoningDelta) onDelta?.({ kind: "reasoning", text: reasoningDelta });
    mergeToolCalls(calls, delta?.tool_calls, onDelta);
    if (contentDelta !== undefined) {
      content = (content ?? "") + contentDelta;
      if (contentDelta) {
        onDelta?.({ kind: "answer" });
        await onText(contentDelta, content);
      }
    }
    if (stopReason !== undefined) {
      finishReason = stopReason;
      if (stopReason) onDelta?.({ kind: "finishing" });
    }
  }
  throw invalidUpstream("LLM");
}
