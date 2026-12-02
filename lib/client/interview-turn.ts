import type { InterviewCallEvent, InterviewTurn } from "@/lib/atlas-interview";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { record } from "@/lib/client/call-utils";

function restoreCall(event: InterviewCallEvent): InterviewCallEvent {
  if (event.type !== "model.start") return event;
  const input = record(event.input);
  if (!Array.isArray(input?.messages)) return event;
  const system = record(input.messages[0]);
  if (system?.role !== "system" || system.content !== "小山采访提示词（摘要）") return event;
  return { ...event, input: { ...input, messages: [
    { role: "system", contentUnavailable: true }, ...input.messages.slice(1),
  ] } };
}

export function restoreInterviewTurn(turn: InterviewTurn, id: number): AgentTurn {
  let view: AgentTurn = { id, message: turn.answer, status: "running", entries: [] };
  const { work } = turn;
  if (work?.events) {
    view = work.events.reduce((state, event) => reduceAgentTurn(state, restoreCall(event)), view);
  } else if (work) {
    // 兼容使用采访专用回执保存的早期记录。
    const reasoning = work.reasoningLabel ? { id: work.modelSelection?.reasoningLevel ?? "", label: work.reasoningLabel } : undefined;
    view = reduceAgentTurn(view, { type: "model.start", id: turn.id, model: work.modelName ?? "采访", input: undefined, reasoning });
    view = reduceAgentTurn(view, { type: "model.finish", id: turn.id, durationMs: work.elapsedMs, output: {
      choices: [{ message: { content: turn.reply.text, reasoning_content: work.reasoningText } }],
    } });
    if (work.recommendations || work.recommendationUnchanged) {
      const toolId = turn.id + "-recommendation";
      view = reduceAgentTurn(view, { type: "tool.start", id: toolId, modelId: turn.id, callId: toolId,
        name: "recommend_next_stops", label: "推荐下一站", input: undefined });
      view = reduceAgentTurn(view, { type: "tool.finish", id: toolId, durationMs: 0,
        output: work.recommendations ? { recommendations: work.recommendations } : { unchanged: true } });
    }
  }
  view = reduceAgentTurn(view, { type: "assistant.delta", id: turn.id, text: turn.reply.text });
  return reduceAgentTurn(view, { type: "run.end", elapsedMs: work?.elapsedMs });
}
