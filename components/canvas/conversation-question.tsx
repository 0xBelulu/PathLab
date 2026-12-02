"use client";

import type { FormEvent } from "react";
import { AgentQuestionCard, AgentQuestionFields } from "@/components/agent/question-card";
import {
  answerFromDraft, applyChoice, applyCustom, cardAnswersFromDrafts, emptyQuestionDraft,
  formatQuestionAnswer, isQuestionAnswered, isQuestionGroup, questionAnswerFor, questionCardTitle,
  questionItems, sameQuestionAnswers, sameQuestionValue,
  type CanvasAction, type CanvasQuestion, type QuestionAnswer, type QuestionDraft, type UserQuestion,
} from "@/lib/canvas-interactions";
import { Icon } from "@/components/ui/icons";
import { QuestionStageButton } from "@/components/canvas/questions-form";

function renderSubQuestionField(
  item: UserQuestion,
  draft: QuestionDraft,
  update: (next: QuestionDraft) => void,
) {
  return <AgentQuestionFields title={item.question} options={item.type === "text" ? undefined : item.options}
    multiple={item.type === "multiple_choice"} choices={draft.choices} custom={draft.custom}
    onChoice={(option, checked) => update(applyChoice(draft, item.type, option, checked))}
    onCustom={(custom) => update(item.type === "text" ? { choices: [], custom } : applyCustom(draft, item.type, custom))} />;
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
    return <AgentQuestionCard title={title} answered>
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
    </AgentQuestionCard>;
  }

  const stagedCount = savedAnswers ? Object.keys(savedAnswers).length : 0;
  const statusLabel = hasStaged
    ? (items.length > 1 ? `已暂存 · ${stagedCount}/${items.length} 题` : "已暂存")
    : hasAnswer
      ? (items.length > 1 ? `已答 ${answeredCount}/${items.length} 题` : "已填未暂存")
      : (items.length > 1 ? `共 ${items.length} 题` : "点击作答");

  return <AgentQuestionCard title={title} status={statusLabel} state={hasStaged ? "staged" : hasAnswer ? "draft" : "idle"}
    onSubmit={submit} disabled={disabled}
    fields={single ? renderSubQuestionField(items[0], itemDraft(items[0]), (next) => writeItemDraft(items[0], next)) : (
      <div className="cq-items-scroll">
        {items.map((item, idx) => (
          <div className="cq-subitem" key={item.id}>
            <p className="cq-subitem-title">
              <span className="cq-subitem-index">{String(idx + 1).padStart(2, "0")}</span>
              {item.question}
            </p>
            {renderSubQuestionField(item, itemDraft(item), (next) => writeItemDraft(item, next))}
          </div>
        ))}
      </div>
    )}
    actions={<>
      <QuestionStageButton staged={hasStaged} unchanged={unchanged} remove={canRemove}
        disabled={disabled || (!hasStaged && !hasAnswer)} className="cq-submit" />
      <span className="cq-sync" data-active={hasAnswer}>与画布同步</span>
    </>} />;
}
