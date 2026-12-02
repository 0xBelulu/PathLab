"use client";

import type { ComponentProps, FormEventHandler, ReactNode, RefObject } from "react";
import { ComposerLetter, ComposerModelOptions, ComposerTextarea } from "@/components/agent/composer-controls";
import { Icon } from "@/components/ui/icons";
import type { ModelOptions, ModelSelection } from "@/lib/model-options";

export function ComposerSendButton({ disabled, highlightSend, description, title }: {
  disabled: boolean; highlightSend?: boolean; description?: string; title: string;
}) {
  return <button className="primary send-button" type="submit" disabled={disabled} aria-label="发送消息"
    data-tutorial-highlight={highlightSend ? "accent" : undefined} aria-describedby={description} title={title}>
    <Icon name="send" size={19} />
  </button>;
}

export type AgentQuickReply = { label: string; disabled?: boolean; onClick: () => void };

export type AgentComposerProps = {
  draft: string;
  onDraftChange: (text: string) => void;
  onSubmitText?: (text: string) => void;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  models: ModelOptions[];
  selection?: ModelSelection;
  onChangeSelection: (selection: ModelSelection) => void;
  disabled?: boolean;
  busy?: boolean;
  inputDisabled?: boolean;
  inputRequired?: boolean;
  selectionLocked?: boolean;
  sendDisabled?: boolean;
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
  letter?: Pick<ComponentProps<typeof ComposerLetter>, "inResearch" | "entering" | "onSettled" | "greeting" | "staged">;
};

export function AgentComposer({ draft, onDraftChange, onSubmitText, onSubmit, models, selection, onChangeSelection,
  disabled = false, busy = false, inputDisabled = disabled || busy, inputRequired = true, selectionLocked = disabled || busy,
  sendDisabled = disabled || busy || !draft.trim(), preferencesReady, placeholder = "发送消息…", label, maxLength, inputRef,
  quickReplies, quickRepliesLabel = "快捷回答", quickRepliesClassName, hideInput, disabledReason, sendDescription,
  action, letter = { inResearch: true },
}: AgentComposerProps) {
  const choices = quickReplies?.length ? <div
    className={quickRepliesClassName ? `agent-quick-replies ${quickRepliesClassName}` : "agent-quick-replies"}
    role="group" aria-label={quickRepliesLabel}>
    {quickReplies.map(({ label: text, disabled: unavailable, onClick }) => <button key={text} className="paper-action" type="button"
      disabled={disabled || busy || unavailable} onClick={onClick}>{text}</button>)}
  </div> : null;

  return <>
    {choices}
    {!hideInput && <ComposerLetter {...letter} formClassName={models.length ? "composer with-model" : "composer"}
      onSubmit={onSubmit ?? ((event) => {
        event.preventDefault();
        const text = draft.trim();
        if (!sendDisabled && text) onSubmitText?.(text);
      })}
      input={<ComposerTextarea value={draft} inputRef={inputRef} label={label} maxLength={maxLength} required={inputRequired}
        disabled={inputDisabled} onChange={onDraftChange} placeholder={placeholder} />}
      options={(open, setOpen) => <ComposerModelOptions models={models} selection={selection} ready={preferencesReady}
        disabled={selectionLocked} open={open} onOpenChange={setOpen} onChange={onChangeSelection} />}
      action={action ?? <ComposerSendButton disabled={sendDisabled} description={sendDescription}
        title={disabledReason || (busy ? "正在处理" : draft.trim() ? "发送消息" : "请输入消息")} />} />}
  </>;
}
