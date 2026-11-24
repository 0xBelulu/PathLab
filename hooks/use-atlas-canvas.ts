import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Offset = Point; // x 占画布宽度的百分比，y 为像素。
type PanMotion = "drag" | "reset";
type Drag = {
  pointerId: number;
  start: Point;
  origin: Point;
  previousTarget: Point;
  current: Point;
  card?: { element: HTMLElement; id: string };
  moved: boolean;
};

const origin: Point = { x: 0, y: 0 };
const directions = new Map<string, Point>([
  ["ArrowLeft", { x: -1, y: 0 }], ["ArrowRight", { x: 1, y: 0 }],
  ["ArrowUp", { x: 0, y: -1 }], ["ArrowDown", { x: 0, y: 1 }],
]);

function readOffsets(key: string) {
  try {
    const saved: Record<string, Offset | undefined> = JSON.parse(localStorage.getItem(key) ?? "{}");
    return new Map(Object.entries(saved).filter((entry): entry is [string, Offset] =>
      Number.isFinite(entry[1]?.x) && Number.isFinite(entry[1]?.y)));
  } catch {
    return new Map<string, Offset>();
  }
}

function readView(key: string): Point {
  try {
    const saved: Partial<Point> | null = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof saved?.x === "number" && typeof saved.y === "number" &&
      Number.isFinite(saved.x) && Number.isFinite(saved.y)) return { x: saved.x, y: saved.y };
  } catch {
    // 损坏的记录或不可用的存储可以直接回到起点。
  }
  return origin;
}

function renderedPosition(element: HTMLElement, property: "--atlas-pan" | "--atlas-offset", fallback: Point): Point {
  const style = getComputedStyle(element);
  const x = parseFloat(style.getPropertyValue(`${property}-x`));
  const y = parseFloat(style.getPropertyValue(`${property}-y`));
  return { x: Number.isFinite(x) ? x : fallback.x, y: Number.isFinite(y) ? y : fallback.y };
}

function writeOffset(card: HTMLElement, offset: Offset, smooth = false) {
  card.toggleAttribute("data-card-motion", smooth);
  card.style.setProperty("--atlas-offset-x", `${offset.x}%`);
  card.style.setProperty("--atlas-offset-y", `${offset.y}px`);
}

function shiftIntoView(start: number, end: number, min: number, max: number) {
  if (start < min) return min - start;
  if (end > max) return Math.max(min - start, max - end);
  return 0;
}

export function useAtlasCanvas(accountId: string) {
  const storageKey = `pathlab:atlas-positions:${accountId}`;
  const viewKey = `pathlab:atlas-view:${accountId}`;
  const [offsets, setOffsets] = useState(() => readOffsets(storageKey));
  const viewport = useRef<HTMLDivElement>(null);
  const camera = useRef(origin);
  const drag = useRef<Drag>(undefined);
  const suppressClick = useRef(false);

  function offsetStyle(id: string): CSSProperties | undefined {
    const offset = offsets.get(id);
    if (offset) return { "--atlas-offset-x": `${offset.x}%`, "--atlas-offset-y": `${offset.y}px` } as CSSProperties;
  }

  function savePlace(id: string, offset?: Offset) {
    setOffsets((current) => {
      const next = new Map(current);
      if (offset) next.set(id, offset);
      else next.delete(id);
      return next;
    });
    if (!id.startsWith("place:")) return;
    try {
      const saved = readOffsets(storageKey);
      if (offset) saved.set(id, offset);
      else saved.delete(id);
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(saved)));
    } catch {
      // 浏览器禁用本地存储时，本次打开的画布仍可自由拖动。
    }
  }

  function saveView(point: Point) {
    try {
      localStorage.setItem(viewKey, JSON.stringify(point));
    } catch {
      // 当前视图仍保留在内存中。
    }
  }

  const panTo = useCallback((point: Point, motion?: PanMotion) => {
    camera.current = point;
    const node = viewport.current;
    if (!node) return;
    if (!motion) delete node.dataset.panMotion;
    else if (node.dataset.panMotion !== motion) node.dataset.panMotion = motion;
    node.style.setProperty("--atlas-pan-x", `${point.x}px`);
    node.style.setProperty("--atlas-pan-y", `${point.y}px`);
  }, []);

  useLayoutEffect(() => {
    panTo(readView(viewKey));
  }, [panTo, viewKey]);

  const reveal = useCallback((label: HTMLElement, detail?: HTMLElement) => {
    if (!viewport.current || drag.current?.moved) return;
    const bounds = viewport.current.getBoundingClientRect();
    const first = label.getBoundingClientRect();
    const second = detail?.getBoundingClientRect() ?? first;
    const padding = 8;
    const minX = bounds.left + padding;
    const maxX = bounds.right - padding;
    const minY = bounds.top + padding;
    const maxY = bounds.bottom - padding;
    const left = Math.min(first.left, second.left);
    const right = Math.max(first.right, second.right);
    const top = Math.min(first.top - 20, second.top);
    const bottom = Math.max(first.bottom, second.bottom);
    const dx = right - left <= maxX - minX
      ? shiftIntoView(left, right, minX, maxX)
      : shiftIntoView(second.left, second.right, minX, maxX);
    const dy = bottom - top <= maxY - minY
      ? shiftIntoView(top, bottom, minY, maxY)
      : shiftIntoView(second.top, second.bottom, minY, maxY);
    if (dx || dy) {
      const visible = renderedPosition(viewport.current, "--atlas-pan", camera.current);
      panTo({ x: visible.x + dx, y: visible.y + dy });
    }
  }, [panTo]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    suppressClick.current = false;
    if (!(event.target instanceof Element)) return;
    const label = event.target.closest<HTMLButtonElement>(".atlas-place-label");
    const element = label?.closest<HTMLElement>("[data-canvas-item]");
    const id = element?.dataset.canvasItem;
    const card = element && id ? { element, id } : undefined;
    if (label?.disabled || (!card && !event.target.closest(".atlas-pan-surface"))) return;
    const previousTarget = card ? offsets.get(card.id) ?? origin : camera.current;
    const start = card
      ? renderedPosition(card.element, "--atlas-offset", previousTarget)
      : renderedPosition(event.currentTarget, "--atlas-pan", previousTarget);
    drag.current = {
      pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY },
      origin: start, previousTarget, current: start, card, moved: false,
    };
  }

  function moveDrag(active: Drag, dx: number, dy: number, width: number) {
    const x = active.card ? dx / Math.max(1, width) * 100 : dx;
    active.current = { x: active.origin.x + x, y: active.origin.y + dy };
    if (active.card) writeOffset(active.card.element, active.current, true);
    else panTo(active.current, "drag");
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.start.x;
    const dy = event.clientY - active.start.y;
    if (!active.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      active.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = "";
      if (active.card) active.card.element.dataset.dragging = "";
    }
    moveDrag(active, dx, dy, event.currentTarget.clientWidth);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = undefined;
    const dx = event.clientX - active.start.x;
    const dy = event.clientY - active.start.y;
    if (!active.moved && (cancelled || Math.hypot(dx, dy) < 5)) {
      // 某些触屏浏览器会吞掉紧接在拖动后的点击。直接响应轻触，并拦截重复的原生 click。
      if (!cancelled && event.pointerType === "touch" && event.target instanceof Element) {
        const target = event.target.closest<HTMLElement>(".atlas-place-label, .atlas-pan-surface");
        if (target) {
          suppressClick.current = true;
          target.click();
        }
      }
      return;
    }
    if (!cancelled) moveDrag(active, dx, dy, event.currentTarget.clientWidth);
    delete event.currentTarget.dataset.dragging;
    if (active.card) {
      delete active.card.element.dataset.dragging;
      if (cancelled) writeOffset(active.card.element, active.previousTarget, true);
      else savePlace(active.card.id, active.current);
    } else if (cancelled) {
      panTo(active.previousTarget, "drag");
    } else {
      saveView(active.current);
    }
    suppressClick.current = !cancelled;
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (!suppressClick.current || event.detail === 0) return;
    suppressClick.current = false;
    event.stopPropagation();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const direction = directions.get(event.key);
    if (!direction || drag.current) return;
    if (event.target === event.currentTarget) {
      event.preventDefault();
      const next = { x: camera.current.x - direction.x * 48, y: camera.current.y - direction.y * 48 };
      panTo(next);
      saveView(next);
    } else if (event.shiftKey && event.target instanceof HTMLElement && event.target.matches(".atlas-place-label")) {
      const label = event.target;
      const card = label.closest<HTMLElement>("[data-canvas-item]");
      const id = card?.dataset.canvasItem;
      if (!card || !id) return;
      event.preventDefault();
      const previous = offsets.get(id) ?? origin;
      const step = 16;
      const next = {
        x: previous.x + direction.x * step / Math.max(1, event.currentTarget.clientWidth) * 100,
        y: previous.y + direction.y * step,
      };
      writeOffset(card, next);
      savePlace(id, next);
      reveal(label, card.querySelector<HTMLElement>(".atlas-place-detail") ?? undefined);
    }
  }

  return {
    offsetStyle, reveal, forgetPlace: (id: string) => savePlace(id),
    resetView: () => {
      panTo(origin, "reset");
      saveView(origin);
    },
    viewportProps: {
      ref: viewport, onPointerDown, onPointerMove, onClickCapture, onKeyDown,
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => finishDrag(event, false),
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => finishDrag(event, true),
      onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) finishDrag(event, true);
      },
      onPointerLeave: (event: PointerEvent<HTMLDivElement>) => {
        if (drag.current?.pointerId === event.pointerId && !drag.current.moved) drag.current = undefined;
      },
    },
  };
}
