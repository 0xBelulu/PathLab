"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { Icon } from "@/components/ui/icons";
import { arrowDelta } from "@/lib/client/floating-placement";
import { useDragGesture, useDragTransform } from "@/hooks/use-drag-gesture";
import { NotebookPanel } from "./notebook-panel";

type Frame = { x: number; y: number; width: number; height: number };
type Action = "move" | "resize";

const edge = 12;
const minWidth = 306;
const minHeight = 220;
const narrowScreen = "(max-width: 850px)";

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

export function NotebookWindow({ accountId, ephemeral, canvasRef, closing, onClosed, ...panel }: Omit<ComponentProps<typeof NotebookPanel>, "compact" | "moveHandle"> & {
  canvasRef: RefObject<HTMLDivElement | null>; closing?: boolean; onClosed?: () => void;
}) {
  const { ref: instance, preview, commit: commitTransform, clear: clearTransform } = useDragTransform<HTMLDivElement>();
  const preferred = useRef<Frame | undefined>(undefined);
  const gestureFrame = useRef<Frame | undefined>(undefined);
  const [frame, setFrame] = useState<Frame>();
  const [action, setAction] = useState<Action>();
  const [settled, setSettled] = useState(false);
  const storageKey = `pathlab:notebook-window:${accountId}`;

  const { dragProps } = useDragGesture<{ mode: Action; origin: Frame; area: HTMLElement; placed?: Frame }>({
    onStart: () => setSettled(true),
    begin(event) {
      if (!frame || closing || !(event.target instanceof Element)) return undefined;
      if (panel.picking && window.matchMedia(narrowScreen).matches) return undefined;
      const area = instance.current?.parentElement;
      if (!area) return undefined;
      const target = event.target;
      let mode: Action;
      if (target.closest(".notebook-window-resize")) mode = "resize";
      else if (target.closest(".notebook-heading") && (!target.closest("button, input, form, .notebook-book-menu") || target.closest(".notebook-window-grip"))) mode = "move";
      else return undefined;
      event.preventDefault();
      setAction(mode);
      return { mode, origin: frame, area };
    },
    move(session, delta) {
      const next = adjust(session.origin, session.mode, delta.x, delta.y, session.area);
      session.placed = next;
      gestureFrame.current = next;
      // 移动只写合成器位移；缩放才需要逐帧改 CSS 变量（已由手势 hook 合帧）。
      if (session.mode === "move") preview(next.x - session.origin.x, next.y - session.origin.y);
      else setFrame(next);
    },
    finish(session, cancelled) {
      if (session.mode === "move") {
        if (cancelled || !session.placed) clearTransform();
        else {
          setFrame(session.placed);
          commitTransform();
        }
      } else if (cancelled) {
        setFrame(session.origin);
      }
      if (session.placed && !cancelled) remember(session.placed);
      gestureFrame.current = undefined;
      setAction(undefined);
    },
  });

  useLayoutEffect(() => {
    const area = instance.current?.parentElement;
    if (!area) return;
    if (!ephemeral) preferred.current = readFrame(storageKey);
    const place = () => {
      if (!area.clientWidth || !area.clientHeight) return;
      const narrow = window.matchMedia(narrowScreen).matches;
      const width = Math.min(420, area.clientWidth - 2 * edge);
      const height = Math.min(narrow ? 310 : 440, area.clientHeight - 2 * edge);
      const canvasRight = canvasRef.current?.offsetWidth ?? area.clientWidth;
      const initial = { x: canvasRight - width - 24, y: narrow ? area.clientHeight - height - edge : 72, width, height };
      const next = fit(gestureFrame.current ?? preferred.current ?? initial, area);
      setFrame((current) => current && current.x === next.x && current.y === next.y &&
        current.width === next.width && current.height === next.height ? current : next);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(area);
    return () => observer.disconnect();
  }, [canvasRef, ephemeral, storageKey]);

  function remember(placed: Frame) {
    preferred.current = placed;
    if (ephemeral) return;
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

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, mode: Action) {
    const delta = arrowDelta(event.key, { step: 12, shiftStep: 36, shiftKey: event.shiftKey });
    const area = instance.current?.parentElement;
    if (!delta || !area || !frame) return;
    event.preventDefault();
    const next = adjust(frame, mode, delta.x, delta.y, area);
    setFrame(next);
    remember(next);
  }

  const style = frame ? {
    "--notebook-x": `${frame.x}px`, "--notebook-y": `${frame.y}px`,
    "--notebook-width": `${frame.width}px`, "--notebook-height": `${frame.height}px`,
  } as CSSProperties : undefined;

  return <div className="notebook-window" data-window-action={closing ? undefined : action}
    data-settled={settled || undefined} data-closing={closing || undefined}
    style={style} ref={instance} {...dragProps()}
    onAnimationEnd={(event) => {
      if (event.target !== event.currentTarget) return;
      if (closing) onClosed?.();
      else setSettled(true);
    }}>
    <NotebookPanel {...panel} accountId={accountId} ephemeral={ephemeral} compact moveHandle={<button type="button" className="icon-button notebook-window-grip"
      title="拖动手记窗口，也可用方向键移动" aria-label="移动手记窗口" onKeyDown={(event) => keyboard(event, "move")}>
      <Icon name="grip" size={14} />
    </button>} />
    <button type="button" className="notebook-window-resize" title="拖动调整大小，也可用方向键调整"
      aria-label="调整手记窗口大小" onKeyDown={(event) => keyboard(event, "resize")} />
  </div>;
}
