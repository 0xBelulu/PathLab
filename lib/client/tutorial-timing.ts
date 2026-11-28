import type { DebugFrame } from "@/lib/client/debug-probe";
import type { ProbeEvent } from "@/lib/probe-events";

const minimumGap: Partial<Record<ProbeEvent["type"], number>> = {
  "model.start": 130, "model.finish": 140,
  "tool.start": 120, "tool.finish": 160,
  "assistant.delta": 180, "experiences.update": 240, "run.end": 1150,
};

function reasoningFrame(event: ProbeEvent) {
  return event.type === "model.stream" && event.update.kind === "reasoning"
    ? { id: event.id, text: event.update.text } : undefined;
}

function reasoningTime(characters: number) {
  return 2300 * (1 - Math.exp(-characters / 480)) + 0.15 * characters;
}

export function paceTutorialFrames(frames: readonly DebugFrame[]): DebugFrame[] {
  let elapsed = 0;
  let characters = 0;
  let lastReasoning: string | undefined;
  let lastCanvasUpdate: number | undefined;
  const toolStarts = new Map<string, number>();

  return frames.map(({ at, event }, index) => {
    const reasoning = reasoningFrame(event);
    const sameThought = reasoning && reasoning.id === lastReasoning;
    const previous = frames[index - 1];
    let gap = Math.max(minimumGap[event.type] ?? 32, Math.min(2 * (at - (previous?.at ?? 0)), 360));
    if (!sameThought) characters = 0;
    if (reasoning) {
      const next = characters + Array.from(reasoning.text).length;
      gap = Math.max(32, reasoningTime(next) - reasoningTime(characters), characters === 0 ? 160 : 0);
      characters = next;
    }
    if (lastReasoning !== undefined && !sameThought) gap = Math.max(515, gap);
    lastReasoning = reasoning?.id;
    if (previous) elapsed += gap;

    if (event.type === "tool.start") toolStarts.set(event.id, elapsed);
    if (event.type === "tool.finish") {
      const startedAt = toolStarts.get(event.id);
      if (startedAt !== undefined) elapsed = Math.max(elapsed, startedAt + 540);
      toolStarts.delete(event.id);
    }
    if (event.type === "experiences.update" && event.experiences.revision > 0) {
      if (lastCanvasUpdate !== undefined) elapsed = Math.max(elapsed, lastCanvasUpdate + 720);
      lastCanvasUpdate = elapsed;
    }
    return { at: elapsed, event };
  });
}
