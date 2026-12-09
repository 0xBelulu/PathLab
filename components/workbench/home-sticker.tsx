"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { useDragGesture } from "@/hooks/use-drag-gesture";
import { arrowDelta, clampAxis, type Point } from "@/lib/client/floating-placement";

type StickerFrame = { origin: Point; width: number; height: number; stickerWidth: number; stickerHeight: number };
type StickerDrag = { frame: StickerFrame; start: Point; end?: Point };

function readPosition(key: string): Point | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved && typeof saved.x === "number" && typeof saved.y === "number" &&
      saved.x >= 0 && saved.x <= 1 && saved.y >= 0 && saved.y <= 1) return { x: saved.x, y: saved.y };
  } catch { /* 无法读取时沿用信封旁的默认位置。 */ }
}

function measureSticker(slot: HTMLDivElement | null, desk: HTMLElement | null, area: HTMLElement | null): StickerFrame | undefined {
  if (!slot || !desk || !area || !desk.clientWidth || !desk.clientHeight) return;
  const deskRect = desk.getBoundingClientRect();
  const slotRect = slot.getBoundingClientRect();
  const left = deskRect.left + desk.clientLeft - desk.scrollLeft;
  const top = deskRect.top + desk.clientTop - desk.scrollTop;
  const origin = { x: slotRect.left - left, y: slotRect.top - top };
  return {
    origin,
    width: desk.clientWidth,
    height: Math.max(desk.clientHeight, area.getBoundingClientRect().bottom - top, origin.y + slot.offsetHeight + 12),
    stickerWidth: slot.offsetWidth,
    stickerHeight: slot.offsetHeight,
  };
}

function clampPoint(point: Point, frame: StickerFrame): Point {
  return { x: clampAxis(point.x, frame.stickerWidth, frame.width), y: clampAxis(point.y, frame.stickerHeight, frame.height) };
}

function displayedPosition(frame: StickerFrame, position?: Point): Point {
  return position ? clampPoint({
    x: position.x * Math.max(0, frame.width - frame.stickerWidth),
    y: position.y * Math.max(0, frame.height - frame.stickerHeight),
  }, frame) : frame.origin;
}

export function HomeStickerShelf({ visible, children }: { visible: boolean; children: ReactNode }) {
  const shelf = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(visible);
  if (visible && !present) setPresent(true);

  useEffect(() => {
    if (visible || !present) return;
    const animations = shelf.current?.getAnimations?.({ subtree: true }) ?? [];
    let cancelled = false;
    void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
      if (!cancelled) setPresent(false);
    });
    return () => { cancelled = true; };
  }, [visible, present]);

  if (!present) return null;
  return <div className="home-sticker-shelf" ref={shelf} data-closing={!visible || undefined} inert={!visible}>
    <div className="home-stickers" role="group" aria-label="首页贴纸">{children}</div>
  </div>;
}

export function HomeSticker({ storageKey, label, title, children, onOpen }: {
  storageKey: string; label: string; title?: string; children: ReactNode; onOpen: (trigger: HTMLButtonElement) => void;
}) {
  const hintId = useId();
  const slot = useRef<HTMLDivElement>(null);
  const desk = useRef<HTMLElement>(null);
  const area = useRef<HTMLElement>(null);
  const suppressClick = useRef(false);
  const [position, setPosition] = useState<Point>();
  const [frame, setFrame] = useState<StickerFrame>();
  const [preview, setPreview] = useState<Point>();

  useLayoutEffect(() => {
    setPosition(readPosition(storageKey));
  }, [storageKey]);

  useLayoutEffect(() => {
    const anchor = slot.current;
    const surface = anchor?.closest<HTMLElement>(".conversation.is-empty");
    const composeArea = anchor?.closest<HTMLElement>(".compose-area");
    if (!anchor || !surface || !composeArea) return;
    desk.current = surface;
    area.current = composeArea;
    const resize = () => {
      const next = measureSticker(anchor, surface, composeArea);
      if (next) setFrame(next);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(anchor);
    observer.observe(surface);
    observer.observe(composeArea);
    return () => observer.disconnect();
  }, []);

  function remember(point: Point, current: StickerFrame) {
    // 用可移动范围的比例保存落点，换窗口尺寸时仍能按比例恢复。
    const next = {
      x: point.x / Math.max(1, current.width - current.stickerWidth),
      y: point.y / Math.max(1, current.height - current.stickerHeight),
    };
    setPosition(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { /* 浏览器拒绝写入时，本次打开期间仍采用当前落点。 */ }
  }

  const { dragProps, dragging } = useDragGesture<StickerDrag>({
    begin() {
      suppressClick.current = false;
      const current = measureSticker(slot.current, desk.current, area.current);
      if (!current) return;
      setFrame(current);
      return { frame: current, start: displayedPosition(current, position) };
    },
    move(drag, delta) {
      suppressClick.current = true;
      drag.end = clampPoint({ x: drag.start.x + delta.x, y: drag.start.y + delta.y }, drag.frame);
      setPreview(drag.end);
    },
    finish(drag, cancelled) {
      setPreview(undefined);
      if (!cancelled && drag.end) remember(drag.end, drag.frame);
    },
  });

  const point = frame && (preview ? clampPoint(preview, frame) : position ? displayedPosition(frame, position) : undefined);
  const translate = frame && point ? `${point.x - frame.origin.x}px ${point.y - frame.origin.y}px` : undefined;

  return <div className="home-sticker-slot" ref={slot}>
    <div className="home-sticker-position" style={translate ? { translate } : undefined}>
      <button className="paper-card home-sticker" type="button" data-dragging={dragging || undefined}
        title={title} aria-describedby={hintId} {...dragProps()}
        onClick={(event) => {
          if (event.detail && suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          onOpen(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (dragging || event.altKey || event.ctrlKey || event.metaKey) return;
          const delta = arrowDelta(event.key, { shiftKey: event.shiftKey, shiftStep: 48 });
          if (!delta) return;
          const current = measureSticker(slot.current, desk.current, area.current);
          if (!current) return;
          event.preventDefault();
          const point = displayedPosition(current, position);
          setFrame(current);
          remember(clampPoint({ x: point.x + delta.x, y: point.y + delta.y }, current), current);
        }}>
        <span className="home-sticker-face">{children}</span>
        <span className="home-sticker-caption">{label}<Icon name="chevron" size={13} className="arrow-nudge" /></span>
      </button>
    </div>
    <span className="visually-hidden" id={hintId}>拖动或用方向键移动贴纸，按回车打开。</span>
  </div>;
}
