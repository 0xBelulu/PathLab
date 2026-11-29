"use client";

import { useCallback, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  canvasScale, canvasViewAt, fitCanvas, initialCanvasView, readCanvasView, zoomCanvas,
  type CanvasMotion, type CanvasPoint, type CanvasRect, type CanvasSize, type CanvasView,
} from "@/lib/client/canvas-viewport";

type PointerAction =
  | { kind: "pan"; tap?: (event: PointerEvent) => void }
  | { kind: "item"; press?: () => void; move: (delta: CanvasPoint) => void; finish: (cancelled: boolean) => void; tap?: (event: PointerEvent) => void }
  | { kind: "pinch" };
type Interaction = "pan" | "item" | "pinch";
type Pinch = { view: CanvasView; center: CanvasPoint; distance: number };
type Gesture = {
  node: HTMLDivElement;
  points: Map<number, CanvasPoint>;
  start: CanvasPoint;
  origin: CanvasView;
  action: PointerAction;
  mode: "press" | "drag" | "pinch" | "release";
  pinch?: Pinch;
};
type TrackpadGesture = Event & { scale: number; clientX: number; clientY: number };

const emptySize: CanvasSize = { width: 0, height: 0 };
const scrollingContent = "[data-canvas-ui], dialog, input, textarea, select, [contenteditable]";
const motionDuration = { command: 180, wheel: 145, pinch: 115 };
type MotionKind = keyof typeof motionDuration;

function sameView(a: CanvasView, b: CanvasView) {
  return a.x === b.x && a.y === b.y && a.scale === b.scale;
}

function viewportPoint(node: HTMLElement, event: { clientX: number; clientY: number }): CanvasPoint {
  const rect = node.getBoundingClientRect();
  return {
    x: Number.isFinite(event.clientX) ? event.clientX - rect.left - node.clientLeft : node.clientWidth / 2,
    y: Number.isFinite(event.clientY) ? event.clientY - rect.top - node.clientTop : node.clientHeight / 2,
  };
}

function pinchGeometry(points: Map<number, CanvasPoint>) {
  const [first, second] = points.values();
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
  };
}

function writeView(key: string | undefined, view: CanvasView) {
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(view)); } catch { /* 当前页面仍可操作画布。 */ }
}

function readView(key: string | undefined, center: CanvasPoint, baseScale: number) {
  if (!key) return { ...initialCanvasView, scale: baseScale };
  try { return readCanvasView(localStorage.getItem(key), center, baseScale); } catch { return { ...initialCanvasView, scale: baseScale }; }
}

function capture(node: HTMLElement, id: number) {
  try { node.setPointerCapture(id); } catch { /* 窗口监听器仍可接住拖出画布的手势。 */ }
}

export function useCanvasViewport({
  storageKey, resolvePointer, onInteract, remember = true, zoomEnabled = true, baseScale = 1,
}: {
  storageKey?: string;
  resolvePointer: (target: Element, pointerType: string, clientPoint: CanvasPoint) => PointerAction | undefined;
  onInteract?: () => void;
  remember?: boolean;
  zoomEnabled?: boolean;
  baseScale?: number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(() => ({ ...initialCanvasView, scale: baseScale }));
  const camera = useRef(view);
  const [bounds, setBounds] = useState(emptySize);
  const [interaction, setInteraction] = useState<Interaction>();
  const gesture = useRef<Gesture>(undefined);
  const trackpad = useRef<{ origin: CanvasView; center: CanvasPoint }>(undefined);
  const suppressClick = useRef(false);
  const frame = useRef(0);
  const moveFrame = useRef(0);
  const pendingPointer = useRef<{ pointerId: number; clientX: number; clientY: number } | undefined>(undefined);
  const motion = useRef<CanvasMotion & { kind: MotionKind }>(undefined);
  const wheelSave = useRef<ReturnType<typeof setTimeout>>(undefined);

  const paint = useCallback((next: CanvasView) => {
    camera.current = next;
    setView(next);
  }, []);

  const stopFrames = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    motion.current = undefined;
  }, []);

  const flushWheelSave = useCallback(() => {
    if (wheelSave.current === undefined) return;
    clearTimeout(wheelSave.current);
    wheelSave.current = undefined;
    writeView(storageKey, motion.current?.to ?? camera.current);
  }, [storageKey]);

  const smoothTo = useCallback((to: CanvasView, kind: MotionKind, now = performance.now()) => {
    const active = motion.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const from = active ? canvasViewAt(active, now) : camera.current;
    if (reduced.matches || sameView(from, to)) {
      stopFrames();
      paint(to);
      return;
    }
    if (active?.kind === kind && sameView(active.to, to)) return;
    // 重新定目标时取事件发生这刻的视野，避免起点取决于上一帧何时绘制。
    motion.current = { from, to, start: now, duration: motionDuration[kind], kind };
    if (frame.current) return;
    function tick(time: number) {
      frame.current = 0;
      const active = motion.current;
      if (!active) return;
      const value = reduced.matches ? active.to : canvasViewAt(active, time);
      paint(value);
      if (value === active.to) motion.current = undefined;
      else frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }, [paint, stopFrames]);

  const setCamera = useCallback((next: CanvasView, { save = false, smooth = false } = {}) => {
    flushWheelSave();
    if (save) writeView(storageKey, next);
    if (smooth) smoothTo(next, "command");
    else {
      stopFrames();
      paint(next);
    }
  }, [flushWheelSave, paint, smoothTo, stopFrames, storageKey]);

  const restore = useCallback(() => {
    const node = viewport.current;
    const center = { x: (node?.clientWidth ?? 0) / 2, y: (node?.clientHeight ?? 0) / 2 };
    setCamera(readView(storageKey, center, baseScale));
  }, [baseScale, setCamera, storageKey]);
  const isBusy = useCallback(() => Boolean(gesture.current || trackpad.current), []);

  function interruptMotion() {
    flushWheelSave();
    if (motion.current && remember) writeView(storageKey, camera.current);
    stopFrames();
  }

  function measure() {
    return { width: viewport.current?.clientWidth ?? 0, height: viewport.current?.clientHeight ?? 0 };
  }

  function zoomFromCenter(getMultiplier: (scale: number) => number) {
    if (isBusy() || !zoomEnabled) return;
    const { width, height } = measure();
    if (!width || !height) return;
    onInteract?.();
    const center = { x: width / 2, y: height / 2 };
    const target = motion.current?.to ?? camera.current;
    setCamera(zoomCanvas(target, center, center, getMultiplier(target.scale), baseScale), { smooth: true, save: remember });
  }

  function zoom(direction: 1 | -1) {
    zoomFromCenter(() => canvasScale.step ** direction);
  }

  function fit(content: readonly CanvasRect[], bottomInset?: number) {
    if (isBusy() || !zoomEnabled) return;
    const next = fitCanvas(content, measure(), bottomInset, baseScale);
    if (next) setCamera(next, { smooth: true, save: remember });
  }

  function panBy(delta: CanvasPoint) {
    onInteract?.();
    const current = camera.current;
    setCamera({ ...current, x: current.x + delta.x, y: current.y + delta.y }, { save: remember });
  }

  function onZoomKey(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || !zoomEnabled) return false;
    const direction = event.key === "+" || event.key === "=" ? 1 : event.key === "-" ? -1 : undefined;
    if (!direction) return false;
    event.preventDefault();
    zoom(direction);
    return true;
  }

  function finishGesture(cancelled: boolean, event?: PointerEvent) {
    const active = gesture.current;
    if (!active) return;
    cancelPendingMove();
    gesture.current = undefined;
    for (const id of active.points.keys()) {
      if (active.node.hasPointerCapture(id)) active.node.releasePointerCapture(id);
    }
    const { action, mode } = active;
    if (mode === "release") return;
    setInteraction(undefined);
    if (mode === "press") {
      if (!cancelled && event && action.kind !== "pinch" && action.tap) {
        suppressClick.current = true;
        action.tap(event);
      }
      return;
    }
    suppressClick.current = true;
    if (mode === "drag" && action.kind === "item") {
      action.finish(cancelled);
    } else if (cancelled) {
      stopFrames();
      paint(active.origin);
    } else if (remember) {
      writeView(storageKey, camera.current);
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const node = event.currentTarget;
    if (event.button !== 0 || !(event.target instanceof Element) || !node.contains(event.target)) return;
    const action = resolvePointer(event.target, event.pointerType, { x: event.clientX, y: event.clientY });
    const active = gesture.current;
    if (active) {
      if (!action || !zoomEnabled || event.pointerType !== "touch" || event.isPrimary || active.mode === "release" ||
          active.points.size !== 1 || active.points.has(event.pointerId)) return;
      if (active.mode === "drag" && active.action.kind === "item") active.action.finish(true);
      cancelPendingMove();
      active.points.set(event.pointerId, viewportPoint(node, event));
      active.mode = "pinch";
      active.pinch = { view: camera.current, ...pinchGeometry(active.points) };
      for (const id of active.points.keys()) capture(node, id);
      suppressClick.current = true;
      setInteraction("pinch");
      return;
    }

    suppressClick.current = false;
    if (!event.isPrimary || !action || trackpad.current || (action.kind === "pinch" && !zoomEnabled)) return;
    onInteract?.();
    interruptMotion();
    const start = viewportPoint(node, event);
    gesture.current = { node, points: new Map([[event.pointerId, start]]), start, origin: camera.current, action, mode: "press" };
    if (action.kind === "item" && action.press) {
      event.preventDefault();
      action.press();
    }
  }

  function advance(active: Gesture, event: { pointerId: number; clientX: number; clientY: number }) {
    const point = viewportPoint(active.node, event);
    active.points.set(event.pointerId, point);
    if (active.mode === "pinch" && active.pinch) {
      const pinch = pinchGeometry(active.points);
      const multiplier = (pinch.distance / active.pinch.distance) ** canvasScale.pinchPower;
      smoothTo(zoomCanvas(active.pinch.view, active.pinch.center, pinch.center, multiplier, baseScale), "pinch");
      return;
    }
    if (active.mode === "release" || active.action.kind === "pinch") return;
    const dx = point.x - active.start.x, dy = point.y - active.start.y;
    if (active.mode === "press") {
      if (Math.hypot(dx, dy) < 4) return;
      active.mode = "drag";
      capture(active.node, event.pointerId);
      setInteraction(active.action.kind);
    }
    if (active.action.kind === "pan") paint({ ...active.origin, x: active.origin.x + dx, y: active.origin.y + dy });
    else active.action.move({ x: dx / active.origin.scale, y: dy / active.origin.scale });
  }

  function cancelPendingMove() {
    if (moveFrame.current) cancelAnimationFrame(moveFrame.current);
    moveFrame.current = 0;
    pendingPointer.current = undefined;
  }

  // 指针事件可高于刷新率：拖动/平移每帧最多更新一次，减少布局读取与 React 渲染。
  function queueAdvance(active: Gesture, event: PointerEvent) {
    pendingPointer.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    if (moveFrame.current) return;
    moveFrame.current = requestAnimationFrame(() => {
      moveFrame.current = 0;
      const pointer = pendingPointer.current;
      pendingPointer.current = undefined;
      const current = gesture.current;
      if (!current || !pointer) return;
      advance(current, pointer);
    });
  }

  function flushAdvance(event?: { pointerId: number; clientX: number; clientY: number }) {
    if (moveFrame.current) cancelAnimationFrame(moveFrame.current);
    moveFrame.current = 0;
    const pointer = event ?? pendingPointer.current;
    pendingPointer.current = undefined;
    const active = gesture.current;
    if (active && pointer) advance(active, pointer);
  }

  const movePointer = useEffectEvent((event: PointerEvent) => {
    const active = gesture.current;
    if (!active?.points.has(event.pointerId)) return;
    if (event.pointerType === "mouse" && event.buttons === 0) finishGesture(true);
    else if (active.mode === "pinch") advance(active, event);
    else queueAdvance(active, event);
  });

  const endPointer = useEffectEvent((event: PointerEvent) => {
    const active = gesture.current;
    if (!active?.points.has(event.pointerId)) return;
    if (event.type !== "pointerup") {
      finishGesture(true);
      return;
    }
    flushAdvance(event);
    if (active.mode === "pinch") {
      // 抬起一指后等待另一指离开，避免捏合变成拖动或点击。
      active.points.delete(event.pointerId);
      active.mode = "release";
      setInteraction(undefined);
      if (remember) writeView(storageKey, motion.current?.to ?? camera.current);
    } else {
      finishGesture(false, event);
    }
  });

  const cancelInput = useEffectEvent((event: Event) => {
    if (!isBusy()) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
    }
    finishGesture(true);
    if (trackpad.current) {
      stopFrames();
      paint(trackpad.current.origin);
      trackpad.current = undefined;
      setInteraction(undefined);
    }
  });

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const node = viewport.current;
    if (!node || !zoomEnabled || !event.deltaY || !(event.target instanceof Element) || event.target.closest(scrollingContent)) return;
    event.preventDefault();
    if (isBusy()) return;
    onInteract?.();
    const anchor = viewportPoint(node, event);
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1);
    const now = performance.now();
    const active = motion.current;
    const base = active?.kind === "wheel" ? active.to : active ? canvasViewAt(active, now) : camera.current;
    // 用累计滚轮距离算目标倍率。同一段滚动拆成多个事件也能得到相同的缩放量。
    smoothTo(zoomCanvas(base, anchor, anchor, Math.exp(-pixels * canvasScale.wheelRate), baseScale), "wheel", now);
    if (remember) {
      clearTimeout(wheelSave.current);
      wheelSave.current = setTimeout(flushWheelSave, 140);
    }
  });

  const onTrackpad = useEffectEvent((raw: Event) => {
    const event = raw as TrackpadGesture;
    const node = viewport.current;
    if (!node || !zoomEnabled) return;
    if (gesture.current) {
      event.preventDefault();
      return;
    }
    if (event.type === "gesturestart") {
      if (isBusy() || !(event.target instanceof Element) || event.target.closest(scrollingContent)) return;
      onInteract?.();
      interruptMotion();
      trackpad.current = { origin: camera.current, center: viewportPoint(node, event) };
      setInteraction("pinch");
    }
    const active = trackpad.current;
    if (!active) return;
    event.preventDefault();
    if (event.type === "gesturechange" && Number.isFinite(event.scale) && event.scale > 0) {
      const target = zoomCanvas(active.origin, active.center, viewportPoint(node, event), event.scale ** canvasScale.pinchPower, baseScale);
      smoothTo(target, "pinch");
    } else if (event.type === "gestureend") {
      trackpad.current = undefined;
      setInteraction(undefined);
      if (remember) writeView(storageKey, motion.current?.to ?? camera.current);
    }
  });

  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    restore();
    const measureBounds = () => setBounds((old) => {
      const { clientWidth: width, clientHeight: height } = node;
      return old.width === width && old.height === height ? old : { width, height };
    });
    measureBounds();
    const resize = new ResizeObserver(measureBounds);
    resize.observe(node);
    const events = new AbortController();
    const { signal } = events;
    node.addEventListener("wheel", (event) => onWheel(event), { passive: false, signal });
    // Safari 发原生 gesture 事件，其他浏览器通过 wheel 提供触控板捏合。
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
      node.addEventListener(type, (event) => onTrackpad(event), { passive: false, signal });
    }
    window.addEventListener("pointermove", (event) => movePointer(event), { capture: true, signal });
    window.addEventListener("pointerup", (event) => endPointer(event), { capture: true, signal });
    window.addEventListener("pointercancel", (event) => endPointer(event), { capture: true, signal });
    window.addEventListener("keydown", (event) => cancelInput(event), { capture: true, signal });
    window.addEventListener("blur", (event) => cancelInput(event), { signal });
    window.addEventListener("pagehide", flushWheelSave, { signal });
    return () => {
      events.abort();
      resize.disconnect();
      flushWheelSave();
      stopFrames();
      cancelPendingMove();
      if (gesture.current || trackpad.current) cancelInput(new Event("blur"));
    };
  }, [restore, stopFrames, flushWheelSave]);

  return {
    view, zoomLevel: view.scale / baseScale, bounds, camera, interaction, isBusy, setCamera, restore, panBy, zoom, fit, onZoomKey,
    resetZoom: () => zoomFromCenter((scale) => baseScale / scale),
    viewportProps: {
      ref: viewport,
      style: { "--canvas-x": `${view.x}px`, "--canvas-y": `${view.y}px`, "--canvas-scale": view.scale } as CSSProperties,
      onPointerDown,
      onLostPointerCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget && gesture.current?.points.has(event.pointerId)) finishGesture(true);
      },
      onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
        if (!suppressClick.current || event.detail === 0) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
