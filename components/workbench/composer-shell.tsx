"use client";

import { useEffect, useState, type FormEventHandler, type ReactNode, type RefObject } from "react";

export function ComposerTextarea({ value, inputRef, readOnly, disabled, required, placeholder, onChange }: {
  value: string;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  onChange?: (value: string) => void;
}) {
  return <>
    <label className="visually-hidden" htmlFor="idea-message">你的消息</label>
    <textarea id="idea-message" ref={inputRef} value={value} maxLength={2000} rows={2} required={required}
      disabled={disabled} readOnly={readOnly}
      onChange={onChange ? (event) => onChange(event.target.value) : undefined}
      onKeyDown={readOnly || disabled ? undefined : (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }
      }}
      placeholder={placeholder} />
  </>;
}

/** 首页信封与探索页输入栏共用的外壳：包层、看山、模型行与发送键的插槽。 */
export function ComposerLetter({
  inResearch, entering, onSettled, greeting, input, options, action, staged, formClassName, onSubmit,
  reasoningOpen: controlledOpen, onReasoningOpenChange,
}: {
  inResearch: boolean;
  entering?: boolean;
  onSettled?: () => void;
  greeting?: (paused: boolean) => ReactNode;
  input: ReactNode;
  options?: (open: boolean, setOpen: (open: boolean) => void) => ReactNode;
  action: ReactNode;
  staged?: ReactNode;
  formClassName?: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  reasoningOpen?: boolean;
  onReasoningOpenChange?: (open: boolean) => void;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onReasoningOpenChange ?? setLocalOpen;
  // 切换首页/探索页时收起弹层，避免带着旧状态复用输入区。
  useEffect(() => { setLocalOpen(false); }, [inResearch]);

  return (
    <div className={inResearch ? "composer-dock" : "home-letter"}
      data-letter-entering={!inResearch && entering ? "true" : undefined}
      onFocusCapture={entering ? onSettled : undefined}
      onPointerDownCapture={entering ? onSettled : undefined}>
      {!inResearch && <div className="home-envelope" aria-hidden="true">
        <div className="home-envelope-flap" />
        <div className="home-envelope-pocket" />
      </div>}
      {staged}
      <form className={formClassName ?? "composer"} onSubmit={onSubmit}
        onAnimationEnd={entering ? (event) => {
          if (event.target === event.currentTarget) onSettled?.();
        } : undefined}>
        {!inResearch && greeting?.(open)}
        {input}
        {options?.(open, setOpen)}
        {action}
      </form>
    </div>
  );
}
