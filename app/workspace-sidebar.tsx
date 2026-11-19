"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

type SidebarSize = { min: number; max: number; width: number };

function measureSidebar(element: HTMLDivElement): SidebarSize | undefined {
  const style = getComputedStyle(element);
  const min = Math.round(Number.parseFloat(style.minWidth));
  const max = Math.round(Number.parseFloat(style.maxWidth));
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) return;
  return { min, max, width: Math.round(element.getBoundingClientRect().width) };
}

function clampWidth(width: number, { min, max }: SidebarSize) {
  return Math.min(max, Math.max(min, width));
}

export function WorkspaceSidebar({ isSidebar, hidden, children }: {
  isSidebar: boolean;
  hidden: boolean;
  children: ReactNode;
}) {
  const sidebar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; size: SidebarSize } | null>(null);
  const [width, setWidth] = useState<number>();
  const [size, setSize] = useState<SidebarSize>();
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    const element = sidebar.current;
    if (!element || !isSidebar || hidden) {
      drag.current = null;
      setDragging(false);
      return;
    }
    const syncSize = () => {
      const next = measureSidebar(element);
      if (!next) {
        drag.current = null;
        setDragging(false);
        setSize(undefined);
        return;
      }
      setSize((previous) => previous?.width === next.width && previous.min === next.min && previous.max === next.max
        ? previous : next);
    };
    const observer = new ResizeObserver(syncSize);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    syncSize();
    return () => observer.disconnect();
  }, [isSidebar, hidden]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current || !sidebar.current) return;
    const geometry = measureSidebar(sidebar.current);
    if (!geometry) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, size: geometry };
    setDragging(true);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) return;
    setWidth(clampWidth(active.size.width + active.startX - event.clientX, active.size));
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!sidebar.current || event.altKey || event.ctrlKey || event.metaKey) return;
    const geometry = measureSidebar(sidebar.current);
    if (!geometry) return;
    const step = event.shiftKey ? 64 : 24;
    let next: number;
    if (event.key === "ArrowLeft") next = geometry.width + step;
    else if (event.key === "ArrowRight") next = geometry.width - step;
    else if (event.key === "Home") next = geometry.min;
    else if (event.key === "End") next = geometry.max;
    else return;
    event.preventDefault();
    setWidth(clampWidth(next, geometry));
  }

  return <div ref={sidebar} id={isSidebar ? "workspace-sidebar" : undefined}
    className={isSidebar ? "workspace-sidebar" : "workspace-conversation-home"} hidden={hidden}
    style={width === undefined ? undefined : { "--sidebar-preferred-width": `${width}px` } as CSSProperties}>
    {isSidebar && <div className="workspace-sidebar-resizer" data-dragging={dragging}
      role="separator" tabIndex={0} aria-label="调整侧栏宽度" aria-orientation="vertical" aria-controls="workspace-sidebar"
      aria-valuemin={size?.min} aria-valuemax={size?.max} aria-valuenow={size?.width}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag}
      onPointerCancel={endDrag} onLostPointerCapture={endDrag} onKeyDown={onKeyDown} />}
    {children}
  </div>;
}
