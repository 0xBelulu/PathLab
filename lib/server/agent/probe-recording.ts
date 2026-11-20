import type { RecordedProbe } from "@/lib/probe-replay";

const maxRecordingBytes = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const requestFields = ["conversationId", "message", "modelId", "reasoningLevel", "mode", "nodeId",
  "questionId", "answers", "canvasAction", "streamDetails"] as const;

export function recordProbe(run: Omit<RecordedProbe, "frames">, payload: Record<string, unknown>, operationId: string) {
  const body: Record<string, unknown> = { operationId };
  for (const field of requestFields) {
    if (payload[field] !== undefined) body[field] = payload[field];
  }
  const prefix = JSON.stringify(run).slice(0, -1) + ',"frames":[';
  const frames = [JSON.stringify({ type: "request", at: 0, body })];
  let bytes = encoder.encode(prefix + frames[0] + "]}").length;
  let offset = 0;

  return {
    event(serialized: string, now = Date.now()) {
      if (bytes > maxRecordingBytes) return;
      offset = Math.max(offset, now - run.startedAt);
      // Retain the wire JSON, since later tool calls can mutate the canvas object.
      const frame = `{"type":"event","at":${offset},"event":${serialized}}`;
      bytes += 1 + encoder.encode(frame).length;
      if (bytes <= maxRecordingBytes) frames.push(frame);
      else frames.length = 0;
    },
    finish() {
      return bytes <= maxRecordingBytes ? prefix + frames.join(",") + "]}" : undefined;
    },
  };
}
