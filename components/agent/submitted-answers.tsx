import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import type { AgentQuestion, AgentQuestionResponse } from "@/lib/agent-questions";
import type { QuestionAnswer } from "@/lib/canvas-interactions";

type SubmittedAnswer = {
  answer: NonNullable<QuestionAnswer>;
  questionType: AgentQuestion["type"];
};

export function SubmittedAnswerContent({ answer, questionType }: SubmittedAnswer) {
  let choices: string[] = [];
  let text = "";
  if (typeof answer === "string") {
    if (questionType === "text") text = answer;
    else choices = [answer];
  } else if (Array.isArray(answer)) choices = answer;
  else ({ choices, custom: text } = answer);

  return <>
    {choices.length > 0 && <ul className="submitted-choices">
      {choices.map((choice) => <li key={choice}><Icon name="check" size={14} /><span>{choice}</span></li>)}
    </ul>}
    {text && <p className="submitted-text">{text}</p>}
  </>;
}

export function SubmittedQuestionList({ items }: { items: (SubmittedAnswer & { id?: string; question: string })[] }) {
  return <ul className="submitted-question-group">
    {items.map(({ id, question, answer, questionType }) => <li key={id ?? question} className="submitted-question-entry">
      <span className="submitted-question-prompt">{question}</span>
      <SubmittedAnswerContent answer={answer} questionType={questionType} />
    </li>)}
  </ul>;
}

export function SubmissionBubble({ label, kind, children }: { label: string; kind: string; children: ReactNode }) {
  return <article className="canvas-submission" data-kind={kind} aria-label={label}>
    <span className="submitted-label">{label}</span>
    {children}
  </article>;
}

export function SubmittedAgentAnswers({ response, questions }: { response: AgentQuestionResponse; questions?: readonly AgentQuestion[] }) {
  const { answers, text } = response;
  if (!answers?.length) return null;
  return <SubmissionBubble kind="questions" label="问答">
    <SubmittedQuestionList items={answers.map(({ question, answer }) => ({
      question, answer, questionType: questions?.find((item) => item.question === question)?.type ?? "text",
    }))} />
    {text && <p className="submitted-text submitted-follow-up">{text}</p>}
  </SubmissionBubble>;
}
