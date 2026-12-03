import type { AgentQuestionAnswer, AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { consultationOpeningMessage, consultationReplayBytes, type ConsultationQuote, type ConsultationReplayTurn } from "@/lib/consultation";

export type ConsultationDrafts = { versions: string[]; current: number; bases?: Record<number, string> };
export type ConsultationTurn = AgentTurn & {
  draftsBefore: ConsultationDrafts; response: AgentQuestionResponse; quotes?: ConsultationQuote[];
  replay?: ConsultationReplayTurn; replayFrom?: number;
};
export type ConsultationBranch = { id: string; turns: ConsultationTurn[]; drafts: ConsultationDrafts };
export type ConsultationSession = {
  branchId: string;
  archives: ConsultationBranch[];
  turns: ConsultationTurn[];
  drafts: ConsultationDrafts;
  chat: string;
  quotes?: ConsultationQuote[];
  questionDraft?: { group: string; answers: AgentQuestionAnswer[] };
  lastTurnId: number;
};

export function consultationReplayWindow(turns: ConsultationTurn[], nextId: number) {
  const firstId = turns.findLast((turn) => turn.replay)?.replayFrom ?? 0;
  const encoder = new TextEncoder();
  const archived = turns.flatMap(({ status, id, replay }) => status === "done" && replay && id >= firstId
    ? [{ id, replay, bytes: encoder.encode(JSON.stringify(replay)).length + 1 }] : []);
  let bytes = 2 + archived.reduce((total, item) => total + item.bytes, 0);
  let start = 0;
  if (bytes > consultationReplayBytes) {
    // 一次收起一批完整轮次，避免每次发送都移动历史起点。
    while (bytes > consultationReplayBytes * .75 && start < archived.length) bytes -= archived[start++].bytes;
  }
  const retained = archived.slice(start);
  return { replay: retained.map(({ replay }) => replay), replayFrom: retained[0]?.id ?? nextId };
}

export function restoreConsultationSession(session: ConsultationSession): ConsultationSession {
  const latest = session.turns.at(-1);
  if (!latest && !session.chat.trim() && !session.quotes?.length) return { ...session, chat: consultationOpeningMessage };
  if (latest?.status !== "running") return session;
  const { quotes: _pending, ...saved } = session;
  return { ...saved, chat: latest.response.text, ...(latest.quotes?.length && { quotes: latest.quotes }),
    turns: [...session.turns.slice(0, -1), reduceAgentTurn(latest, { type: "run.stopped" })] };
}
