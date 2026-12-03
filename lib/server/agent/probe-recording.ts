import type { RecordedProbe } from "@/lib/probe-replay";

const maxRecordingBytes = 4 * 1024 * 1024;
const requestFields = ["conversationId", "message", "modelId", "reasoningLevel", "canvasAction", "quotes", "resume", "edit", "streamDetails"] as const;

export function recordProbe(run: Omit<RecordedProbe, "frames">, payload: Record<string, unknown>, operationId: string) {
  const body: Record<string, unknown> = { operationId };
  for (const field of requestFields) {
    if (payload[field] !== undefined) body[field] = payload[field];
  }
  const prefix = JSON.stringify(run).slice(0, -1) + ',"frames":[';
  const frames = [JSON.stringify({ type: "request", at: 0, body })];
  let bytes = Buffer.byteLength(prefix + frames[0] + "]}", "utf8");
  let offset = 0;

  return {
    event(serialized: string, now = Date.now()) {
      if (bytes > maxRecordingBytes) return;
      offset = Math.max(offset, now - run.startedAt);
      // Retain the wire JSON, since later tool calls can mutate the canvas object.
      const frame = `{"type":"event","at":${offset},"event":${serialized}}`;
      bytes += 1 + Buffer.byteLength(frame, "utf8");
      if (bytes <= maxRecordingBytes) frames.push(frame);
      else frames.length = 0;
    },
    finish() {
      return bytes <= maxRecordingBytes ? prefix + frames.join(",") + "]}" : undefined;
    },
  };
}
