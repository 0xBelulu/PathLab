"use client";

import { useId, type FormEvent } from "react";
import type { QuestionAnswer, QuestionAnswers, QuestionDraft, UserQuestion } from "@/lib/canvas-interactions";
import { useQuestionValues } from "@/hooks/question-values";
import { StageButton } from "@/components/canvas/stage-button";

export function QuestionStageButton({ answer, stagedAnswer, disabled, submitting, className }: {
  answer: QuestionAnswer | undefined; stagedAnswer?: NonNullable<QuestionAnswer>; disabled?: boolean; submitting?: boolean; className?: string;
}) {
  const staged = stagedAnswer !== undefined;
  const remove = staged && answer == null;
  const unchanged = staged && !remove && JSON.stringify(answer) === JSON.stringify(stagedAnswer);
  return <StageButton label="暂存回答" staged={staged} unchanged={unchanged} remove={remove}
    disabled={disabled || (!staged && answer == null)} submitting={submitting} className={className} />;
}

export function QuestionsForm({ pending, submitting, disabled = false, onAnswer, onUnstage, draft, onDraftChange, stagedAnswer }: {
  pending: { id: string; questions: UserQuestion[] }; submitting: boolean; disabled?: boolean;
  onAnswer: (answers: QuestionAnswers) => void;
  onUnstage?: () => void;
  draft?: QuestionDraft; onDraftChange?: (draft: QuestionDraft) => void;
  stagedAnswer?: NonNullable<QuestionAnswer>;
}) {
  const namePrefix = useId();
  const { valueFor, customFor, setText, setChoice, setCustomText, answers } = useQuestionValues({ pending, draft, onDraftChange });
  const hasAnswer = Object.keys(answers).length > 0;
  const canRemove = stagedAnswer !== undefined && !hasAnswer;
  const canSubmit = (hasAnswer || canRemove) && !submitting && !disabled;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    if (canRemove) {
      onUnstage?.();
      return;
    }
    onAnswer(answers);
  }
  const fields = pending.questions.map((item) => {
    const value = valueFor(item.id, item.type);
    return (
      <fieldset key={item.id} disabled={submitting || disabled} className="research-question">
        <legend>{item.question}</legend>
        {item.type === "text" ? <textarea
          aria-label={item.question} value={typeof value === "string" ? value : ""}
          placeholder="填写你的回答，也可暂时留空" maxLength={500} rows={1}
          onChange={(event) => setText(item.id, event.target.value)} />
          : <>
            {item.type === "multiple_choice" && <p className="question-hint">可多选</p>}
            <div className="question-options">
              {item.options.map((option) => <label key={option} className="question-option">
                {item.type === "single_choice"
                  ? <input type="radio" name={`${namePrefix}-${item.id}`} value={option}
                    checked={value === option} onChange={() => setChoice(item.id, option)} />
                  : <input type="checkbox" name={`question-${item.id}`} value={option}
                    checked={Array.isArray(value) && value.includes(option)}
                    onChange={(event) => setChoice(item.id, option, event.target.checked)} />}
                <span>{option}</span>
              </label>)}
            </div>
            <textarea aria-label={`自定义回答 · ${item.question}`} className="question-custom"
              placeholder="补充自己的回答" maxLength={500} rows={1} value={customFor(item.id)}
              onChange={(event) => setCustomText(item.id, event.target.value, item.type === "single_choice")} />
          </>}
      </fieldset>
    );
  });

  return (
    <form className="call-content questions-form" aria-label="确认问题" onSubmit={submit}>
      <div className="canvas-question-body">{fields}</div>
      <QuestionStageButton answer={Object.values(answers)[0]} stagedAnswer={stagedAnswer} disabled={disabled || submitting} submitting={submitting} />
    </form>
  );
}
