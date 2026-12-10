import type { InterviewCallEvent, InterviewRecommendation, InterviewSnapshot, InterviewTurn } from "@/lib/atlas-interview";
import type { AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { record } from "@/lib/client/call-utils";

export type InterviewInputDraft = AgentQuestionResponse & { revision: number };

type InterviewTopics = {
  started: boolean;
  recommendations: Pick<InterviewRecommendation, "question" | "reason">[];
};

function interviewTopicsKey(accountId: string) {
  return `pathlab:atlas-interview-topics:${accountId}`;
}

export function interviewTopics({ turns, recommendations }: InterviewSnapshot): InterviewTopics {
  return { started: turns.length > 0, recommendations: recommendations.map(({ question, reason }) => ({ question, reason })) };
}

export function readInterviewTopics(accountId: string): InterviewTopics | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(interviewTopicsKey(accountId)) ?? "null") as InterviewTopics | null;
    if (saved && typeof saved.started === "boolean" && Array.isArray(saved.recommendations) &&
        saved.recommendations.every((item) => typeof item?.question === "string" && typeof item.reason === "string")) return saved;
  } catch { /* 浏览器存储可能不可用。 */ }
}

export function writeInterviewTopics(accountId: string, topics: InterviewTopics) {
  try {
    sessionStorage.setItem(interviewTopicsKey(accountId), JSON.stringify(topics));
  } catch { /* 当前页面仍可保留最近的推荐。 */ }
}

function interviewDraftKey(accountId: string) {
  return `pathlab:atlas-interview-input:${accountId}`;
}

export function readInterviewInput(accountId: string, storage?: Pick<Storage, "getItem">): InterviewInputDraft | undefined {
  try {
    const saved = JSON.parse((storage ?? localStorage).getItem(interviewDraftKey(accountId)) ?? "null") as InterviewInputDraft | null;
    if (saved && Number.isSafeInteger(saved.revision) && typeof saved.text === "string" &&
        (saved.answers === undefined || Array.isArray(saved.answers))) return saved;
  } catch { /* 浏览器存储可能不可用。 */ }
}

export function writeInterviewInput(accountId: string, draft?: InterviewInputDraft, storage?: Pick<Storage, "setItem" | "removeItem">) {
  try {
    const target = storage ?? localStorage;
    const key = interviewDraftKey(accountId);
    if (draft?.text || draft?.answers?.length) target.setItem(key, JSON.stringify(draft));
    else target.removeItem(key);
  } catch { /* 当前仍可作答。 */ }
}

function restoreCall(event: InterviewCallEvent): InterviewCallEvent {
  if (event.type !== "model.start") return event;
  const input = record(event.input);
  if (!Array.isArray(input?.messages)) return event;
  const system = record(input.messages[0]);
  // 旧的采访归档省略了请求配置，并改写了当前回答和工具回执。
  const inputPreview = typeof input.model !== "string";
  const placeholder = system?.role === "system" && system.content === "小山采访提示词（摘要）";
  return { ...event, inputPreview, input: placeholder ? { ...input, messages: [
    { role: "system", contentUnavailable: true }, ...input.messages.slice(1),
  ] } : input };
}

export function restoreInterviewTurn(turn: InterviewTurn, id: number): AgentTurn {
  let view: AgentTurn = { id, message: turn.answer, response: turn.response, status: "running", entries: [] };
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
