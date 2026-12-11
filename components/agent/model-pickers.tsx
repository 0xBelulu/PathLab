"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ModelOptions } from "@/lib/model-options";
import { Icon } from "@/components/ui/icons";
import { usePopover } from "@/hooks/use-popover";
import { useSliderGesture } from "@/hooks/use-slider-gesture";

export function ModelPicker({ models, value, disabled, onChange }: {
  models: ModelOptions[];
  value?: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const { open, setOpen, trigger, containerProps } = usePopover();
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const current = models.find(({ id }) => id === value);
  const label = current?.name ?? (value ? "原模型已不可用" : "选择模型");

  useEffect(() => {
    if (!open) return;
    const options = menu.current?.querySelectorAll<HTMLButtonElement>("[role=option]");
    const selected = options?.[models.findIndex(({ id }) => id === value)];
    (selected ?? options?.[0])?.focus();
  }, [open, models, value]);

  function choose(id: string) {
    setOpen(false);
    trigger.current?.focus();
    if (id !== value) onChange(id);
  }

  return <div className="model-picker-wrap" {...containerProps}>
    <button type="button" ref={trigger} className="model-picker" aria-label="选择模型" aria-haspopup="listbox"
      aria-expanded={open} aria-controls={menuId} disabled={disabled}
      onClick={() => setOpen(!open)} onKeyDown={(event) => {
        if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        event.preventDefault();
        setOpen(true);
      }}>
      <span>{label}</span><Icon name="chevron" size={12} />
    </button>
    <div id={menuId} ref={menu} className="model-menu" role="listbox" aria-label="选择模型"
      hidden={!open || disabled} onKeyDown={(event) => {
        const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=option]"));
        const at = options.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown" ? (at + 1) % options.length
          : event.key === "ArrowUp" ? (at - 1 + options.length) % options.length
            : event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : undefined;
        if (next === undefined) return;
        event.preventDefault();
        options[next]?.focus();
      }}>
      {models.map(({ id, name }) => <button key={id} type="button" role="option" aria-selected={id === value}
        tabIndex={-1} onClick={() => choose(id)}>
        <span>{name}</span>
        {id === value && <Icon name="check" size={13} />}
      </button>)}
    </div>
  </div>;
}

export function ReasoningPicker({ options, value, disabled, onChange, open: controlledOpen, onOpenChange, inlineLabel,
  highlightTrigger, highlightLevel, showLevelLabels }: {
  options: ModelOptions;
  value: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  inlineLabel?: string;
  highlightTrigger?: boolean;
  highlightLevel?: string;
  showLevelLabels?: boolean;
}) {
  const { open, setOpen, trigger, containerProps } = usePopover({ open: controlledOpen, onOpenChange });
  const inline = inlineLabel !== undefined;
  const popoverId = useId();
  const levels = options.reasoningLevels;
  const selected = levels.findIndex(({ id }) => id === value);
  const defaultIndex = levels.findIndex(({ id }) => id === options.defaultReasoningLevel);
  const index = selected >= 0 ? selected : Math.max(0, defaultIndex);
  const label = selected >= 0 ? levels[selected].label : "档位已不可用";
  const steps = Math.max(1, levels.length - 1);
  const { sliderProps, trackRef, ratio, previewIndex, previewing } = useSliderGesture({
    steps,
    index,
    disabled,
    active: (inline || open) && !disabled,
    onChange: (next) => {
      const level = levels[next];
      if (level && level.id !== value) onChange(level.id);
    },
  });
  const previewLevel = levels[Math.min(levels.length - 1, previewIndex)];
  const displayLabel = previewing ? previewLevel?.label ?? label : label;
  const valueLabel = <strong key={displayLabel} className="reasoning-value">{displayLabel}</strong>;
  const control = <>
    <div className="reasoning-heading">
      {inline ? <><span>{inlineLabel}</span>{valueLabel}</> : <div><span>思考强度</span> {valueLabel}</div>}
    </div>
    {levels.length > 1 && <div className="reasoning-slider" {...sliderProps}
      role="slider" tabIndex={disabled ? -1 : 0} aria-label={inlineLabel ?? "思考强度档位"} aria-orientation="horizontal"
      aria-disabled={disabled || undefined} aria-valuemin={0} aria-valuemax={levels.length - 1} aria-valuenow={previewIndex}
      aria-valuetext={previewLevel?.label ?? label}>
      <div className="reasoning-track" ref={trackRef} aria-hidden="true">
        <span className="reasoning-track-fill" />
        {levels.map((level, tick) => {
          const highlighted = level.id === highlightLevel;
          if (!inline && !highlighted && (tick === 0 || tick === levels.length - 1)) return null;
          return <span key={level.id} className="reasoning-tick" data-tutorial-highlight={highlighted ? "tick" : undefined}
            data-passed={tick / steps <= ratio} style={{ left: `${(tick / steps) * 100}%` }}>
            {highlighted && <span>{level.label}</span>}
          </span>;
        })}
      </div>
      <span className="reasoning-thumb" aria-hidden="true" />
    </div>}
    {showLevelLabels && levels.length > 1 && <div className="reasoning-level-labels" aria-hidden="true">
      {levels.map((level, index) => <span key={level.id} data-selected={index === (previewing ? previewIndex : selected) || undefined}>
        {level.label}
      </span>)}
    </div>}
    {showLevelLabels && selected < 0 && levels.length === 1 && <button className="paper-action" type="button"
      disabled={disabled} onClick={() => onChange(levels[0].id)}>使用{levels[0].label}档</button>}
  </>;

  if (inline) return <div className="reasoning-inline">{control}</div>;

  return (
    <div className="reasoning-picker" {...containerProps}>
      <button type="button" ref={trigger} className="reasoning-trigger" aria-expanded={open}
        aria-controls={popoverId} disabled={disabled} onClick={() => setOpen(!open)}
        data-tutorial-highlight={highlightTrigger ? "target" : undefined}>
        <span>思考强度</span><strong>{label}</strong><Icon name="chevron" size={12} />
      </button>
      <div id={popoverId} className="reasoning-popover" hidden={!open || disabled}>{control}</div>
    </div>
  );
}
