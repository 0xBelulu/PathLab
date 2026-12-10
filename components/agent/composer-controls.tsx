"use client";

import { useEffect, useId, useState, type FormEventHandler, type ReactNode, type RefObject } from "react";
import { ModelPicker, ReasoningPicker } from "@/components/agent/model-pickers";
import { preferredForModel } from "@/lib/client/model-preferences";
import { configuredSelection, type ModelOptions, type ModelSelection } from "@/lib/model-options";

export function ComposerTextarea({ value, inputRef, readOnly, disabled, required, placeholder, label = "你的消息", maxLength = 2000, rows = 2, onChange }: {
  value: string;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  label?: string;
  maxLength?: number;
  rows?: number;
  onChange?: (value: string) => void;
}) {
  const id = useId();
  return <>
    <label className="visually-hidden" htmlFor={id}>{label}</label>
    <textarea id={id} ref={inputRef} value={value} maxLength={maxLength} rows={rows} required={required}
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

export function ComposerModelOptions({ models, selection, ready = true, disabled, open, onOpenChange, onChange }: {
  models: ModelOptions[];
  selection?: ModelSelection;
  ready?: boolean;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (selection: ModelSelection) => void;
}) {
  if (!models.length) return null;
  const model = models.find(({ id }) => id === selection?.modelId);
  return <div className="composer-options" data-preferences-ready={ready}>
    <ModelPicker models={models} value={selection?.modelId} disabled={disabled} onChange={(id) => {
      const next = models.find((item) => item.id === id);
      if (next) onChange(preferredForModel(next));
    }} />
    {model && model.reasoningLevels.length > 0 && <ReasoningPicker key={model.id} options={model}
      value={selection?.reasoningLevel ?? null} disabled={disabled} open={open} onOpenChange={onOpenChange}
      onChange={(level) => onChange({ modelId: model.id, reasoningLevel: level })} />}
    {model && !model.reasoningLevels.length && selection?.reasoningLevel != null && <button className="secondary" type="button"
      disabled={disabled} onClick={() => onChange(configuredSelection(model))}>使用当前配置</button>}
  </div>;
}

/** 首页信封与探索页输入栏共用的外壳：包层、看山、模型行与发送键的插槽。 */
export function ComposerLetter({
  inResearch, entering, onSettled, greeting, input, options, action, staged, formClassName, onSubmit, toolbarStart,
  reasoningOpen: controlledOpen, onReasoningOpenChange,
}: {
  inResearch: boolean;
  entering?: boolean;
  onSettled?: () => void;
  greeting?: (paused: boolean) => ReactNode;
  input: ReactNode;
  options?: (open: boolean, setOpen: (open: boolean) => void) => ReactNode;
  action: ReactNode;
  toolbarStart?: ReactNode;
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
        {toolbarStart ? <div className="composer-toolbar">
          {toolbarStart}
          {options?.(open, setOpen)}
          {action}
        </div> : <>
          {options?.(open, setOpen)}
          {action}
        </>}
      </form>
    </div>
  );
}
