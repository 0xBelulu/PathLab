import type { AgentQuestionAnswer, AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { consultationOpeningMessage, type ConsultationQuote } from "@/lib/consultation";

export type ConsultationDrafts = { versions: string[]; current: number };
export type ConsultationTurn = AgentTurn & { draftsBefore: ConsultationDrafts; response: AgentQuestionResponse; quotes?: ConsultationQuote[] };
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

export function restoreConsultationSession(session: ConsultationSession): ConsultationSession {
  const latest = session.turns.at(-1);
  if (!latest && !session.chat.trim() && !session.quotes?.length) return { ...session, chat: consultationOpeningMessage };
  if (latest?.status !== "running") return session;
  const { quotes: _pending, ...saved } = session;
  return { ...saved, chat: latest.response.text, ...(latest.quotes?.length && { quotes: latest.quotes }),
    turns: [...session.turns.slice(0, -1), reduceAgentTurn(latest, { type: "run.stopped" })] };
}
