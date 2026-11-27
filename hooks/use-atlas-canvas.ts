import { useCallback, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useCanvasViewport } from "@/hooks/use-canvas-viewport";
import { canvasArrows, initialCanvasView, type CanvasPoint, type CanvasRect } from "@/lib/client/canvas-viewport";

type Offset = CanvasPoint; // x 占画布宽度的百分比，y 为纸面像素。
const origin: Offset = { x: 0, y: 0 };

function readOffsets(key: string) {
  try {
    const saved: Record<string, Offset | undefined> = JSON.parse(localStorage.getItem(key) ?? "{}");
    return new Map(Object.entries(saved).filter((entry): entry is [string, Offset] =>
      Number.isFinite(entry[1]?.x) && Number.isFinite(entry[1]?.y)));
  } catch {
    return new Map<string, Offset>();
  }
}

function writeOffset(card: HTMLElement, offset: Offset) {
  card.style.setProperty("--atlas-offset-x", `${offset.x}%`);
  card.style.setProperty("--atlas-offset-y", `${offset.y}px`);
}

function addOffset(offset: Offset, delta: CanvasPoint, width: number) {
  return { x: offset.x + delta.x * 100 / Math.max(1, width), y: offset.y + delta.y };
}

function shiftIntoView(start: number, end: number, min: number, max: number) {
  if (start < min) return min - start;
  if (end > max) return Math.max(min - start, max - end);
  return 0;
}

function rectWithMarker(label: HTMLElement): CanvasRect {
  const { left, top, right, bottom } = label.getBoundingClientRect();
  const marker = label.querySelector(".atlas-marker")?.getBoundingClientRect();
  return { left, right, bottom, top: marker ? Math.min(top, marker.top) : top };
}

function renderedView(node: HTMLElement) {
  return {
    x: parseFloat(node.style.getPropertyValue("--canvas-x")) || 0,
    y: parseFloat(node.style.getPropertyValue("--canvas-y")) || 0,
    scale: Number(node.style.getPropertyValue("--canvas-scale")) || 1,
  };
}

export function useAtlasCanvas(accountId: string) {
  const storageKey = `pathlab:atlas-positions:${accountId}`;
  const [offsets, setOffsets] = useState(() => readOffsets(storageKey));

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
    } catch { /* 本次打开的画布仍可自由拖动。 */ }
  }

  const canvas = useCanvasViewport({
    storageKey: `pathlab:atlas-view:${accountId}`,
    resolvePointer(target, pointerType) {
      if (target.closest(".atlas-pan-surface")) return { kind: "pan" };
      const label = target.closest<HTMLButtonElement>(".atlas-place-label");
      const card = label?.closest<HTMLElement>("[data-canvas-item]");
      const id = card?.dataset.canvasItem;
      if (!label || label.disabled || !card || !id) return;
      const before = offsets.get(id) ?? origin;
      const width = card.closest(".atlas-world")?.clientWidth ?? 1;
      let next = before;
      return {
        kind: "item",
        move(delta) {
          next = addOffset(before, delta, width);
          card.dataset.dragging = "";
          writeOffset(card, next);
        },
        finish(cancelled) {
          delete card.dataset.dragging;
          if (cancelled) writeOffset(card, before);
          else savePlace(id, next);
        },
        // 地点的触屏轻触沿用 click，避免接在拖动后时被浏览器吞掉。
        tap: pointerType === "touch" ? () => label.click() : undefined,
      };
    },
  });
  const { isBusy, setCamera, viewportProps: { ref: viewport } } = canvas;

  const reveal = useCallback((label: HTMLElement, detail?: HTMLElement) => {
    const area = viewport.current;
    if (!area || isBusy()) return;
    const bounds = area.getBoundingClientRect();
    const { x, y, scale } = renderedView(area);
    const first = rectWithMarker(label);
    const measured = detail?.getBoundingClientRect();
    // 详情有以中心为原点的入场缩放。把最终尺寸纳入视野，避免展开后裁切边缘。
    const insetX = detail && measured ? (detail.offsetWidth * scale - measured.width) / 2 : 0;
    const insetY = detail && measured ? (detail.offsetHeight * scale - measured.height) / 2 : 0;
    const second = measured ? { left: measured.left - insetX, right: measured.right + insetX,
      top: measured.top - insetY, bottom: measured.bottom + insetY } : first;
    const padding = 8;
    const minX = bounds.left + padding, maxX = bounds.right - padding;
    const minY = bounds.top + padding, maxY = bounds.bottom - padding;
    const left = Math.min(first.left, second.left), right = Math.max(first.right, second.right);
    const top = Math.min(first.top, second.top), bottom = Math.max(first.bottom, second.bottom);
    const dx = right - left <= maxX - minX
      ? shiftIntoView(left, right, minX, maxX)
      : shiftIntoView(second.left, second.right, minX, maxX);
    const dy = bottom - top <= maxY - minY
      ? shiftIntoView(top, bottom, minY, maxY)
      : shiftIntoView(second.top, second.bottom, minY, maxY);
    if (dx || dy) setCamera({ scale, x: x + dx, y: y + dy });
  }, [isBusy, setCamera, viewport]);

  function fitPlaces() {
    const area = viewport.current;
    if (!area || isBusy()) return;
    const bounds = area.getBoundingClientRect();
    const originX = bounds.left + area.clientLeft + canvas.view.x;
    const originY = bounds.top + area.clientTop + canvas.view.y;
    const { scale } = canvas.view;
    const pieces: CanvasRect[] = [];
    for (const label of area.querySelectorAll<HTMLElement>('[data-canvas-item^="place:"] > :is(.atlas-place-label, .atlas-place-rename)')) {
      const { left, top, right, bottom } = rectWithMarker(label);
      pieces.push({ left: (left - originX) / scale, top: (top - originY) / scale,
        right: (right - originX) / scale, bottom: (bottom - originY) / scale });
    }
    canvas.fit(pieces);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isBusy()) return;
    if (event.target === event.currentTarget && canvas.onZoomKey(event)) return;
    const direction = canvasArrows[event.key];
    if (!direction) return;
    if (event.target === event.currentTarget) {
      event.preventDefault();
      canvas.panBy({ x: -direction.x * 48, y: -direction.y * 48 });
    } else if (event.shiftKey && event.target instanceof HTMLElement && event.target.matches(".atlas-place-label")) {
      const label = event.target;
      const card = label.closest<HTMLElement>("[data-canvas-item]");
      const id = card?.dataset.canvasItem;
      if (!card || !id) return;
      event.preventDefault();
      const next = addOffset(offsets.get(id) ?? origin, { x: direction.x * 16, y: direction.y * 16 }, event.currentTarget.clientWidth);
      writeOffset(card, next);
      savePlace(id, next);
      reveal(label, card.querySelector<HTMLElement>(".atlas-place-detail") ?? undefined);
    }
  }

  return {
    offsetStyle(id: string): CSSProperties | undefined {
      const offset = offsets.get(id);
      if (offset) return { "--atlas-offset-x": `${offset.x}%`, "--atlas-offset-y": `${offset.y}px` } as CSSProperties;
    },
    reveal, forgetPlace: (id: string) => savePlace(id), fitPlaces, zoom: canvas.zoom, scale: canvas.zoomLevel,
    resetView: () => { if (!isBusy()) setCamera(initialCanvasView, { save: true, smooth: true }); },
    viewportProps: { ...canvas.viewportProps, onKeyDown, "data-dragging": canvas.interaction === "pan" || canvas.interaction === "item" || undefined },
  };
}
