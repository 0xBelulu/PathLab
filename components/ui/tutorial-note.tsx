"use client";

import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";

export type TutorialPlacement = "start" | "canvas" | "map";

type Point = { x: number; y: number };
type CardPlacement = Point & { anchorX: "left" | "right"; anchorY: "top" | "bottom"; topOffset: number };

const followZone = 160;
const keyboardMoves: Record<string, Point> = {
  ArrowUp: { x: 0, y: -16 },
  ArrowDown: { x: 0, y: 16 },
  ArrowLeft: { x: -16, y: 0 },
  ArrowRight: { x: 16, y: 0 },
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
  const anchorX = width - (localLeft + cardW) <= followZone ? "right" : "left";
  const anchorY = height - (localTop + cardH) <= followZone ? "bottom" : "top";
  return {
    anchorX,
    anchorY,
    topOffset,
    x: anchorX === "right" ? width - cardW - localLeft : localLeft,
    y: anchorY === "bottom" ? height - cardH - localTop : localTop,
  };
}

function clampPlacement(card: HTMLElement, placement: CardPlacement): CardPlacement {
  const bounds = cardBounds(card);
  const marginX = Math.min(12, Math.max(0, (bounds.width - card.offsetWidth) / 2));
  const marginY = Math.min(12, Math.max(0, (bounds.height - card.offsetHeight) / 2));
  const maxX = Math.max(marginX, bounds.width - card.offsetWidth - marginX);
  const maxY = Math.max(marginY, bounds.height - card.offsetHeight - marginY);
  return {
    ...placement,
    topOffset: bounds.top,
    x: Math.max(marginX, Math.min(placement.x, maxX)),
    y: Math.max(marginY, Math.min(placement.y, maxY)),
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
  const drag = useRef<{ id: number; start: Point; localLeft: number; localTop: number; moved: boolean } | undefined>(undefined);
  const [collapsed, setCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [settled, setSettled] = useState(false);
  const [offset, setOffset] = useState<CardPlacement>();

  useEffect(() => {
    setCollapsed(false);
  }, [step, tone]);

  useEffect(() => {
    drag.current = undefined;
    setDragging(false);
    setSettled(false);
    setOffset(undefined);
  }, [placement]);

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

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = undefined;
    setDragging(false);
  }

  function moveBy(dx: number, dy: number, localLeft: number, localTop: number) {
    const card = cardRef.current;
    if (!card) return;
    const bounds = cardBounds(card);
    setOffset(clampPlacement(card, placed(bounds.width, bounds.height, bounds.top, localLeft + dx, localTop + dy, card.offsetWidth, card.offsetHeight)));
  }

  function handleProps(onTap?: () => void) {
    return {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || drag.current || !cardRef.current) return;
        setSettled(true);
        const bounds = cardBounds(cardRef.current);
        drag.current = {
          id: event.pointerId,
          start: { x: event.clientX, y: event.clientY },
          localLeft: bounds.localLeft,
          localTop: bounds.localTop,
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const grip = drag.current;
        if (grip?.id !== event.pointerId || !cardRef.current) return;
        const dx = event.clientX - grip.start.x;
        const dy = event.clientY - grip.start.y;
        if (!grip.moved && dx * dx + dy * dy < 25) return;
        if (!grip.moved) {
          grip.moved = true;
          setDragging(true);
        }
        moveBy(dx, dy, grip.localLeft, grip.localTop);
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const grip = drag.current;
        endDrag(event);
        if (onTap && event.button === 0 && grip?.id === event.pointerId && !grip.moved) onTap();
      },
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        const move = keyboardMoves[event.key];
        if (!move || !cardRef.current) return;
        event.preventDefault();
        setSettled(true);
        const bounds = cardBounds(cardRef.current);
        moveBy(move.x, move.y, bounds.localLeft, bounds.localTop);
      },
    };
  }

  const badgeText = badge ?? (step ? `第 ${step} 步 · 共 3 步` : tone === "done" ? "已完成" : "新手引导");
  const iconName = tone === "done" ? "check" : "compass";
  const offsetStyle: CSSProperties | undefined = offset && {
    left: offset.anchorX === "left" ? offset.x : "auto",
    right: offset.anchorX === "right" ? offset.x : "auto",
    top: offset.anchorY === "top" ? offset.topOffset + offset.y : "auto",
    bottom: offset.anchorY === "bottom" ? offset.y : "auto",
  };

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
            aria-label={`展开新手引导：${title}（可拖动位置）`} title="点击展开，拖动移动位置"
            {...handleProps(() => {
              setSettled(true);
              setCollapsed(false);
            })}
            onClick={(event) => {
              if (event.detail === 0) {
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
            <button type="button" className="tutorial-handle" aria-label="移动新手引导卡片" title="拖动或使用方向键移动卡片"
              {...handleProps()}>
              <Icon name="grip" size={13} className="tutorial-grip" />
              <span className="tutorial-badge">
                <Icon name={iconName} size={14} />
                <span>{badgeText}</span>
              </span>
            </button>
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
