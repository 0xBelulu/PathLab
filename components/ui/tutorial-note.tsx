"use client";

import { useEffect, useLayoutEffect, useRef, useState, type AnimationEvent, type CSSProperties, type ReactNode, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import { arrowDelta, clampAxis, snapAxis, type Point } from "@/lib/client/floating-placement";
import { useDragGesture } from "@/hooks/use-drag-gesture";

type CardPlacement = Point & { anchorX: "left" | "right"; anchorY: "top" | "bottom"; topOffset: number };

type NoteDrag = {
  card: HTMLElement;
  bounds: ReturnType<typeof cardBounds>;
  width: number;
  height: number;
  left: number;
  top: number;
  nextLeft: number;
  nextTop: number;
  moved: boolean;
};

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
  headingRef,
  docked,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  pageKey?: string | number;
  chapter?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  docked?: boolean;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(false);
  const [offset, setOffset] = useState<CardPlacement>();
  const [scrollable, setScrollable] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [dockHeight, setDockHeight] = useState<number>();
  const draggable = !narrow;
  const pendingTransform = useRef(false);

  const { dragProps, dragging, cancelDrag } = useDragGesture<NoteDrag>({
    onStart: () => setSettled(true),
    begin({ currentTarget, target, pointerType }) {
      if (!draggable || !(target instanceof Element) ||
        target.closest("button, a[href], input, select, textarea, label, summary, [contenteditable]")) return;
      if (pointerType === "touch" && scrollable && scrollRef.current?.contains(target)) return;
      const bounds = cardBounds(currentTarget);
      return {
        card: currentTarget, bounds,
        width: currentTarget.offsetWidth, height: currentTarget.offsetHeight,
        left: bounds.localLeft, top: bounds.localTop,
        nextLeft: bounds.localLeft, nextTop: bounds.localTop, moved: false,
      };
    },
    move(origin, delta) {
      // 拖动期间只写一次 transform：不读布局，也不触发 React 渲染。
      const x = clampAxis(origin.left + delta.x, origin.width, origin.bounds.width);
      const y = clampAxis(origin.top + delta.y, origin.height, origin.bounds.height);
      origin.nextLeft = x;
      origin.nextTop = y;
      origin.moved = true;
      origin.card.style.transform = `translate3d(${x - origin.left}px, ${y - origin.top}px, 0)`;
    },
    finish(origin) {
      if (!origin.moved) return;
      if (cardRef.current !== origin.card) {
        origin.card.style.transform = "";
        return;
      }
      pendingTransform.current = true;
      setOffset(placed(origin.bounds.width, origin.bounds.height, origin.bounds.top,
        origin.nextLeft, origin.nextTop, origin.width, origin.height));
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
    if (draggable) return;
    setOffset(undefined);
    cancelDrag();
    if (cardRef.current) cardRef.current.style.transform = "";
    pendingTransform.current = false;
  }, [draggable, cancelDrag]);

  // 松手后先由 React 写入新的 left/top，再清掉拖动期的临时 transform，避免闪跳。
  useLayoutEffect(() => {
    if (!pendingTransform.current) return;
    pendingTransform.current = false;
    if (cardRef.current) cardRef.current.style.transform = "";
  });

  useLayoutEffect(() => {
    const card = cardRef.current;
    const scroll = scrollRef.current;
    const copy = scroll?.firstElementChild;
    if (!card || !scroll || !(copy instanceof HTMLElement)) return;
    scroll.scrollTop = 0;
    const sync = () => {
      if (docked) setDockHeight(card.offsetHeight);
      setScrollable(copy.offsetHeight > scroll.clientHeight);
      setOffset((previous) => {
        if (!previous) return previous;
        const next = clampPlacement(card, previous);
        return next.x === previous.x && next.y === previous.y && next.topOffset === previous.topOffset ? previous : next;
      });
    };
    sync();
    const resize = new ResizeObserver(sync);
    resize.observe(card);
    resize.observe(scroll);
    resize.observe(copy);
    if (card.parentElement) resize.observe(card.parentElement);
    window.addEventListener("resize", sync);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [docked, pageKey]);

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
  return <>
    {docked && <div className="tutorial-card-space" style={{ height: dockHeight }} aria-hidden="true" />}
    <aside
      ref={cardRef}
      className="tutorial-card"
      data-docked={docked || undefined}
      data-dragging={dragging || undefined}
      data-settled={settled || undefined}
      style={offsetStyle}
      aria-label="新手引导"
      aria-description={draggable ? "使用方向键移动便签" : undefined}
      tabIndex={draggable ? 0 : undefined}
      {...dragProps()}
      onAnimationEnd={(event: AnimationEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) setSettled(true);
      }}
      onKeyDown={(event) => {
        if (!draggable || event.target !== event.currentTarget) return;
        const delta = arrowDelta(event.key);
        if (!delta) return;
        event.preventDefault();
        setSettled(true);
        const { localLeft, localTop } = cardBounds(event.currentTarget);
        moveBy(delta.x, delta.y, localLeft, localTop);
      }}
    >
      <div className="tutorial-meta">
        <span className="tutorial-badge"><Icon name="compass" size={14} />新手教程</span>
        {chapter && <span className="tutorial-chapter">{chapter}</span>}
      </div>
      <div ref={scrollRef} className="tutorial-scroll" role="status" aria-atomic="true" data-scrollable={scrollable || undefined}>
        <div key={pageKey} className="tutorial-copy" data-paged={pageKey !== undefined || undefined}>
          <h2 className="tutorial-title" ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h2>
          {children && <div className="tutorial-body">{children}</div>}
        </div>
      </div>
      {actions && <div className="tutorial-actions">{actions}</div>}
    </aside>
  </>;
}
