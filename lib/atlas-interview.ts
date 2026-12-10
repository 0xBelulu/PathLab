import type { ModelSelection } from "@/lib/model-options";
import type { ProbeError, ProbeEvent } from "@/lib/probe-events";
import type { ModelMessage } from "@/lib/model-messages";
import type { TurnBranchNavigation } from "@/lib/turn-branches";
import { agentQuestionTextLimit, type AgentQuestion, type AgentQuestionResponse } from "@/lib/agent-questions";

export const interviewPath = "/api/atlas/interview";
export const interviewAnswerLimit = 600;
export const interviewAnswerTimeoutMs = 75_000;
export const interviewMinRounds = 3;
export const interviewMaxRounds = 5;
export const interviewRefreshDirections = "换一批方向";

export type InterviewPhase = "interview" | "recommended";

export type InterviewReply = { text: string; options: string[]; questions?: AgentQuestion[] };

export type InterviewRecommendation = {
  question: string;
  reason: string;
  sourceTurns: number[];
};

export type InterviewWork = {
  elapsedMs: number;
  openingText?: string;
  modelSelection?: ModelSelection;
  modelName?: string;
  reasoningLabel?: string;
  reasoningText?: string;
  directionChoices?: true;
  recommendations?: InterviewRecommendation[];
  recommendationUnchanged?: true;
  events?: InterviewCallEvent[];
  modelMessages?: ModelMessage[];
};

export type InterviewTurn = {
  id: string;
  action: "answer" | "accept" | "reject";
  answer: string;
  response?: AgentQuestionResponse;
  reply: InterviewReply;
  work?: InterviewWork;
};

export type InterviewSnapshot = Partial<TurnBranchNavigation> & {
  revision: number;
  rounds: number;
  phase: InterviewPhase;
  turns: InterviewTurn[];
  recommendations: InterviewRecommendation[];
};

export type InterviewAction = AgentQuestionResponse & {
  action: "answer"; modelId?: string; reasoningLevel?: string; edit?: { revision: number; targetTurnId: string };
};

export type InterviewProgress = Pick<InterviewSnapshot, "rounds" | "phase" | "recommendations">;

export function advanceInterview(state: InterviewProgress, turn: InterviewTurn): InterviewProgress {
  const recommendations = turn.work?.recommendations;
  return {
    phase: recommendations?.length ? "recommended" : state.phase,
    rounds: state.rounds + Number(state.phase === "interview" && turn.action === "answer"),
    recommendations: recommendations ?? state.recommendations,
  };
}

export function interviewProgress(turns: InterviewTurn[]): InterviewProgress {
  return turns.reduce<InterviewProgress>(advanceInterview, { rounds: 0, phase: "interview", recommendations: [] });
}

export type InterviewCallEvent = Extract<ProbeEvent, {
  type: "model.start" | "model.stream" | "model.finish" | "tool.start" | "tool.finish";
}>;
export type InterviewActivity = InterviewCallEvent;
export type InterviewEvent = InterviewActivity | { type: "interview.end"; snapshot: InterviewSnapshot }
  | { type: "interview.error"; status: number; error: ProbeError };

export const interviewOpeningDirections = [
  { label: "我走过的路", question: "回头看，有没有一件事让你后来走上了一条不一样的路？" },
  { label: "我喜欢做的事", question: "最近有没有一件事，没人催你，你还是愿意花时间做？" },
  { label: "我做选择时在意的事", question: "上次你在两件事之间拿不定主意，最后是什么让你选定的？" },
  { label: "我接下来想试的事", question: "有没有一件事，你已经想了几次，最近想试上一小步？" },
];

export const interviewOpening: InterviewReply = {
  text: "想先聊你的哪一面，好让小山帮你找到下一站？",
  options: interviewOpeningDirections.map(({ label }) => label),
};

const previousOpeningText = "先聊聊你最近在想什么。有没有一件事，你想弄明白、试试看，或者做个决定？";

export function interviewOpeningText(firstTurn?: InterviewTurn) {
  return firstTurn ? firstTurn.work?.openingText ?? previousOpeningText : interviewOpening.text;
}

export function interviewQuestionGroup(reply: InterviewReply) {
  if (reply.questions?.length) return { text: reply.text, items: reply.questions };
  if (!reply.options.length) return { text: reply.text, items: [] };
  const match = [...reply.text.matchAll(/[^。！？!?\n]+[？?]+/gu)].at(-1);
  const question = (match?.[0].trim() || reply.text).slice(0, agentQuestionTextLimit);
  const text = match?.index === undefined ? ""
    : [reply.text.slice(0, match.index).trim(), reply.text.slice(match.index + match[0].length).trim()].filter(Boolean).join("\n\n");
  const item: AgentQuestion = { label: "采访问题", question, type: "single_choice", options: reply.options };
  return { text, items: [item] };
}
