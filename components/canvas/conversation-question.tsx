"use client";

import { useId, useState, type FormEvent } from "react";
import {
  answerFromDraft, applyChoice, applyCustom, cardAnswersFromDrafts, emptyQuestionDraft,
  formatQuestionAnswer, isQuestionAnswered, isQuestionGroup, questionAnswerFor, questionCardTitle,
  questionItems, sameQuestionAnswers, sameQuestionValue,
  type CanvasAction, type CanvasQuestion, type QuestionAnswer, type QuestionDraft, type UserQuestion,
} from "@/lib/canvas-interactions";
import { Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { QuestionStageButton } from "@/components/canvas/questions-form";

function renderSubQuestionField(
  item: UserQuestion,
  draft: QuestionDraft,
  update: (next: QuestionDraft) => void,
  name: string,
) {
  if (item.type === "text") {
    return <textarea className="cq-custom" rows={2} maxLength={500} placeholder="写下你的回答" aria-label={item.question}
      value={draft.custom} onChange={(event) => update({ choices: [], custom: event.target.value })} />;
  }
  return <>
    <div className="cq-options">
      {item.options.map((option) => <label key={option} className="cq-option">
        <input type={item.type === "single_choice" ? "radio" : "checkbox"} name={name}
          checked={draft.choices.includes(option)}
          onChange={(event) => update(applyChoice(draft, item.type, option, event.target.checked))} />
        <span>{option}</span>
      </label>)}
    </div>
    <textarea className="cq-custom" rows={1} maxLength={500} placeholder="补充自己的回答"
      aria-label={`自定义回答：${item.question}`} value={draft.custom}
      onChange={(event) => update(applyCustom(draft, item.type, event.target.value))} />
  </>;
}

export function ConversationQuestion({
  question, answeredInConversation, draft, onDraftChange, draftFor, onDraftForChange,
  stagedAnswer, stagedAnswers, disabled, onStage, onUnstage,
}: {
  question: CanvasQuestion;
  answeredInConversation: boolean;
  draft?: QuestionDraft;
  onDraftChange?: (draft: QuestionDraft) => void;
  draftFor?: (itemId: string) => QuestionDraft;
  onDraftForChange?: (itemId: string, draft: QuestionDraft) => void;
  stagedAnswer?: NonNullable<QuestionAnswer>;
  stagedAnswers?: Record<string, NonNullable<QuestionAnswer>>;
  disabled: boolean;
  onStage: (action: CanvasAction) => void;
  onUnstage?: (id: string) => void;
}) {
  const panelId = useId();
  const fieldPrefix = useId();
  const [open, setOpen] = useState(false);

  const items = questionItems(question);
  const group = isQuestionGroup(question);
  const title = questionCardTitle(question);
  const itemDraft = (item: UserQuestion) => draftFor ? draftFor(item.id) : (draft ?? emptyQuestionDraft);
  const writeItemDraft = (item: UserQuestion, next: QuestionDraft) => {
    if (onDraftForChange) onDraftForChange(item.id, next);
    else onDraftChange?.(next);
  };

  const currentAnswers = cardAnswersFromDrafts(question, itemDraft);
  const answeredCount = Object.keys(currentAnswers).length;
  const hasAnswer = answeredCount > 0;
  const savedAnswers = stagedAnswers ?? (stagedAnswer !== undefined ? { [items[0].id]: stagedAnswer } : undefined);
  const hasStaged = savedAnswers !== undefined && Object.keys(savedAnswers).length > 0;
  const single = items.length === 1;
  const unchanged = single
    ? hasStaged && sameQuestionValue(currentAnswers[items[0].id], savedAnswers[items[0].id])
    : hasStaged && sameQuestionAnswers(currentAnswers, savedAnswers);
  const canRemove = hasStaged && !hasAnswer;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!hasAnswer) {
      if (hasStaged) onUnstage?.(question.id);
      return;
    }
    if (group) {
      onStage({ type: "answer", id: question.id, version: question.version, answers: currentAnswers });
    } else {
      onStage({ type: "answer", id: question.id, version: question.version, answer: currentAnswers[question.id] });
    }
  }

  if (answeredInConversation) {
    return <div className="conversation-question-receipt">
      <Icon name="check" size={13} /><span>画布上的这个问题已回答 · {title}</span>
    </div>;
  }

  if (isQuestionAnswered(question)) {
    const answeredItems = items.flatMap((item) => {
      const value = questionAnswerFor(question, item.id);
      return value !== undefined ? [{ item, value }] : [];
    });
    return <section className="conversation-question" data-answered="true">
      <div className="conversation-question-head is-static">
        <span className="conversation-question-row">
          <span className="icon-box"><Icon name="check" size={13} /></span>
          <span className="cq-name">留给你的问题</span>
          <span className="cq-status" data-state="answered"><i />已提交</span>
        </span>
        <span className="cq-question">{title}</span>
      </div>
      {single ? (
        <p className="cq-answer">{formatQuestionAnswer(questionAnswerFor(question, items[0].id))}</p>
      ) : (
        <div className="cq-answer-list">
          {answeredItems.map(({ item, value }) => (
            <p className="cq-answer" key={item.id}>
              <span className="cq-answer-item-q">{item.question}：</span>
              {formatQuestionAnswer(value)}
            </p>
          ))}
        </div>
      )}
    </section>;
  }

  const stagedCount = savedAnswers ? Object.keys(savedAnswers).length : 0;
  const statusLabel = hasStaged
    ? (items.length > 1 ? `已暂存 · ${stagedCount}/${items.length} 题` : "已暂存")
    : hasAnswer
      ? (items.length > 1 ? `已答 ${answeredCount}/${items.length} 题` : "已填未暂存")
      : (items.length > 1 ? `共 ${items.length} 题` : "点击作答");

  return <section className="conversation-question" data-open={open}>
    <button type="button" className="conversation-question-head" aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen((was) => !was)}>
      <span className="conversation-question-row">
        <span className="icon-box"><Icon name="question" size={13} /></span>
        <span className="cq-name">留给你的问题</span>
        <span className="cq-status" data-state={hasStaged ? "staged" : hasAnswer ? "draft" : "idle"}>
          <i />{statusLabel}
        </span>
        <span className="expand-icon"><Icon name="chevron" size={12} /></span>
      </span>
      <span className="cq-question">{title}</span>
    </button>
    <Reveal open={open} id={panelId}>
      <form className="cq-form" aria-label={title} onSubmit={submit}>
        <fieldset className="cq-fieldset" disabled={disabled}>
          {single ? renderSubQuestionField(items[0], itemDraft(items[0]), (next) => writeItemDraft(items[0], next), `${fieldPrefix}-${items[0].id}`) : (
            <div className="cq-items-scroll">
              {items.map((item, idx) => (
                <div className="cq-subitem" key={item.id}>
                  <p className="cq-subitem-title">
                    <span className="cq-subitem-index">{String(idx + 1).padStart(2, "0")}</span>
                    {item.question}
                  </p>
                  {renderSubQuestionField(item, itemDraft(item), (next) => writeItemDraft(item, next), `${fieldPrefix}-${item.id}`)}
                </div>
              ))}
            </div>
          )}
        </fieldset>
        <div className="cq-actions">
          <QuestionStageButton
            staged={hasStaged}
            unchanged={unchanged}
            remove={canRemove}
            disabled={disabled || (!hasStaged && !hasAnswer)}
            className="cq-submit"
          />
          <span className="cq-sync" data-active={hasAnswer}>与画布同步</span>
        </div>
      </form>
    </Reveal>
  </section>;
}
