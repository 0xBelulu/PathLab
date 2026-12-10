import { consultationReplayBytes, type ConsultationEvent, type ConsultationFrame } from "@/lib/consultation";
import { readModelUsage } from "@/lib/model-usage";
import { asRecord } from "../http";
import { modelRequestArchive } from "./record-model-request";

const thoughtLimit = 12_000;
const textLimit = 16_000;
const excerptEnd = "\n\n（后续内容已省略）";

function excerpt(text: string, limit: number) {
  return text.length > limit ? text.slice(0, limit).replace(/[\uD800-\uDBFF]$/u, "") + excerptEnd : text;
}

function boundedDetails(value: unknown) {
  const json = JSON.stringify(value);
  return json && json.length > 12_000 ? { preview: excerpt(json, 12_000) } : value;
}

function modelOutput(output: unknown) {
  const data = asRecord(output);
  const choice = asRecord(Array.isArray(data?.choices) ? data.choices[0] : undefined);
  const message = asRecord(choice?.message);
  const { input, output: generated, hit, miss } = readModelUsage(output) ?? {};
  const content = typeof message?.content === "string" ? excerpt(message.content, textLimit) : null;
  const thought = typeof message?.reasoning_content === "string" ? excerpt(message.reasoning_content, thoughtLimit) : undefined;
  return {
    usage: { prompt_tokens: input, completion_tokens: generated, prompt_cache_hit_tokens: hit, prompt_cache_miss_tokens: miss },
    choices: [{ message: { role: "assistant", content, ...(thought && { reasoning_content: thought }),
      ...(Array.isArray(message?.tool_calls) && { tool_calls: boundedDetails(message.tool_calls) }) } }],
  };
}

export function consultationTrace(started: number) {
  const frames: ConsultationFrame[] = [];
  const thoughts = new Map<string, number>();
  const replies = new Map<string, number>();
  const archiveRequest = modelRequestArchive();
  let previewLength = 0;

  function record(event: ConsultationEvent) {
    const atMs = Math.round(performance.now() - started);
    const previous = frames.at(-1);
    switch (event.type) {
      case "model.start":
        previewLength = 0;
        event = archiveRequest(event);
        break;
      case "model.finish":
        event = { ...event, output: modelOutput(event.output) };
        break;
      case "model.stream":
        if (event.update.kind === "reasoning") {
          const length = thoughts.get(event.id) ?? 0;
          if (length >= thoughtLimit) return;
          const text = excerpt(event.update.text, thoughtLimit - length);
          thoughts.set(event.id, length + text.length);
          event = { ...event, update: { kind: "reasoning", text } };
        } else if (event.update.kind !== "phase") return;
        break;
      case "assistant.delta": {
        const length = replies.get(event.id) ?? 0;
        if (length >= textLimit) return;
        const text = excerpt(event.text, textLimit - length);
        replies.set(event.id, length + text.length);
        if (previous?.event.type === event.type && previous.event.id === event.id && atMs - previous.atMs < 80) {
          previous.event.text += text;
          return;
        }
        event = { ...event, text };
        break;
      }
      case "tool.start":
        event = { ...event, input: boundedDetails(event.input) };
        break;
      case "tool.finish":
        event = { ...event, output: boundedDetails(event.output) };
        break;
      case "consultation.draft.preview":
        if (previewLength && event.body.length - previewLength < 90) return;
        previewLength = event.body.length;
        break;
      case "consultation.draft":
        previewLength = 0;
        break;
      case "consultation.replay":
        if (Buffer.byteLength(JSON.stringify(event.turn)) > consultationReplayBytes) return;
        break;
    }
    frames.push({ atMs, event });
  }

  return { frames, record };
}
