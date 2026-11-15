"use client";

import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  fitCanvas, pinchCanvas, revealCanvasBounds, zoomCanvas,
  type CanvasBounds, type CanvasPoint, type CanvasView,
} from "@/lib/canvas-viewport";

const origin = { x: 0, y: 0 };
const zoomStep = 1.2;
const keyPan: Partial<Record<string, CanvasPoint>> = {
  ArrowLeft: { x: 48, y: 0 }, ArrowRight: { x: -48, y: 0 },
  ArrowUp: { x: 0, y: 48 }, ArrowDown: { x: 0, y: -48 },
};

function pointerPair(points: Map<number, CanvasPoint>) {
  const [a, b] = points.values();
  if (!a || !b) return undefined;
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

export function useCanvasViewport(bounds: CanvasBounds) {
  const stage = useRef<HTMLElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const view = useRef<CanvasView>({ ...origin, scale: 1 });
  const boundsRef = useRef(bounds);
  const frame = useRef<number | null>(null);
  const points = useRef(new Map<number, CanvasPoint>());
  const [scale, setScale] = useState(1);
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => { boundsRef.current = bounds; }, [bounds]);

  const paint = useCallback(() => {
    frame.current = null;
    const { x, y, scale } = view.current;
    if (world.current) world.current.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    setScale(scale);
  }, []);

  const setView = useCallback((next: CanvasView) => {
    if (view.current === next) return;
    view.current = next;
    if (frame.current === null) frame.current = requestAnimationFrame(paint);
  }, [paint]);

  const fit = useCallback(() => {
    const element = stage.current;
    if (!element?.clientWidth || !element.clientHeight) return false;
    setView(fitCanvas({ width: element.clientWidth, height: element.clientHeight }, boundsRef.current));
    return true;
  }, [setView]);

  const reveal = useCallback((target: CanvasBounds) => {
    const element = stage.current;
    if (!element?.clientWidth || !element.clientHeight) return;
    setView(revealCanvasBounds(view.current, { width: element.clientWidth, height: element.clientHeight }, target));
  }, [setView]);

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const target = element;
    // Center-relative coordinates keep the current view when a sidebar changes the stage size.
    // Observe size only until the first fit can run, such as when the stage mounts hidden.
    let observer: ResizeObserver | undefined;
    if (fit()) {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      paint();
    } else {
      observer = new ResizeObserver(() => { if (fit()) observer?.disconnect(); });
      observer.observe(element);
    }
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      setView(zoomCanvas(view.current, view.current.scale * Math.exp(-delta / 420), anchor));
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer?.disconnect();
      element.removeEventListener("wheel", wheel);
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current);
        frame.current = null;
      }
    };
  }, [fit, paint, setView]);

  function localPoint(event: PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || points.current.size >= 2) return;
    if (event.target instanceof Element && event.target.closest("button, a, input, [data-viewport-controls]")) {
      if (event.pointerType !== "touch" || points.current.size === 0) return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current.set(event.pointerId, localPoint(event));
    setDragging(true);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const previous = points.current.get(event.pointerId);
    if (!previous) return;
    const priorPair = pointerPair(points.current);
    const next = localPoint(event);
    points.current.set(event.pointerId, next);
    const pair = pointerPair(points.current);
    if (priorPair && pair) {
      setView(pinchCanvas(view.current, priorPair, pair));
      return;
    }
    const current = view.current;
    setView({ ...current, x: current.x + next.x - previous.x, y: current.y + next.y - previous.y });
  }

  function endPointer(event: PointerEvent<HTMLElement>) {
    if (points.current.delete(event.pointerId) && !points.current.size) setDragging(false);
  }

  function zoom(factor: number) {
    setView(zoomCanvas(view.current, view.current.scale * factor, origin));
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") zoom(zoomStep);
    else if (event.key === "-") zoom(1 / zoomStep);
    else if (event.key === "0" || event.key === "Home") fit();
    else {
      const delta = Object.hasOwn(keyPan, event.key) ? keyPan[event.key] : undefined;
      if (!delta) return;
      const current = view.current;
      setView({ ...current, x: current.x + delta.x, y: current.y + delta.y });
    }
    event.preventDefault();
  }

  return {
    stage, world, scale, dragging, fit, reveal,
    zoomIn: () => zoom(zoomStep), zoomOut: () => zoom(1 / zoomStep),
    events: { onPointerDown, onPointerMove, onPointerUp: endPointer, onPointerCancel: endPointer, onLostPointerCapture: endPointer, onKeyDown },
  };
}
