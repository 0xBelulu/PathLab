"use client";

import { useId, type FormEvent } from "react";
import type { QuestionAnswers, QuestionDraft, UserQuestion } from "@/lib/canvas-interactions";
import { useQuestionValues } from "@/hooks/question-values";
import { Icon } from "@/components/ui/icons";

export function QuestionsForm({ pending, error, submitting, disabled = false, onAnswer, draft, onDraftChange }: {
  pending: { id: string; questions: UserQuestion[] }; error: string; submitting: boolean; disabled?: boolean;
  onAnswer: (answers: QuestionAnswers) => void;
  draft?: QuestionDraft; onDraftChange?: (draft: QuestionDraft) => void;
}) {
  const namePrefix = useId();
  const { valueFor, customFor, setText, setChoice, setCustomText, answers } = useQuestionValues({ pending, draft, onDraftChange });
  const canSubmit = Object.keys(answers).length > 0 && !submitting && !disabled;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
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
      {error && <p className="call-error" role="alert">{error}</p>}
      <button type="submit" disabled={!canSubmit}>
        {submitting ? <><span className="spinner" aria-hidden="true" />正在提交…</>
          : <>提交回答 <Icon name="arrow" size={14} /></>}
      </button>
    </form>
  );
}
