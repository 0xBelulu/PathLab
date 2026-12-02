import type { InterviewCallEvent } from "@/lib/atlas-interview";
import { readModelUsage } from "@/lib/model-usage";
import type { ModelStreamEvent, ProbeEvent } from "@/lib/probe-events";
import { asRecord } from "../http";

const thoughtLimit = 16_000;
const thoughtTail = "\n\n（后续思考内容已省略）";

function shortened(text: unknown, limit: number, suffix = "…") {
  return typeof text === "string" ? text.length > limit ? text.slice(0, limit) + suffix : text : undefined;
}

function toolCalls(raw: unknown) {
  if (!Array.isArray(raw)) return;
  return raw.slice(0, 8).map((value) => {
    const call = asRecord(value);
    const fn = asRecord(call?.function);
    return { id: shortened(call?.id, 160), type: call?.type,
      function: { name: shortened(fn?.name, 80), arguments: shortened(fn?.arguments, 1_800) } };
  });
}

function modelInput(event: Extract<InterviewCallEvent, { type: "model.start" }>, answer: string) {
  const data = asRecord(event.input);
  if (!data) return;
  const current = event.historyLength === undefined ? -1 : 1 + event.historyLength;
  const messages = Array.isArray(data.messages) ? data.messages.map((raw, index) => {
    const item = asRecord(raw);
    if (item?.role === "system") return { role: "system", content: item.content };
    const calls = toolCalls(item?.tool_calls);
    let content = item?.content;
    if (index === current && item?.role === "user") {
      content = typeof content === "string" && content.startsWith("{")
        ? answer + "\n\n采访记录（随本轮一并提供）\n" + content : answer;
    }
    return { role: item?.role, content: shortened(content, 1_200),
      ...(calls?.length && { tool_calls: calls }),
      ...(typeof item?.tool_call_id === "string" && { tool_call_id: shortened(item.tool_call_id, 160) }) };
  }) : [];
  return { messages, ...(Array.isArray(data.tools) && { tools: data.tools }) };
}

function modelOutput(output: unknown, fallbackThought: string | undefined) {
  const data = asRecord(output);
  const choice = asRecord(Array.isArray(data?.choices) ? data.choices[0] : undefined);
  const message = asRecord(choice?.message);
  const thought = shortened(message?.reasoning_content, thoughtLimit, thoughtTail) || fallbackThought;
  const { input, output: generated, hit, miss } = readModelUsage(output) ?? {};
  const calls = toolCalls(message?.tool_calls);
  return {
    usage: { prompt_tokens: input, completion_tokens: generated, prompt_cache_hit_tokens: hit, prompt_cache_miss_tokens: miss },
    choices: [{ message: {
      role: "assistant", content: shortened(message?.content, 1_000),
      ...(thought && { reasoning_content: thought }), ...(calls?.length && { tool_calls: calls }),
    } }],
  };
}

function toolInput(input: unknown) {
  const text = JSON.stringify(input);
  return text?.length > 2_500 ? { preview: shortened(text, 2_500) } : input;
}

/** 一条采访轮次存入一行 D1。保留可回放的调用轨迹，同时限制单轮记录的大小。 */
export function interviewTrace(answer: string, publish?: (event: InterviewCallEvent) => void) {
  const events: InterviewCallEvent[] = [];
  const committed: InterviewCallEvent[] = [];
  const writes = new Set<string>();
  const thoughts = new Map<string, string>();

  function stream(event: ModelStreamEvent) {
    const { update } = event;
    if (update.kind === "phase") return publish?.(event);
    if (update.kind !== "reasoning") return;
    const previous = thoughts.get(event.id) ?? "";
    if (previous.length > thoughtLimit) return;
    const text = shortened(update.text, thoughtLimit - previous.length, thoughtTail) ?? "";
    thoughts.set(event.id, previous + text);
    publish?.({ ...event, update: { kind: "reasoning", text } });
  }

  function record(event: ProbeEvent) {
    let receipt: InterviewCallEvent;
    switch (event.type) {
      case "model.start": receipt = { ...event, input: modelInput(event, answer) }; break;
      case "model.finish":
        receipt = { ...event, output: modelOutput(event.output, thoughts.get(event.id)) };
        thoughts.delete(event.id);
        break;
      case "tool.start":
        receipt = { ...event, callId: shortened(event.callId, 160) ?? "", name: shortened(event.name, 80) ?? "", input: toolInput(event.input) };
        if (event.name === "recommend_next_stops") writes.add(event.id);
        break;
      case "tool.finish": receipt = event; break;
      default: return;
    }
    events.push(receipt);
    if (receipt.type === "tool.finish" && writes.delete(receipt.id) && !receipt.error) committed.push(receipt);
    else publish?.(receipt);
  }

  return { record, stream, events, committed };
}
