"use client";

import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { arrowDelta, clampAxis, snapAxis, type Point } from "@/lib/client/floating-placement";
import { useDragGesture } from "@/hooks/use-drag-gesture";

type CardPlacement = Point & { anchorX: "left" | "right"; anchorY: "top" | "bottom"; topOffset: number };

function cardBounds(card: HTMLElement) {
  const fixed = getComputedStyle(card).position === "fixed";
  if (fixed) {
    const header = document.querySelector(".workbench-header");
    const minTop = Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0));
    const rect = card.getBoundingClientRect();
    return {
      top: minTop,
      width: document.documentElement.clientWidth,
      height: Math.max(card.offsetHeight + 24, document.documentElement.clientHeight - minTop),
      localLeft: rect.left,
      localTop: rect.top - minTop,
    };
  }
  const container = card.offsetParent instanceof HTMLElement ? card.offsetParent : card.parentElement!;
  return {
    top: 0,
    width: container.clientWidth,
    height: container.clientHeight,
    localLeft: card.offsetLeft,
    localTop: card.offsetTop,
  };
}

function placed(width: number, height: number, topOffset: number, localLeft: number, localTop: number, cardW: number, cardH: number): CardPlacement {
  const horizontal = snapAxis(localLeft, cardW, width);
  const vertical = snapAxis(localTop, cardH, height);
  return {
    anchorX: horizontal.anchor === "end" ? "right" : "left",
    anchorY: vertical.anchor === "end" ? "bottom" : "top",
    topOffset,
    x: horizontal.value,
    y: vertical.value,
  };
}

function clampPlacement(card: HTMLElement, placement: CardPlacement): CardPlacement {
  const bounds = cardBounds(card);
  return {
    ...placement,
    topOffset: bounds.top,
    x: clampAxis(placement.x, card.offsetWidth, bounds.width),
    y: clampAxis(placement.y, card.offsetHeight, bounds.height),
  };
}

export function TutorialNote({
  title,
  children,
  actions,
  pageKey,
  chapter,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  pageKey?: string | number;
  chapter?: string;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(false);
  const [offset, setOffset] = useState<CardPlacement>();
  const [narrow, setNarrow] = useState(false);
  const draggable = !narrow;

  const { dragProps, dragging, cancelDrag } = useDragGesture<{ localLeft: number; localTop: number }>({
    onStart: () => setSettled(true),
    begin() {
      if (!draggable) return undefined;
      const card = cardRef.current;
      if (!card) return undefined;
      const bounds = cardBounds(card);
      return { localLeft: bounds.localLeft, localTop: bounds.localTop };
    },
    move(origin, delta) {
      const card = cardRef.current;
      if (!card) return;
      const bounds = cardBounds(card);
      setOffset(clampPlacement(card, placed(bounds.width, bounds.height, bounds.top,
        origin.localLeft + delta.x, origin.localTop + delta.y, card.offsetWidth, card.offsetHeight)));
    },
  });

  useEffect(() => {
    const query = window.matchMedia("(max-width: 850px)");
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!narrow) return;
    setOffset(undefined);
    cancelDrag();
  }, [narrow, cancelDrag]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [pageKey]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const sync = () => {
      setOffset((previous) => {
        if (!previous) return previous;
        const next = clampPlacement(card, previous);
        return next.x === previous.x && next.y === previous.y && next.topOffset === previous.topOffset ? previous : next;
      });
    };
    const resize = new ResizeObserver(sync);
    resize.observe(card);
    if (card.parentElement) resize.observe(card.parentElement);
    window.addEventListener("resize", sync);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  function moveBy(dx: number, dy: number, localLeft: number, localTop: number) {
    const card = cardRef.current;
    if (!card) return;
    const bounds = cardBounds(card);
    setOffset(clampPlacement(card, placed(bounds.width, bounds.height, bounds.top, localLeft + dx, localTop + dy, card.offsetWidth, card.offsetHeight)));
  }

  const offsetStyle: CSSProperties | undefined = draggable && offset ? {
    left: offset.anchorX === "left" ? offset.x : "auto",
    right: offset.anchorX === "right" ? offset.x : "auto",
    top: offset.anchorY === "top" ? offset.topOffset + offset.y : "auto",
    bottom: offset.anchorY === "bottom" ? offset.y : "auto",
  } : undefined;
  return (
    <aside
      ref={cardRef}
      className="tutorial-card"
      data-dragging={dragging || undefined}
      data-settled={settled || undefined}
      style={offsetStyle}
      aria-label="新手引导"
      onAnimationEnd={(event: AnimationEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) setSettled(true);
      }}
    >
      <div className="tutorial-handle" role="group" tabIndex={draggable ? 0 : undefined}
        aria-label={draggable ? "移动新手引导卡片" : undefined} title={draggable ? "拖动或使用方向键移动卡片" : undefined}
        {...dragProps()}
        onKeyDown={(event) => {
          const delta = arrowDelta(event.key);
          const card = cardRef.current;
          if (!draggable || !delta || !card) return;
          event.preventDefault();
          setSettled(true);
          const bounds = cardBounds(card);
          moveBy(delta.x, delta.y, bounds.localLeft, bounds.localTop);
        }}>
        <Icon name="grip" size={13} className="tutorial-grip" />
        <span className="tutorial-badge"><Icon name="compass" size={14} />新手教程</span>
        {chapter && <span className="tutorial-chapter">{chapter}</span>}
      </div>
      <div ref={scrollRef} className="tutorial-scroll" role="status" aria-atomic="true">
        <div key={pageKey} className="tutorial-copy" data-paged={pageKey !== undefined || undefined}>
          <h2 className="tutorial-title">{title}</h2>
          {children && <div className="tutorial-body">{children}</div>}
        </div>
      </div>
      {actions && <div className="tutorial-actions">{actions}</div>}
    </aside>
  );
}
