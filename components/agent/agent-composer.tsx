"use client";

import type { ComponentProps, FormEventHandler, ReactNode, RefObject } from "react";
import { ComposerLetter, ComposerModelOptions, ComposerTextarea } from "@/components/agent/composer-controls";
import { ComposerQuestions, type ComposerQuestionGroup } from "@/components/agent/composer-questions";
import { Icon } from "@/components/ui/icons";
import { normalizeQuestionAnswer, type AgentQuestionAnswer } from "@/lib/agent-questions";
import type { ModelOptions, ModelSelection } from "@/lib/model-options";

export function ComposerSendButton({ disabled, highlightSend, description, title, label }: {
  disabled: boolean; highlightSend?: boolean; description?: string; title: string; label?: string;
}) {
  return <button className="primary send-button" type="submit" disabled={disabled} aria-label={label ?? "发送消息"}
    data-tutorial-highlight={highlightSend ? "accent" : undefined} aria-describedby={description} title={title}>
    <Icon name="send" size={19} />
  </button>;
}

export type AgentQuickReply = { label: string; disabled?: boolean; onClick: () => void };

export type AgentComposerProps = {
  draft: string;
  onDraftChange: (text: string) => void;
  onSubmitText?: (text: string) => void;
  onSubmitAnswers?: (text: string, answers: AgentQuestionAnswer[]) => void;
  questions?: ComposerQuestionGroup & { answers: AgentQuestionAnswer[]; onChange: (answers: AgentQuestionAnswer[]) => void };
  onSubmit?: FormEventHandler<HTMLFormElement>;
  models: ModelOptions[];
  selection?: ModelSelection;
  onChangeSelection: (selection: ModelSelection) => void;
  disabled?: boolean;
  busy?: boolean;
  inputDisabled?: boolean;
  readOnlyDraft?: boolean;
  inputRequired?: boolean;
  selectionLocked?: boolean;
  sendDisabled?: boolean;
  hasAttachments?: boolean;
  preferencesReady?: boolean;
  placeholder?: string;
  label?: string;
  maxLength?: number;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  quickReplies?: AgentQuickReply[];
  quickRepliesLabel?: string;
  quickRepliesClassName?: string;
  hideInput?: boolean;
  disabledReason?: string;
  sendDescription?: string;
  action?: ReactNode;
  leading?: ReactNode;
  toolbarStart?: ReactNode;
  letter?: Pick<ComponentProps<typeof ComposerLetter>, "inResearch" | "entering" | "onSettled" | "greeting" | "staged">;
};

export function AgentComposer({ draft, onDraftChange, onSubmitText, onSubmitAnswers, questions, onSubmit, models, selection, onChangeSelection,
  disabled = false, busy = false, inputDisabled = disabled || busy, readOnlyDraft, inputRequired = true, selectionLocked = disabled || busy,
  sendDisabled: submitDisabled, hasAttachments, preferencesReady, placeholder = "发送消息…", label, maxLength, inputRef,
  quickReplies, quickRepliesLabel = "快捷回答", quickRepliesClassName, hideInput, disabledReason, sendDescription,
  action, leading, toolbarStart, letter = { inResearch: true },
}: AgentComposerProps) {
  const answers = questions?.answers.flatMap(({ question, answer }) => {
    const normalized = normalizeQuestionAnswer(answer);
    return normalized === undefined ? [] : [{ question, answer: normalized }];
  }) ?? [];
  const sendDisabled = submitDisabled ?? (disabled || busy || (!draft.trim() && !answers.length && !hasAttachments));
  const sendLabel = questions ? (answers.length ? `发送 ${answers.length} 项回答` : "发送") : undefined;
  const choices = quickReplies?.length ? <div
    className={quickRepliesClassName ? `agent-quick-replies ${quickRepliesClassName}` : "agent-quick-replies"}
    role="group" aria-label={quickRepliesLabel}>
    {quickReplies.map(({ label: text, disabled: unavailable, onClick }) => <button key={text} className="paper-action" type="button"
      disabled={disabled || busy || unavailable} onClick={onClick}>{text}</button>)}
  </div> : null;

  return <>
    {choices}
    {questions && <ComposerQuestions key={questions.id} {...questions} disabled={inputDisabled} />}
    {!hideInput && <ComposerLetter {...letter} formClassName={`composer${models.length ? " with-model" : ""}${questions ? " is-compact" : ""}`}
      onSubmit={onSubmit ?? ((event) => {
        event.preventDefault();
        const text = draft.trim();
        if (sendDisabled) return;
        if (onSubmitAnswers && (text || answers.length || hasAttachments)) onSubmitAnswers(text, answers);
        else if (text) onSubmitText?.(text);
      })}
      input={<>
        {leading}
        <ComposerTextarea value={draft} inputRef={inputRef} label={label} maxLength={maxLength} rows={questions ? 1 : undefined} required={inputRequired && !answers.length && !hasAttachments}
          disabled={inputDisabled} readOnly={readOnlyDraft} onChange={onDraftChange} placeholder={placeholder} />
      </>}
      toolbarStart={toolbarStart}
      options={(open, setOpen) => <ComposerModelOptions models={models} selection={selection} ready={preferencesReady}
        disabled={selectionLocked} open={open} onOpenChange={setOpen} onChange={onChangeSelection} />}
      action={action ?? <ComposerSendButton disabled={sendDisabled} description={sendDescription} label={sendLabel}
        title={disabledReason || (busy ? "正在处理" : sendLabel ?? (draft.trim() || hasAttachments ? "发送消息" : "请输入消息"))} />} />}
  </>;
}
