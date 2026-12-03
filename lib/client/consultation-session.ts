import type { AgentQuestionAnswer, AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { consultationOpeningMessage } from "@/lib/consultation";

export type ConsultationDrafts = { versions: string[]; current: number };
export type ConsultationTurn = AgentTurn & { draftsBefore: ConsultationDrafts; response: AgentQuestionResponse };
export type ConsultationBranch = { id: string; turns: ConsultationTurn[]; drafts: ConsultationDrafts };
export type ConsultationSession = {
  branchId: string;
  archives: ConsultationBranch[];
  turns: ConsultationTurn[];
  drafts: ConsultationDrafts;
  chat: string;
  questionDraft?: { group: string; answers: AgentQuestionAnswer[] };
  lastTurnId: number;
};

export function restoreConsultationSession(session: ConsultationSession): ConsultationSession {
  const latest = session.turns.at(-1);
  if (!latest && !session.chat.trim()) return { ...session, chat: consultationOpeningMessage };
  if (latest?.status !== "running") return session;
  return { ...session, chat: latest.response.text,
    turns: [...session.turns.slice(0, -1), reduceAgentTurn(latest, { type: "run.stopped" })] };
}
