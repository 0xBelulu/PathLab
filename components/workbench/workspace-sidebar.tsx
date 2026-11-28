"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

type SidebarSize = { min: number; max: number; width: number };
const sidebarWidthKey = "pathlab:sidebar-width";

function preferredSidebarWidth() {
  try {
    const width = Number(localStorage.getItem(sidebarWidthKey));
    return Number.isSafeInteger(width) && width > 0 ? width : undefined;
  } catch {
    return undefined;
  }
}

function rememberSidebarWidth(width: number) {
  try { localStorage.setItem(sidebarWidthKey, String(width)); }
  catch { /* The active page still keeps the selected width. */ }
}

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

export function WorkspaceSidebar({ isSidebar, hidden, ephemeral, tutorialOrient, children }: {
  isSidebar: boolean;
  hidden: boolean;
  ephemeral?: boolean;
  tutorialOrient?: boolean;
  children: ReactNode;
}) {
  const sidebar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; size: SidebarSize; width?: number } | null>(null);
  const [width, setWidth] = useState<number>();
  const [size, setSize] = useState<SidebarSize>();
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => { if (!ephemeral) setWidth(preferredSidebarWidth()); }, [ephemeral]);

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
    const next = clampWidth(Math.round(active.size.width + active.startX - event.clientX), active.size);
    if (next === (active.width ?? active.size.width)) return;
    active.width = next;
    setWidth(next);
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (!ephemeral && active.width !== undefined) rememberSidebarWidth(active.width);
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
    const adjusted = clampWidth(next, geometry);
    if (adjusted === geometry.width) return;
    setWidth(adjusted);
    if (!ephemeral) rememberSidebarWidth(adjusted);
  }

  const collapsed = isSidebar && hidden;
  return <div ref={sidebar} id={isSidebar ? "workspace-sidebar" : undefined}
    className={isSidebar ? "workspace-sidebar" : "workspace-conversation-home"}
    data-collapsed={collapsed ? "true" : undefined}
    data-tutorial-orient={isSidebar && tutorialOrient ? "true" : undefined}
    data-resizing={dragging ? "true" : undefined}
    inert={collapsed} aria-hidden={collapsed || undefined}
    style={width === undefined ? undefined : { "--sidebar-preferred-width": `${width}px` } as CSSProperties}>
    {isSidebar && <div className="workspace-sidebar-resizer" data-dragging={dragging}
      role="separator" tabIndex={0} aria-label="调整侧栏宽度" aria-orientation="vertical" aria-controls="workspace-sidebar"
      aria-valuemin={size?.min} aria-valuemax={size?.max} aria-valuenow={size?.width}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag}
      onPointerCancel={endDrag} onLostPointerCapture={endDrag} onKeyDown={onKeyDown} />}
    {children}
  </div>;
}
