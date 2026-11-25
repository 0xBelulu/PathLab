"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ModelOptions } from "@/lib/model-options";
import { Icon } from "@/components/ui/icons";

export function ModelPicker({ models, value, disabled, onChange }: {
  models: ModelOptions[];
  value?: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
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

  return <div className="model-picker-wrap" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={(event) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    trigger.current?.focus();
    setOpen(false);
  }}>
    <button type="button" ref={trigger} className="model-picker" aria-label="选择模型" aria-haspopup="listbox"
      aria-expanded={open} aria-controls="model-picker-menu" disabled={disabled}
      onClick={() => setOpen((currentOpen) => !currentOpen)} onKeyDown={(event) => {
        if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        event.preventDefault();
        setOpen(true);
      }}>
      <span>{label}</span><Icon name="chevron" size={12} />
    </button>
    <div id="model-picker-menu" ref={menu} className="model-menu" role="listbox" aria-label="选择模型"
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

export function ReasoningPicker({ options, value, disabled, tutorial, onChange, onConfirm }: {
  options: ModelOptions;
  value: string | null;
  disabled: boolean;
  tutorial?: boolean;
  onChange: (value: string) => void;
  onConfirm?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [dragRatio, setDragRatio] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const pointerOrigin = useRef<{ x: number; y: number } | undefined>(undefined);
  useEffect(() => {
    if (!open) {
      setDragRatio(undefined);
      setDragging(false);
    }
  }, [open]);
  const levels = options.reasoningLevels;
  const selected = levels.findIndex(({ id }) => id === value);
  const defaultIndex = levels.findIndex(({ id }) => id === options.defaultReasoningLevel);
  const index = selected >= 0 ? selected : Math.max(0, defaultIndex);
  const label = selected >= 0 ? levels[selected].label : "档位已不可用";
  const steps = Math.max(1, levels.length - 1);
  const recommendedIndex = tutorial ? levels.findIndex(({ id }) => id === "high") : -1;
  const recommended = levels[recommendedIndex];
  const ratio = dragRatio ?? index / steps;
  const previewIndex = Math.round(ratio * steps);
  const previewLevel = levels[Math.min(levels.length - 1, previewIndex)];

  function ratioAt(clientX: number) {
    const rect = slider.current?.getBoundingClientRect();
    if (!rect || rect.width <= 28) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left - 14) / (rect.width - 28)));
  }

  function preview(next: number) {
    setDragRatio(next);
    const level = levels[Math.round(next * steps)];
    if (level && level.id !== value) onChange(level.id);
  }

  function release(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    pointerOrigin.current = undefined;
    setDragging(false);
    setDragRatio(undefined);
  }

  return (
    <div className="reasoning-picker" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.stopPropagation();
      trigger.current?.focus();
      setOpen(false);
    }}>
      <button type="button" ref={trigger} className="reasoning-trigger" aria-expanded={open} data-tutorial-target={tutorial || undefined}
        aria-controls="reasoning-popover" disabled={disabled} onClick={() => setOpen((current) => !current)}>
        <span>思考强度</span><strong>{label}</strong><Icon name="chevron" size={12} />
      </button>
      <div id="reasoning-popover" className="reasoning-popover" hidden={!open || disabled}>
        <div className="reasoning-heading">
          <div><span>思考强度</span> <strong key={label} className="reasoning-value">{label}</strong></div>
        </div>
        {levels.length > 1 && <div id="reasoning-slider" ref={slider} className="reasoning-slider" role="slider"
          tabIndex={disabled ? -1 : 0} aria-label="思考强度档位" aria-orientation="horizontal"
          aria-describedby={recommended ? "reasoning-recommendation" : undefined} data-recommended={Boolean(recommended) || undefined}
          aria-valuemin={0} aria-valuemax={levels.length - 1} aria-valuenow={previewIndex}
          aria-valuetext={previewLevel?.label ?? label} data-dragging={dragging}
          onPointerDown={(event) => {
            if (disabled) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            pointerOrigin.current = { x: event.clientX, y: event.clientY };
            setDragging(false);
            preview(ratioAt(event.clientX));
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const origin = pointerOrigin.current;
            const distance = origin ? Math.hypot(event.clientX - origin.x, event.clientY - origin.y) : 0;
            if (!dragging && distance > 4) {
              setDragging(true);
              preview(ratioAt(event.clientX));
            } else if (dragging) {
              preview(ratioAt(event.clientX));
            }
          }}
          onPointerUp={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            release(event);
            onConfirm?.();
          }} onPointerCancel={release}
          onKeyDown={(event) => {
            const next = event.key === "Home" ? 0 : event.key === "End" ? levels.length - 1
              : event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(levels.length - 1, index + 1)
                : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(0, index - 1) : undefined;
            if (next === undefined) return;
            event.preventDefault();
            const level = levels[next];
            if (level) {
              onChange(level.id);
              onConfirm?.();
            }
          }}>
          <div className="reasoning-track" aria-hidden="true">
            <span className="reasoning-track-fill" style={{ width: `${ratio * 100}%` }} />
            {levels.map((level, tick) => tick > 0 && tick < levels.length - 1
              ? <span key={level.id} className="reasoning-tick"
                data-passed={tick / steps <= ratio} style={{ left: `${(tick / steps) * 100}%` }} />
              : null)}
          </div>
          <span className="reasoning-thumb" aria-hidden="true"
            style={{ left: `calc((100% - 28px) * ${ratio})` }} />
          {recommended && <span className="reasoning-recommendation" id="reasoning-recommendation"
            style={{ left: `calc(14px + (100% - 28px) * ${recommendedIndex / steps})` }}>{recommended.label} · 推荐</span>}
        </div>}
      </div>
    </div>
  );
}
