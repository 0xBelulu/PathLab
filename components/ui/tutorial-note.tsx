"use client";

import { useEffect, useLayoutEffect, useRef, useState, type AnimationEvent, type CSSProperties, type ReactNode, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import { TutorialConfetti } from "@/components/ui/tutorial-confetti";
import { arrowDelta, avoidFloatingTargets, clampAxis, snapAxis, type Point } from "@/lib/client/floating-placement";
import { useDragGesture, useDragTransform } from "@/hooks/use-drag-gesture";
import { useTutorialHighlight } from "@/hooks/use-tutorial-highlight";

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

function isFloating(card: HTMLElement) {
  const { position } = getComputedStyle(card);
  return position === "absolute" || position === "fixed";
}

function cardBounds(card: HTMLElement) {
  const fixed = getComputedStyle(card).position === "fixed";
  if (fixed) {
    const header = document.querySelector(".workbench-header");
    const minTop = Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0));
    const rect = card.getBoundingClientRect();
    return {
      top: minTop,
      viewportLeft: 0,
      viewportTop: minTop,
      width: document.documentElement.clientWidth,
      height: Math.max(card.offsetHeight + 24, document.documentElement.clientHeight - minTop),
      localLeft: rect.left,
      localTop: rect.top - minTop,
    };
  }
  const container = card.offsetParent instanceof HTMLElement ? card.offsetParent : card.parentElement!;
  const rect = container.getBoundingClientRect();
  return {
    top: 0,
    viewportLeft: rect.left + container.clientLeft - container.scrollLeft,
    viewportTop: rect.top + container.clientTop - container.scrollTop,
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
  completed,
  className,
  headingRef,
  docked,
  onClose,
  targetSelector,
  scrollTarget = true,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  pageKey?: string | number;
  chapter?: string;
  completed?: boolean;
  className?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  docked?: boolean;
  onClose?: () => void;
  targetSelector?: string;
  scrollTarget?: boolean;
}) {
  const { ref: cardRef, preview, commit: commitTransform, clear: clearTransform } = useDragTransform<HTMLElement>();
  useTutorialHighlight(cardRef);
  const scrollRef = useRef<HTMLDivElement>(null);
  const moving = useRef(false);
  const slideFrom = useRef<Point>(undefined);
  const slide = useRef<Animation>(undefined);
  const [settled, setSettled] = useState(false);
  const [offset, setOffset] = useState<CardPlacement>();
  const [scrollable, setScrollable] = useState(false);
  const [draggable, setDraggable] = useState(true);
  const [dockHeight, setDockHeight] = useState<number>();

  const { dragProps, dragging, cancelDrag } = useDragGesture<NoteDrag>({
    onStart: () => {
      moving.current = true;
      setSettled(true);
    },
    begin({ currentTarget, target, pointerType }) {
      if (!draggable || !(target instanceof Element) ||
        target.closest("button, a[href], input, select, textarea, label, summary, [contenteditable]")) return;
      if (pointerType === "touch" && scrollable && scrollRef.current?.contains(target)) return;
      const bounds = grabCard(currentTarget);
      return {
        card: currentTarget, bounds,
        width: currentTarget.offsetWidth, height: currentTarget.offsetHeight,
        left: bounds.localLeft, top: bounds.localTop,
        nextLeft: bounds.localLeft, nextTop: bounds.localTop, moved: false,
      };
    },
    move(origin, delta) {
      // 拖动期间只写一次合成器位移：不读布局，也不触发 React 渲染。
      const x = clampAxis(origin.left + delta.x, origin.width, origin.bounds.width);
      const y = clampAxis(origin.top + delta.y, origin.height, origin.bounds.height);
      origin.nextLeft = x;
      origin.nextTop = y;
      origin.moved = true;
      preview(x - origin.left, y - origin.top);
    },
    finish(origin, cancelled) {
      moving.current = false;
      if (!origin.moved) return;
      if (cancelled || cardRef.current !== origin.card) {
        clearTransform();
        return;
      }
      setOffset(placed(origin.bounds.width, origin.bounds.height, origin.bounds.top,
        origin.nextLeft, origin.nextTop, origin.width, origin.height));
      commitTransform();
    },
  });

  useEffect(() => {
    if (draggable) return;
    moving.current = false;
    setOffset(undefined);
    cancelDrag();
    clearTransform();
  }, [draggable, cancelDrag, clearTransform]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const scroll = scrollRef.current;
    const copy = scroll?.firstElementChild;
    if (!card || !scroll || !(copy instanceof HTMLElement)) return;
    scroll.scrollTop = 0;
    const sync = () => {
      const floating = isFloating(card);
      setDraggable(floating);
      if (docked) setDockHeight(card.offsetHeight);
      setScrollable(copy.offsetHeight > scroll.clientHeight);
      setOffset((previous) => {
        if (!floating || !previous) return undefined;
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
  }, [cardRef, docked, pageKey]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const scope = card?.closest("[data-tutorial-scope]");
    if (!card || !scope || !targetSelector) return;
    // 只为当前步骤新出现的目标让位。之后用户可以把便签拖回去。
    const introduced = new WeakSet<HTMLElement>();
    let frame = 0;
    const reveal = () => {
      frame = 0;
      const targets = Array.from(scope.querySelectorAll<HTMLElement>(targetSelector))
        .filter((target) => !target.closest("[hidden], [inert], [data-detail-exiting] .atlas-place-detail") && target.getClientRects().length);
      const next = targets.find((target) => !introduced.has(target));
      if (!next) return;
      // 翻纸的位置按当前滚动量测算，等动效收尾后再滚到下一步。
      if (scrollTarget && next.closest("[data-experience-paper-motion]")) return;
      targets.forEach((target) => introduced.add(target));
      if (moving.current) return;

      if (scrollTarget) {
        next.scrollIntoView({ block: next.closest("[data-tutorial-scroll-center]") ? "center" : "nearest", inline: "nearest", behavior: "instant" });
      }
      if (!isFloating(card)) return;
      const bounds = cardBounds(card);
      const { localLeft, localTop, viewportLeft, viewportTop } = bounds;
      const width = card.offsetWidth;
      const height = card.offsetHeight;
      const rects = targets.map((target) => {
        const { left, right, top, bottom } = target.getBoundingClientRect();
        return { left: left - viewportLeft, right: right - viewportLeft, top: top - viewportTop, bottom: bottom - viewportTop };
      });
      const { x, y } = avoidFloatingTargets({ x: localLeft, y: localTop, width, height }, bounds, rects);
      if (x === localLeft && y === localTop) return;
      const rect = card.getBoundingClientRect();
      slideFrom.current = { x: rect.left, y: rect.top };
      setOffset(placed(bounds.width, bounds.height, bounds.top, x, y, width, height));
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(reveal); };
    const observer = new MutationObserver((records) => {
      if (records.some((record) => {
        const nodes = record.type === "attributes" ? [record.target] : Array.from(record.addedNodes);
        return nodes.some((node) => node instanceof Element &&
          (node.matches(targetSelector) || node.querySelector(targetSelector)));
      })) schedule();
    });
    observer.observe(scope, { subtree: true, childList: true, attributes: true,
      attributeFilter: ["data-tutorial-highlight", "data-tutorial-note", "data-experience-paper-motion", "open", "hidden", "inert", "disabled"] });
    schedule();
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [cardRef, pageKey, targetSelector, scrollTarget]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const from = slideFrom.current;
    slideFrom.current = undefined;
    if (!card || !from || !draggable) return;
    slide.current?.cancel();
    slide.current = undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // 先落定布局，再从旧位置滑过来，换锚点时也能连续移动。
    const { left, top } = card.getBoundingClientRect();
    const animation = card.animate([
      { translate: `${from.x - left}px ${from.y - top}px` },
      { translate: "0px 0px" },
    ], { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" });
    slide.current = animation;
    animation.onfinish = () => { if (slide.current === animation) slide.current = undefined; };
  }, [cardRef, draggable, offset]);

  useLayoutEffect(() => () => {
    slideFrom.current = undefined;
    slide.current?.cancel();
    slide.current = undefined;
  }, [draggable]);

  function grabCard(card: HTMLElement) {
    if (!slide.current && !slideFrom.current) return cardBounds(card);
    const before = card.getBoundingClientRect();
    slideFrom.current = undefined;
    slide.current?.cancel();
    slide.current = undefined;
    const bounds = cardBounds(card);
    const after = card.getBoundingClientRect();
    const localLeft = bounds.localLeft + before.left - after.left;
    const localTop = bounds.localTop + before.top - after.top;
    setOffset(placed(bounds.width, bounds.height, bounds.top, localLeft, localTop, card.offsetWidth, card.offsetHeight));
    return { ...bounds, localLeft, localTop };
  }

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
      className={className ? `tutorial-card ${className}` : "tutorial-card"}
      data-completed={completed || undefined}
      data-docked={docked || undefined}
      data-draggable={draggable || undefined}
      data-dragging={dragging || undefined}
      data-settled={settled || undefined}
      style={offsetStyle}
      aria-label={draggable ? "新手引导，使用方向键移动便签" : "新手引导"}
      tabIndex={draggable ? 0 : undefined}
      {...dragProps()}
      onAnimationEnd={(event: AnimationEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) setSettled(true);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onClose) {
          event.stopPropagation();
          onClose();
          return;
        }
        if (!draggable || event.target !== event.currentTarget) return;
        const delta = arrowDelta(event.key);
        if (!delta) return;
        event.preventDefault();
        setSettled(true);
        const { localLeft, localTop } = grabCard(event.currentTarget);
        moveBy(delta.x, delta.y, localLeft, localTop);
      }}
    >
      {completed && <TutorialConfetti />}
      <div className="tutorial-meta">
        <span className="tutorial-badge"><Icon name={completed ? "check" : "compass"} size={14} />新手教程</span>
        {chapter && <span className="tutorial-chapter">{chapter}</span>}
        {onClose && <button className="icon-button tutorial-note-close" type="button" aria-label="关闭新手引导" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>}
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
