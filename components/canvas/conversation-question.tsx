"use client";

import { useId, useState, type FormEvent } from "react";
import {
  answerFromDraft, applyChoice, applyCustom, formatQuestionAnswer,
  type CanvasAction, type CanvasQuestion, type QuestionAnswer, type QuestionDraft,
} from "@/lib/canvas-interactions";
import { Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { QuestionStageButton } from "@/components/canvas/questions-form";

export function ConversationQuestion({ question, answeredInConversation, draft, onDraftChange, stagedAnswer, disabled, onStage, onUnstage }: {
  question: CanvasQuestion;
  answeredInConversation: boolean;
  draft: QuestionDraft;
  onDraftChange: (draft: QuestionDraft) => void;
  stagedAnswer?: NonNullable<QuestionAnswer>;
  disabled: boolean;
  onStage: (action: CanvasAction) => void;
  onUnstage?: (id: string) => void;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const answer = answerFromDraft(question, draft);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    if (answer == null) {
      if (stagedAnswer !== undefined) onUnstage?.(question.id);
      return;
    }
    onStage({ type: "answer", id: question.id, version: question.version, answer });
  }

  if (answeredInConversation) {
    return <div className="conversation-question-receipt">
      <span>{question.question}</span>
      <span><Icon name="check" size={13} />已回答</span>
    </div>;
  }

  if (question.answer !== undefined) {
    return <section className="conversation-question" data-answered="true">
      <div className="conversation-question-head is-static">
        <span className="conversation-question-row">
          <span className="icon-box"><Icon name="check" size={13} /></span>
          <span className="cq-name">留给你的问题</span>
          <span className="cq-status" data-state="answered"><i />已提交</span>
        </span>
        <span className="cq-question">{question.question}</span>
      </div>
      <p className="cq-answer">{formatQuestionAnswer(question.answer)}</p>
    </section>;
  }

  return <section className="conversation-question" data-open={open}>
    <button type="button" className="conversation-question-head" aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen((value) => !value)}>
      <span className="conversation-question-row">
        <span className="icon-box"><Icon name="question" size={13} /></span>
        <span className="cq-name">留给你的问题</span>
        <span className="cq-status" data-state={stagedAnswer !== undefined ? "staged" : "idle"}>
          <i />{stagedAnswer !== undefined ? "已暂存" : "待回答"}
        </span>
        <span className="expand-icon"><Icon name="chevron" size={12} /></span>
      </span>
      <span className="cq-question">{question.question}</span>
    </button>
    <Reveal id={panelId} open={open}>
      <form className="cq-form" aria-label={question.question} onSubmit={submit}>
        <fieldset className="cq-fieldset" disabled={disabled}>
          {question.type === "text" ? <textarea className="cq-custom" rows={2} maxLength={500}
            aria-label={question.question} placeholder="填写你的回答" value={draft.custom}
            onChange={(event) => onDraftChange({ ...draft, custom: event.target.value })} />
            : <>
              <div className="cq-options">
                {question.options.map((option) => <label key={option} className="cq-option">
                  <input type={question.type === "single_choice" ? "radio" : "checkbox"}
                    name={panelId + "-options"} value={option}
                    checked={draft.choices.includes(option)}
                    onChange={(event) => onDraftChange(applyChoice(draft, question.type, option,
                      question.type === "single_choice" ? undefined : event.target.checked))} />
                  <span>{option}</span>
                </label>)}
              </div>
              <textarea className="cq-custom" rows={1} maxLength={500} placeholder="补充自己的回答"
                aria-label={`补充回答 · ${question.question}`} value={draft.custom}
                onChange={(event) => onDraftChange(applyCustom(draft, question.type, event.target.value))} />
            </>}
        </fieldset>
        <div className="cq-actions">
          <QuestionStageButton answer={answer} stagedAnswer={stagedAnswer} disabled={disabled} className="cq-submit" />
          <span className="cq-sync" data-active={answer !== undefined}>与画布同步</span>
        </div>
      </form>
    </Reveal>
  </section>;
}
