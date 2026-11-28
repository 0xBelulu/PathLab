"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { Icon } from "@/components/ui/icons";
import { NotebookPanel } from "./notebook-panel";

type Frame = { x: number; y: number; width: number; height: number };
type Action = "move" | "resize";
type Gesture = { placed?: Frame; cleanup: () => void };

const edge = 12;
const minWidth = 306;
const minHeight = 220;
const narrowScreen = "(max-width: 850px)";
const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function fit(frame: Frame, area: HTMLElement): Frame {
  const maxWidth = Math.max(1, area.clientWidth - 2 * edge);
  const maxHeight = Math.max(1, area.clientHeight - 2 * edge);
  const width = clamp(frame.width, Math.min(minWidth, maxWidth), maxWidth);
  const height = clamp(frame.height, Math.min(minHeight, maxHeight), maxHeight);
  return {
    x: clamp(frame.x, edge, Math.max(edge, area.clientWidth - edge - width)),
    y: clamp(frame.y, edge, Math.max(edge, area.clientHeight - edge - height)),
    width, height,
  };
}

function readFrame(key: string): Frame | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Frame | null;
    if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return saved;
  } catch { /* 本机存储不可用时按默认位置打开。 */ }
}

export function NotebookWindow({ accountId, canvasRef, closing, onClosed, ...panel }: Omit<ComponentProps<typeof NotebookPanel>, "compact" | "moveHandle"> & {
  canvasRef: RefObject<HTMLDivElement | null>; closing?: boolean; onClosed?: () => void;
}) {
  const instance = useRef<HTMLDivElement>(null);
  const preferred = useRef<Frame | undefined>(undefined);
  const gesture = useRef<Gesture | undefined>(undefined);
  const [frame, setFrame] = useState<Frame>();
  const [action, setAction] = useState<Action>();
  const [settled, setSettled] = useState(false);
  const storageKey = `pathlab:notebook-window:${accountId}`;

  useLayoutEffect(() => {
    const area = instance.current?.parentElement;
    if (!area) return;
    preferred.current = readFrame(storageKey);
    const place = () => {
      if (!area.clientWidth || !area.clientHeight) return;
      const narrow = window.matchMedia(narrowScreen).matches;
      const width = Math.min(420, area.clientWidth - 2 * edge);
      const height = Math.min(narrow ? 310 : 440, area.clientHeight - 2 * edge);
      const canvasRight = canvasRef.current?.offsetWidth ?? area.clientWidth;
      const initial = { x: canvasRight - width - 24, y: narrow ? area.clientHeight - height - edge : 72, width, height };
      const next = fit(gesture.current?.placed ?? preferred.current ?? initial, area);
      setFrame((current) => current && current.x === next.x && current.y === next.y &&
        current.width === next.width && current.height === next.height ? current : next);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(area);
    return () => {
      observer.disconnect();
      gesture.current?.cleanup();
      gesture.current = undefined;
    };
  }, [canvasRef, storageKey]);

  function remember(placed: Frame) {
    preferred.current = placed;
    try { localStorage.setItem(storageKey, JSON.stringify(placed)); } catch { /* 当前窗口仍可移动和缩放。 */ }
  }

  function adjust(origin: Frame, mode: Action, dx: number, dy: number, area: HTMLElement) {
    if (mode === "move") return fit({ ...origin, x: origin.x + dx, y: origin.y + dy }, area);
    const availableWidth = Math.max(1, area.clientWidth - origin.x - edge);
    const availableHeight = Math.max(1, area.clientHeight - origin.y - edge);
    return fit({ ...origin,
      width: clamp(origin.width + dx, Math.min(minWidth, availableWidth), availableWidth),
      height: clamp(origin.height + dy, Math.min(minHeight, availableHeight), availableHeight),
    }, area);
  }

  function begin(event: ReactPointerEvent<HTMLDivElement>) {
    if (!frame || gesture.current || closing || event.button !== 0 || !event.isPrimary || !(event.target instanceof Element) ||
        (panel.picking && window.matchMedia(narrowScreen).matches)) return;
    const element = event.currentTarget;
    const area = element.parentElement;
    if (!area) return;
    const target = event.target;
    let mode: Action;
    if (target.closest(".notebook-window-resize")) mode = "resize";
    else if (target.closest(".notebook-heading") && (!target.closest("button, input, form, .notebook-book-menu") || target.closest(".notebook-window-grip"))) mode = "move";
    else return;
    event.preventDefault();
    const { pointerId, clientX, clientY } = event;
    const origin = frame;
    const active: Gesture = { cleanup };
    gesture.current = active;

    const move = (pointer: PointerEvent) => {
      if (pointer.pointerId !== pointerId) return;
      if (pointer.pointerType === "mouse" && pointer.buttons === 0) {
        finish(pointer);
        return;
      }
      const next = adjust(origin, mode, pointer.clientX - clientX, pointer.clientY - clientY, area);
      active.placed = next;
      setFrame(next);
    };

    function finish(pointer?: Event) {
      if (pointer instanceof PointerEvent && pointer.pointerId !== pointerId) return;
      cleanup();
      if (active.placed) remember(active.placed);
      gesture.current = undefined;
      setAction(undefined);
    }

    function cleanup() {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
      window.removeEventListener("blur", finish);
      if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
    }

    // 调大窗口时指针会先经过原来的边界，仍需接住后续移动和松手事件。
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
    window.addEventListener("blur", finish);
    element.setPointerCapture(pointerId);
    setSettled(true);
    setAction(mode);
  }

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, mode: Action) {
    const delta = arrows[event.key];
    const area = instance.current?.parentElement;
    if (!delta || !area || !frame) return;
    event.preventDefault();
    const step = event.shiftKey ? 36 : 12;
    const next = adjust(frame, mode, delta[0] * step, delta[1] * step, area);
    setFrame(next);
    remember(next);
  }

  const style = frame ? {
    "--notebook-x": `${frame.x}px`, "--notebook-y": `${frame.y}px`,
    "--notebook-width": `${frame.width}px`, "--notebook-height": `${frame.height}px`,
  } as CSSProperties : undefined;

  return <div className="notebook-window" data-window-action={closing ? undefined : action}
    data-settled={settled || undefined} data-closing={closing || undefined}
    style={style} ref={instance} onPointerDown={begin}
    onAnimationEnd={(event) => {
      if (event.target !== event.currentTarget) return;
      if (closing) onClosed?.();
      else setSettled(true);
    }}>
    <NotebookPanel {...panel} accountId={accountId} compact moveHandle={<button type="button" className="icon-button notebook-window-grip"
      title="拖动手记窗口，也可用方向键移动" aria-label="移动手记窗口" onKeyDown={(event) => keyboard(event, "move")}>
      <Icon name="grip" size={14} />
    </button>} />
    <button type="button" className="notebook-window-resize" title="拖动调整大小，也可用方向键调整"
      aria-label="调整手记窗口大小" onKeyDown={(event) => keyboard(event, "resize")} />
  </div>;
}
