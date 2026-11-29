"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { dragMoved, type Point } from "@/lib/client/floating-placement";

type Gesture<T> = { id: number; start: Point; data: T; moved: boolean };
type Handlers<T> = {
  move: (data: T, delta: Point) => void;
  finish?: (data: T, cancelled: boolean) => void;
};

function requestFrame(callback: () => void) {
  if (typeof requestAnimationFrame !== "function") {
    callback();
    return undefined;
  }
  return requestAnimationFrame(callback);
}

function cancelFrame(id: number | undefined) {
  if (id !== undefined && typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
}

/** 悬浮组件的共用拖拽手势：阈值、指针捕获、点击判定与 window 级兜底监听。 */
export function useDragGesture<T>({ begin, move, finish, onStart }: {
  begin: (event: ReactPointerEvent<HTMLElement>) => T | undefined;
  move: (data: T, delta: Point) => void;
  finish?: (data: T, cancelled: boolean) => void;
  onStart?: () => void;
}) {
  const gesture = useRef<Gesture<T>>(undefined);
  const cleanup = useRef<() => void>(undefined);
  const handlers = useRef<Handlers<T>>({ move, finish });
  handlers.current = { move, finish };
  // 指针事件可高于刷新率：把 move 合并到每帧最多一次，拖动预览不逐事件写样式。
  const pendingMove = useRef<{ gesture: Gesture<T>; data: T; delta: Point }>(undefined);
  const moveFrame = useRef<number>(undefined);
  const [dragging, setDragging] = useState(false);

  const cancelMove = useCallback(() => {
    cancelFrame(moveFrame.current);
    moveFrame.current = undefined;
    pendingMove.current = undefined;
  }, []);

  const flushMove = useCallback(() => {
    cancelFrame(moveFrame.current);
    moveFrame.current = undefined;
    const pending = pendingMove.current;
    pendingMove.current = undefined;
    if (pending && gesture.current === pending.gesture) handlers.current.move(pending.data, pending.delta);
  }, []);

  const scheduleMove = useCallback((active: Gesture<T>, delta: Point) => {
    pendingMove.current = { gesture: active, data: active.data, delta };
    if (moveFrame.current !== undefined) return;
    if (typeof requestAnimationFrame !== "function") {
      flushMove();
      return;
    }
    if (pendingMove.current) moveFrame.current = requestAnimationFrame(flushMove);
  }, [flushMove]);

  useEffect(() => () => {
    cleanup.current?.();
    cancelMove();
  }, [cancelMove]);

  const cancelDrag = useCallback(() => {
    cleanup.current?.();
    cancelMove();
    gesture.current = undefined;
    setDragging(false);
  }, [cancelMove]);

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

        function pointOf(pointer: { clientX: number; clientY: number }): Point {
          return { x: pointer.clientX, y: pointer.clientY };
        }

        function advance(pointer: { clientX: number; clientY: number }) {
          if (!active.moved) {
            if (!dragMoved(active.start, pointOf(pointer))) return;
            active.moved = true;
            setDragging(true);
          }
          const point = pointOf(pointer);
          scheduleMove(active, { x: point.x - active.start.x, y: point.y - active.start.y });
        }

        try {
          element.setPointerCapture(id);
        } catch {
          // window 监听仍可接住拖出把手的指针。
        }

        function stop(cancelled: boolean) {
          if (gesture.current !== active) return;
          if (cancelled) cancelMove();
          else flushMove();
          release();
          gesture.current = undefined;
          setDragging(false);
          handlers.current.finish?.(active.data, cancelled);
        }

        function onMove(pointer: PointerEvent) {
          if (pointer.pointerId !== id) return;
          if (pointer.pointerType === "mouse" && pointer.buttons === 0) {
            stop(true);
            return;
          }
          advance(pointer);
        }

        function onUp(pointer: PointerEvent) {
          if (pointer.pointerId !== id) return;
          advance(pointer);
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

/** 拖动期间用 translate 预览，松手后由 React 写入最终位置并清除预览。 */
export function useDragTransform<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const frame = useRef<number | undefined>(undefined);
  const latest = useRef<Point | undefined>(undefined);
  const committed = useRef(false);

  const paint = useCallback(() => {
    cancelFrame(frame.current);
    frame.current = undefined;
    const point = latest.current;
    latest.current = undefined;
    if (!point || !ref.current) return;
    ref.current.style.translate = `${point.x}px ${point.y}px`;
  }, []);

  const preview = useCallback((x: number, y: number) => {
    latest.current = { x, y };
    if (frame.current !== undefined) return;
    const id = requestFrame(paint);
    if (id !== undefined) frame.current = id;
  }, [paint]);

  const commit = useCallback(() => {
    // 最后一帧预览可能还在 rAF 队列里，先取消，避免它在本轮布局清理后再次写回位移。
    cancelFrame(frame.current);
    frame.current = undefined;
    latest.current = undefined;
    committed.current = true;
  }, []);

  const clear = useCallback(() => {
    cancelFrame(frame.current);
    frame.current = undefined;
    latest.current = undefined;
    committed.current = false;
    if (ref.current) ref.current.style.translate = "";
  }, []);

  useEffect(() => () => {
    cancelFrame(frame.current);
    if (ref.current) ref.current.style.translate = "";
  }, []);

  // 新的 left/top 已由 React 提交后再移除预览位移，避免松手瞬间跳回。
  useLayoutEffect(() => {
    if (!committed.current) return;
    committed.current = false;
    if (ref.current) ref.current.style.translate = "";
  });

  return { ref, preview, commit, clear };
}
