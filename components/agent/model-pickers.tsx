"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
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

export function ReasoningPicker({ options, value, disabled, onChange, open: controlledOpen, onOpenChange,
  highlightTrigger, highlightLevel }: {
  options: ModelOptions;
  value: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  highlightTrigger?: boolean;
  highlightLevel?: string;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;
  const [dragRatio, setDragRatio] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const pointerOrigin = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);
  // 拖动期间缓存滑条宽度，避免每个 pointermove 都强制同步布局。
  const sliderRect = useRef<{ left: number; width: number } | undefined>(undefined);
  const previewFrame = useRef<number | undefined>(undefined);
  const pendingRatio = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!open) {
      cancelPreview();
      sliderRect.current = undefined;
      pointerOrigin.current = undefined;
      setDragRatio(undefined);
      setDragging(false);
    }
  }, [open]);
  useEffect(() => () => cancelPreview(), []);
  const levels = options.reasoningLevels;
  const selected = levels.findIndex(({ id }) => id === value);
  const defaultIndex = levels.findIndex(({ id }) => id === options.defaultReasoningLevel);
  const index = selected >= 0 ? selected : Math.max(0, defaultIndex);
  const label = selected >= 0 ? levels[selected].label : "档位已不可用";
  const steps = Math.max(1, levels.length - 1);
  const ratio = dragRatio ?? index / steps;
  const previewIndex = Math.round(ratio * steps);
  const previewLevel = levels[Math.min(levels.length - 1, previewIndex)];
  const displayLabel = dragRatio !== undefined ? previewLevel?.label ?? label : label;

  function ratioAt(clientX: number) {
    const rect = sliderRect.current ?? slider.current?.getBoundingClientRect();
    if (!rect || rect.width <= 28) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left - 14) / (rect.width - 28)));
  }

  function flushPreview() {
    previewFrame.current = undefined;
    const next = pendingRatio.current;
    pendingRatio.current = undefined;
    if (next !== undefined) setDragRatio(next);
  }

  // 触摸事件可高于刷新率：把预览状态合并到每帧最多一次。
  function schedulePreview(next: number) {
    pendingRatio.current = next;
    if (previewFrame.current !== undefined) return;
    if (typeof requestAnimationFrame !== "function") {
      flushPreview();
      return;
    }
    previewFrame.current = requestAnimationFrame(flushPreview);
  }

  function cancelPreview() {
    if (previewFrame.current !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(previewFrame.current);
    }
    previewFrame.current = undefined;
    pendingRatio.current = undefined;
  }

  function clearDrag() {
    cancelPreview();
    sliderRect.current = undefined;
    pointerOrigin.current = undefined;
    setDragging(false);
    setDragRatio(undefined);
  }

  function release(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (!disabled && event.type === "pointerup" && pointerOrigin.current) {
      const level = levels[Math.round(ratioAt(event.clientX) * steps)];
      if (level && level.id !== value) onChange(level.id);
    }
    event.currentTarget.releasePointerCapture(event.pointerId);
    clearDrag();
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
      <button type="button" ref={trigger} className="reasoning-trigger" aria-expanded={open}
        aria-controls="reasoning-popover" disabled={disabled} onClick={() => setOpen(!open)}
        data-tutorial-highlight={highlightTrigger ? "target" : undefined}>
        <span>思考强度</span><strong>{label}</strong><Icon name="chevron" size={12} />
      </button>
      <div id="reasoning-popover" className="reasoning-popover" hidden={!open || disabled}>
        <div className="reasoning-heading">
          <div><span>思考强度</span> <strong key={displayLabel} className="reasoning-value">
            {displayLabel}
          </strong></div>
        </div>
        {levels.length > 1 && <div id="reasoning-slider" ref={slider} className="reasoning-slider"
          style={{ "--reasoning-ratio": ratio } as CSSProperties}
          role="slider" tabIndex={disabled ? -1 : 0} aria-label="思考强度档位" aria-orientation="horizontal"
          aria-valuemin={0} aria-valuemax={levels.length - 1} aria-valuenow={previewIndex}
          aria-valuetext={previewLevel?.label ?? label} data-dragging={dragging}
          onPointerDown={(event) => {
            if (disabled) return;
            const rect = event.currentTarget.getBoundingClientRect();
            sliderRect.current = { left: rect.left, width: rect.width };
            event.currentTarget.setPointerCapture(event.pointerId);
            pointerOrigin.current = { x: event.clientX, y: event.clientY, moved: false };
            setDragging(false);
            schedulePreview(ratioAt(event.clientX));
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const origin = pointerOrigin.current;
            if (!origin) return;
            if (!origin.moved && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4) {
              origin.moved = true;
              setDragging(true);
            }
            if (origin.moved) schedulePreview(ratioAt(event.clientX));
          }}
          onPointerUp={release} onPointerCancel={release}
          onLostPointerCapture={clearDrag}
          onKeyDown={(event) => {
            if (disabled || pointerOrigin.current) return;
            const next = event.key === "Home" ? 0 : event.key === "End" ? levels.length - 1
              : event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(levels.length - 1, index + 1)
                : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(0, index - 1) : undefined;
            if (next === undefined) return;
            event.preventDefault();
            const level = levels[next];
            if (level) onChange(level.id);
          }}>
          <div className="reasoning-track" aria-hidden="true">
            <span className="reasoning-track-fill" />
            {levels.map((level, tick) => {
              const highlighted = level.id === highlightLevel;
              if (!highlighted && (tick === 0 || tick === levels.length - 1)) return null;
              return <span key={level.id} className="reasoning-tick" data-tutorial-highlight={highlighted ? "tick" : undefined}
                data-passed={tick / steps <= ratio} style={{ left: `${(tick / steps) * 100}%` }}>
                {highlighted && <span>{level.label}</span>}
              </span>;
            })}
          </div>
          <span className="reasoning-thumb" aria-hidden="true" />
        </div>}
      </div>
    </div>
  );
}
