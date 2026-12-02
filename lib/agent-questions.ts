import { formatQuestionAnswer, type QuestionAnswer, type QuestionKind } from "./canvas-interactions";

export const askUserQuestionName = "ask_user_question";
export const agentQuestionCount = 3;
export const agentQuestionTextLimit = 160;
export const agentQuestionOptionCount = 4;
export const agentQuestionOptionLimit = 60;
export const agentQuestionAnswerLimit = 240;
export const agentQuestionReplyExtra = agentQuestionCount *
  (agentQuestionTextLimit + agentQuestionOptionCount * agentQuestionOptionLimit + agentQuestionAnswerLimit + 12);

export type AgentQuestion = { label: string; question: string } & QuestionKind;
export type AgentQuestionAnswer = { question: string; answer: NonNullable<QuestionAnswer> };
export type AgentQuestionResponse = { text: string; answers?: AgentQuestionAnswer[] };

export function formatQuestionResponse({ text, answers }: AgentQuestionResponse) {
  if (!answers?.length) return text;
  const lines = answers.map(({ question, answer }) => `${question}\n${formatQuestionAnswer(answer)}`);
  return [...lines, ...(text ? [text] : [])].join("\n\n");
}

export function answerForQuestion(answers: readonly AgentQuestionAnswer[], question: string) {
  return answers.find((entry) => entry.question === question)?.answer;
}

export function normalizeQuestionAnswer(answer?: AgentQuestionAnswer["answer"]): AgentQuestionAnswer["answer"] | undefined {
  if (typeof answer === "string") return answer.trim() || undefined;
  if (Array.isArray(answer)) return answer.length ? answer : undefined;
  if (!answer) return;
  const custom = answer.custom.trim();
  if (custom) return { choices: answer.choices, custom };
  return answer.choices.length ? answer.choices : undefined;
}

export function hasQuestionAnswer(answer: AgentQuestionAnswer["answer"] | undefined) {
  return Boolean(normalizeQuestionAnswer(answer));
}

export function nextUnansweredQuestion(items: readonly AgentQuestion[], index: number, answers: readonly AgentQuestionAnswer[]) {
  const pending = (item: AgentQuestion, position: number) => position !== index && !hasQuestionAnswer(answerForQuestion(answers, item.question));
  const next = items.findIndex((item, position) => position > index && pending(item, position));
  return next < 0 ? items.findIndex(pending) : next;
}
