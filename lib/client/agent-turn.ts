import { readModelUsage } from "@/lib/model-usage";
import type { AgentQuestionResponse } from "@/lib/agent-questions";
import type { ProbeError, ProbeEvent } from "@/lib/probe-events";
import { responseMessage, thinkingText, type AssistantText, type Call } from "@/lib/client/call-utils";

export type AgentTurn = {
  id: number;
  message: string;
  response?: AgentQuestionResponse;
  status: "running" | "done" | "stopped" | "error";
  elapsedMs?: number;
  error?: ProbeError;
  entries: (Call | AssistantText)[];
};

export type AgentActivityEvent = Extract<ProbeEvent, {
  type: "model.start" | "model.stream" | "model.finish" | "tool.start" | "tool.finish" | "assistant.delta";
}>;

export type AgentTurnEvent = AgentActivityEvent
  | Pick<Extract<ProbeEvent, { type: "run.start" }>, "type" | "resume">
  | Extract<ProbeEvent, { type: "run.end" | "run.stopped" | "run.error" }>;

export function reduceAgentTurn<T extends AgentTurn>(turn: T, event: AgentTurnEvent): T {
  switch (event.type) {
    case "run.start": {
      if (!event.resume) return { ...turn, status: "running" };
      const { discardedModelId, handoff } = event.resume;
      const entries = handoff ? turn.entries : turn.entries
        .filter((entry) => entry.kind !== "assistant" || entry.id !== discardedModelId)
        .map((entry) => entry.kind !== "assistant" && (entry.id === discardedModelId || entry.durationMs === undefined)
          ? { ...entry, interrupted: true } : entry);
      return { ...turn, status: "running", error: undefined, elapsedMs: undefined, entries };
    }
    case "run.error":
      return { ...turn, status: "error", elapsedMs: event.elapsedMs, error: event.error };
    case "run.end":
      return { ...turn, status: "done", elapsedMs: event.elapsedMs };
    case "run.stopped":
      return { ...turn, status: "stopped", elapsedMs: event.elapsedMs };
    case "model.start":
    case "tool.start": {
      const call: Call = event.type === "model.start"
        ? { kind: "model", id: event.id, name: event.model, input: event.input, reasoning: event.reasoning,
            contextBytes: event.contextBytes, historyLength: event.historyLength, inputPreview: event.inputPreview }
        : { kind: "tool", id: event.id, modelId: event.modelId, callId: event.callId, name: event.name, input: event.input,
            ...(event.label !== undefined && { label: event.label }) };
      return { ...turn, entries: [...turn.entries, call] };
    }
    case "model.finish":
    case "tool.finish": {
      const kind = event.type === "model.finish" ? "model" : "tool";
      return {
        ...turn,
        entries: turn.entries.map((entry) => entry.kind === kind && entry.id === event.id
          ? { ...entry, durationMs: event.durationMs, output: event.output, error: event.error,
              ...(event.type === "model.finish" && { httpStatus: event.httpStatus, finishReason: event.finishReason, cache: event.cache,
                usage: readModelUsage(event.output, event.cache), cost: event.cost ?? undefined,
                streamPhase: undefined, drafts: undefined,
                streamedThought: entry.kind === "model" && !thinkingText(responseMessage(event.output)) ? entry.streamedThought : undefined }) }
          : entry),
      };
    }
    case "model.stream": {
      const { update } = event;
      if (update.kind !== "reasoning" && update.kind !== "phase") return turn;
      return {
        ...turn,
        entries: turn.entries.map((entry) => {
          if (entry.kind !== "model" || entry.id !== event.id || entry.durationMs !== undefined) return entry;
          if (update.kind === "reasoning") return { ...entry, streamedThought: (entry.streamedThought ?? "") + update.text };
          return { ...entry, streamPhase: update.phase };
        }),
      };
    }
    case "assistant.delta": {
      const last = turn.entries.at(-1);
      if (last?.kind === "assistant" && last.id === event.id) {
        return { ...turn, entries: [...turn.entries.slice(0, -1), { ...last, text: last.text + event.text }] };
      }
      return { ...turn, entries: [...turn.entries, { kind: "assistant", id: event.id, text: event.text }] };
    }
    default:
      return turn;
  }
}

export function retainStreamedThought<T extends AgentTurn>(turn: T, previous?: AgentTurn): T {
  const thoughts = new Map<string, string>();
  for (const entry of previous?.entries ?? []) {
    if (entry.kind === "model" && entry.streamedThought) thoughts.set(entry.id, entry.streamedThought);
  }
  if (!thoughts.size) return turn;
  return {
    ...turn,
    entries: turn.entries.map((entry) => entry.kind === "model" && thoughts.has(entry.id) && !thinkingText(responseMessage(entry.output))
      ? { ...entry, streamedThought: thoughts.get(entry.id) } : entry),
  };
}
