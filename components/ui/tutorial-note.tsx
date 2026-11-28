"use client";

import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { arrowDelta, clampAxis, snapAxis, type Point } from "@/lib/client/floating-placement";
import { useDragGesture } from "@/hooks/use-drag-gesture";

export type TutorialPlacement = "start" | "canvas" | "map";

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
  placement,
  step,
  badge,
  title,
  children,
  actions,
  page,
  pageKey,
  onClose,
  closeLabel = "关闭新手引导",
  collapsible = true,
  tone = "guide",
  avoidLeft,
}: {
  placement: TutorialPlacement;
  step?: 1 | 2 | 3;
  badge?: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  page?: { current: number; total: number };
  pageKey?: string | number;
  onClose?: () => void;
  closeLabel?: string;
  collapsible?: boolean;
  tone?: "guide" | "done";
  avoidLeft?: boolean;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(false);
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
    setCollapsed(false);
  }, [step, tone]);

  useEffect(() => {
    setSettled(false);
    setOffset(undefined);
    cancelDrag();
  }, [placement, cancelDrag]);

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
  }, [collapsed, placement]);

  function moveBy(dx: number, dy: number, localLeft: number, localTop: number) {
    const card = cardRef.current;
    if (!card) return;
    const bounds = cardBounds(card);
    setOffset(clampPlacement(card, placed(bounds.width, bounds.height, bounds.top, localLeft + dx, localTop + dy, card.offsetWidth, card.offsetHeight)));
  }

  const badgeText = badge ?? (step ? `第 ${step} 步 · 共 3 步` : tone === "done" ? "已完成" : "新手引导");
  const iconName = tone === "done" ? "check" : "compass";
  const offsetStyle: CSSProperties | undefined = draggable && offset ? {
    left: offset.anchorX === "left" ? offset.x : "auto",
    right: offset.anchorX === "right" ? offset.x : "auto",
    top: offset.anchorY === "top" ? offset.topOffset + offset.y : "auto",
    bottom: offset.anchorY === "bottom" ? offset.y : "auto",
  } : undefined;
  const handleContent = <>
    <Icon name="grip" size={13} className="tutorial-grip" />
    <span className="tutorial-badge">
      <Icon name={iconName} size={14} />
      <span>{badgeText}</span>
    </span>
  </>;

  return (
    <aside
      ref={cardRef}
      className={collapsed ? "tutorial-card is-collapsed" : "tutorial-card"}
      data-placement={placement}
      data-tone={tone}
      data-avoid-left={avoidLeft || undefined}
      data-dragging={dragging || undefined}
      data-settled={settled || undefined}
      style={offsetStyle}
      aria-label="新手引导"
      onAnimationEnd={(event: AnimationEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) setSettled(true);
      }}
    >
      {collapsed ? (
        <>
          <button type="button" className="tutorial-pill-expand"
            aria-label={draggable ? `展开新手引导：${title}（可拖动位置）` : `展开新手引导：${title}`}
            title={draggable ? "点击展开，拖动移动位置" : "点击展开"}
            {...dragProps(() => {
              setSettled(true);
              setCollapsed(false);
            })}
            onClick={(event) => {
              if (event.detail === 0 || !draggable) {
                setSettled(true);
                setCollapsed(false);
              }
            }}>
            <Icon name="grip" size={13} className="tutorial-grip" />
            <Icon name={iconName} size={15} />
            <span className="tutorial-pill-badge">{step ? `${step} / 3` : badgeText}</span>
            <span className="tutorial-pill-title">{title}</span>
            <Icon name="chevron" size={14} className="tutorial-pill-chevron" />
          </button>
          {onClose && (
            <button className="icon-button tutorial-close" type="button" aria-label={closeLabel} title="关闭" onClick={onClose}>
              <Icon name="close" size={14} />
            </button>
          )}
        </>
      ) : (
        <>
          <div className="tutorial-card-head">
            {draggable ? (
              <button type="button" className="tutorial-handle" aria-label="移动新手引导卡片" title="拖动或使用方向键移动卡片"
                {...dragProps()}
                onKeyDown={(event) => {
                  const delta = arrowDelta(event.key);
                  const card = cardRef.current;
                  if (!delta || !card) return;
                  event.preventDefault();
                  setSettled(true);
                  const bounds = cardBounds(card);
                  moveBy(delta.x, delta.y, bounds.localLeft, bounds.localTop);
                }}>
                {handleContent}
              </button>
            ) : <div className="tutorial-handle">{handleContent}</div>}
            <div className="tutorial-head-controls">
              {collapsible && (
                <button className="icon-button tutorial-minimize" type="button" aria-label="收起新手引导" title="收起"
                  onClick={() => {
                    setSettled(true);
                    setCollapsed(true);
                  }}>
                  <Icon name="minus" size={15} />
                </button>
              )}
              {onClose && (
                <button className="icon-button tutorial-close" type="button" aria-label={closeLabel} title="关闭" onClick={onClose}>
                  <Icon name="close" size={15} />
                </button>
              )}
            </div>
          </div>
          <div key={pageKey} className="tutorial-copy" data-paged={pageKey !== undefined || undefined} role="status" aria-atomic="true">
            <h2 className="tutorial-title">{title}</h2>
            {children && <div className="tutorial-body">{children}</div>}
          </div>
          {(actions || (page && page.total > 1)) && <div className="tutorial-actions">
            {actions}
            {page && page.total > 1 && (
              <span className="tutorial-pager" aria-label={`第 ${page.current} 页，共 ${page.total} 页`}>
                {Array.from({ length: page.total }, (_, index) => (
                  <span key={index} className="tutorial-pager-dot" data-active={index + 1 === page.current || undefined} aria-hidden="true" />
                ))}
              </span>
            )}
          </div>}
        </>
      )}
    </aside>
  );
}
