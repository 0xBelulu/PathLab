"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

/** 档位滑条手势：测量轨道、rAF 合帧预览、松手提交与键盘调整。 */
export function useSliderGesture({ steps, index, disabled, active = true, onChange }: {
  steps: number;
  index: number;
  disabled: boolean;
  active?: boolean;
  onChange: (index: number) => void;
}) {
  const slider = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [dragRatio, setDragRatio] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const pointerOrigin = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);
  // 拖动期间缓存轨道宽度，避免每个 pointermove 都强制同步布局。
  const trackRect = useRef<{ left: number; width: number } | undefined>(undefined);
  const previewFrame = useRef<number | undefined>(undefined);
  const pendingRatio = useRef<number | undefined>(undefined);

  const cancelPreview = useCallback(() => {
    if (previewFrame.current !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(previewFrame.current);
    }
    previewFrame.current = undefined;
    pendingRatio.current = undefined;
  }, []);

  const flushPreview = useCallback(() => {
    previewFrame.current = undefined;
    const next = pendingRatio.current;
    pendingRatio.current = undefined;
    if (next !== undefined) setDragRatio(next);
  }, []);

  // 触摸事件可高于刷新率：把预览状态合并到每帧最多一次。
  const schedulePreview = useCallback((next: number) => {
    pendingRatio.current = next;
    if (previewFrame.current !== undefined) return;
    if (typeof requestAnimationFrame !== "function") {
      flushPreview();
      return;
    }
    previewFrame.current = requestAnimationFrame(flushPreview);
  }, [flushPreview]);

  const clearDrag = useCallback(() => {
    cancelPreview();
    trackRect.current = undefined;
    pointerOrigin.current = undefined;
    setDragging(false);
    setDragRatio(undefined);
  }, [cancelPreview]);

  useEffect(() => {
    if (!active) clearDrag();
  }, [active, clearDrag]);
  useEffect(() => () => cancelPreview(), [cancelPreview]);

  function ratioAt(clientX: number) {
    const rect = trackRect.current ?? track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }

  function release(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (!disabled && event.type === "pointerup" && pointerOrigin.current) {
      onChange(Math.round(ratioAt(event.clientX) * steps));
    }
    event.currentTarget.releasePointerCapture(event.pointerId);
    clearDrag();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || pointerOrigin.current) return;
    const next = event.key === "Home" ? 0 : event.key === "End" ? steps
      : event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(steps, index + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(0, index - 1) : undefined;
    if (next === undefined) return;
    event.preventDefault();
    onChange(next);
  }

  const ratio = dragRatio ?? Math.min(1, Math.max(0, index / steps));
  return {
    ratio,
    previewIndex: Math.round(ratio * steps),
    previewing: dragRatio !== undefined,
    dragging,
    trackRef: track,
    sliderProps: {
      ref: slider,
      style: { "--reasoning-ratio": ratio } as CSSProperties,
      "data-dragging": dragging || undefined,
      onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
        if (disabled) return;
        const rect = track.current?.getBoundingClientRect();
        if (rect) trackRect.current = { left: rect.left, width: rect.width };
        event.currentTarget.setPointerCapture(event.pointerId);
        pointerOrigin.current = { x: event.clientX, y: event.clientY, moved: false };
        setDragging(false);
        schedulePreview(ratioAt(event.clientX));
      },
      onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const origin = pointerOrigin.current;
        if (!origin) return;
        if (!origin.moved && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4) {
          origin.moved = true;
          setDragging(true);
        }
        if (origin.moved) schedulePreview(ratioAt(event.clientX));
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: clearDrag,
      onKeyDown,
    },
  };
}
