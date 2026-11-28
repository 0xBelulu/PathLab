"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { dragMoved, type Point } from "@/lib/client/floating-placement";

type Gesture<T> = { id: number; start: Point; data: T; moved: boolean };

/** 悬浮组件的共用拖拽手势：阈值、指针捕获、点击判定与 window 级兜底监听。 */
export function useDragGesture<T>({ begin, move, finish, onStart }: {
  begin: (event: ReactPointerEvent<HTMLElement>) => T | undefined;
  move: (data: T, delta: Point) => void;
  finish?: (data: T, cancelled: boolean) => void;
  onStart?: () => void;
}) {
  const gesture = useRef<Gesture<T>>(undefined);
  const cleanup = useRef<() => void>(undefined);
  const [dragging, setDragging] = useState(false);

  useEffect(() => () => cleanup.current?.(), []);

  const cancelDrag = useCallback(() => {
    cleanup.current?.();
    gesture.current = undefined;
    setDragging(false);
  }, []);

  function dragProps(tap?: (data: T) => void) {
    return {
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        if (event.button !== 0 || !event.isPrimary || gesture.current) return;
        const data = begin(event);
        if (data === undefined) return;
        const element = event.currentTarget;
        const id = event.pointerId;
        const start: Point = { x: event.clientX, y: event.clientY };
        const active: Gesture<T> = { id, start, data, moved: false };
        gesture.current = active;
        onStart?.();
        try {
          element.setPointerCapture(id);
        } catch {
          // window 监听仍可接住拖出把手的指针。
        }

        function stop(cancelled: boolean) {
          if (gesture.current !== active) return;
          release();
          gesture.current = undefined;
          setDragging(false);
          finish?.(active.data, cancelled);
        }

        function onMove(pointer: PointerEvent) {
          if (pointer.pointerId !== id) return;
          if (pointer.pointerType === "mouse" && pointer.buttons === 0) {
            stop(true);
            return;
          }
          const point: Point = { x: pointer.clientX, y: pointer.clientY };
          if (!active.moved) {
            if (!dragMoved(active.start, point)) return;
            active.moved = true;
            setDragging(true);
          }
          move(active.data, { x: point.x - active.start.x, y: point.y - active.start.y });
        }

        function onUp(pointer: PointerEvent) {
          if (pointer.pointerId !== id) return;
          const moved = active.moved;
          stop(false);
          if (!moved) tap?.(active.data);
        }

        function onCancel(pointer: PointerEvent) {
          if (pointer.pointerId === id) stop(true);
        }

        function onBlur() {
          stop(true);
        }

        function release() {
          window.removeEventListener("pointermove", onMove, true);
          window.removeEventListener("pointerup", onUp, true);
          window.removeEventListener("pointercancel", onCancel, true);
          window.removeEventListener("blur", onBlur);
          if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
          cleanup.current = undefined;
        }
        cleanup.current = release;
        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", onUp, true);
        window.addEventListener("pointercancel", onCancel, true);
        window.addEventListener("blur", onBlur);
      },
    };
  }

  return { dragProps, dragging, cancelDrag };
}
