import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { AtlasFolder, AtlasMergeTarget, AtlasOffset } from "@/lib/atlas";
import { useCanvasViewport } from "@/hooks/use-canvas-viewport";
import { atlasOverviewView } from "@/lib/client/atlas-overview";
import { canvasArrows, type CanvasPoint, type CanvasRect } from "@/lib/client/canvas-viewport";

type Offset = AtlasOffset; // x 占画布宽度的百分比，y 为纸面像素。
const origin: Offset = { x: 0, y: 0 };
const edgePadding = 8;

function writeOffset(card: HTMLElement, offset: Offset) {
  card.style.setProperty("--atlas-offset-x", `${offset.x}%`);
  card.style.setProperty("--atlas-offset-y", `${offset.y}px`);
}

function writeDrag(card: HTMLElement, offset: Offset, from: Offset, width: number) {
  card.style.setProperty("--atlas-drag-x", `${(offset.x - from.x) * width / 100}px`);
  card.style.setProperty("--atlas-drag-y", `${offset.y - from.y}px`);
}

function clearDrag(card: HTMLElement) {
  card.style.removeProperty("--atlas-drag-x");
  card.style.removeProperty("--atlas-drag-y");
}

function commitDrag(card: HTMLElement, offset: Offset) {
  writeOffset(card, offset);
  clearDrag(card);
}

function addOffset(offset: Offset, delta: CanvasPoint, width: number): Offset {
  return { x: offset.x + delta.x * 100 / Math.max(1, width), y: offset.y + delta.y };
}

function shiftIntoView(start: number, end: number, min: number, max: number) {
  if (start < min) return min - start;
  if (end > max) return Math.max(min - start, max - end);
  return 0;
}

function itemFootprint(label: HTMLElement, box = label.getBoundingClientRect()): CanvasRect {
  const { left, top, right, bottom } = box;
  const marker = label.querySelector<HTMLElement>(".atlas-marker");
  const markerTop = marker ? marker.offsetTop - 5 : 0;
  const rect = { left, right, bottom, top: top + markerTop * (box.height / Math.max(1, label.offsetHeight)) };
  if (label.parentElement?.hasAttribute("data-folder")) {
    for (const sheet of label.parentElement.querySelectorAll(".atlas-folder-sheet")) {
      const bounds = sheet.getBoundingClientRect();
      rect.left = Math.min(rect.left, bounds.left);
      rect.top = Math.min(rect.top, bounds.top);
      rect.right = Math.max(rect.right, bounds.right);
      rect.bottom = Math.max(rect.bottom, bounds.bottom);
    }
  }
  return rect;
}

function keepDragInView(delta: CanvasPoint, scale: number, label: CanvasRect, view: CanvasRect): CanvasPoint {
  const x = delta.x * scale, y = delta.y * scale;
  const adjustX = shiftIntoView(label.left + x, label.right + x, view.left + edgePadding, view.right - edgePadding);
  const adjustY = shiftIntoView(label.top + y, label.bottom + y, view.top + edgePadding, view.bottom - edgePadding);
  return { x: delta.x + adjustX / scale, y: delta.y + adjustY / scale };
}

function renderedView(node: HTMLElement) {
  return {
    x: parseFloat(node.style.getPropertyValue("--canvas-x")) || 0,
    y: parseFloat(node.style.getPropertyValue("--canvas-y")) || 0,
    scale: Number(node.style.getPropertyValue("--canvas-scale")) || 1,
  };
}

const detailFlipMargin = 24;
/** 详情未收窄时的排版宽度，拖动时直接复用，避免每帧反复回流。 */
const naturalDetailWidths = new WeakMap<HTMLElement, number>();

function mapIsNarrow(area: HTMLElement) {
  return (area.parentElement ?? area).clientWidth <= 640;
}

/**
 * 在视野里按真实空余空间挑一侧展开详情；放得下时不移动地图。
 * `hysteresis` 供拖动中使用：换边需要明显更多空间，避免在分界线上来回跳。
 */
function placeDetail(
  label: HTMLElement, card: HTMLElement, detail: HTMLElement, view: DOMRect, scale: number,
  { remeasure = false, bounds = false, hysteresis = false } = {},
): { side: "left" | "right"; vertical: "above" | "below"; sideChanged: boolean; box?: CanvasRect } {
  const box = label.getBoundingClientRect();
  const gap = 12 * scale;
  const padding = 8;
  const leftSpace = box.left - view.left - gap - padding;
  const rightSpace = view.right - box.right - gap - padding;
  const currentSide = hysteresis ? card.dataset.detailSide : undefined;
  const side: "left" | "right" = currentSide === "left"
    ? (rightSpace > leftSpace + detailFlipMargin ? "right" : "left")
    : currentSide === "right"
      ? (leftSpace > rightSpace + detailFlipMargin ? "left" : "right")
      : (rightSpace >= leftSpace ? "right" : "left");

  // 放不下时先收窄详情，而不是推地图；收窄有下限，实在放不下才做最小平移。
  let layoutWidth = naturalDetailWidths.get(detail);
  if (remeasure || layoutWidth === undefined) {
    detail.style.removeProperty("max-width");
    layoutWidth = detail.offsetWidth;
    naturalDetailWidths.set(detail, layoutWidth);
  }
  const naturalWidth = layoutWidth * scale;
  const room = Math.max(leftSpace, rightSpace);
  const width = Math.min(naturalWidth, Math.max(300 * scale, room - 1));
  const cap = width < naturalWidth ? `${width / scale}px` : "";
  if (cap) {
    if (detail.style.maxWidth !== cap) detail.style.maxWidth = cap;
  } else if (detail.style.maxWidth) {
    detail.style.removeProperty("max-width");
  }

  const aboveSpace = box.bottom - view.top - padding;
  const belowSpace = view.bottom - box.top - padding;
  const currentVertical = hysteresis ? card.dataset.detailVertical : undefined;
  const vertical: "above" | "below" = currentVertical === "above"
    ? (belowSpace > aboveSpace + detailFlipMargin ? "below" : "above")
    : currentVertical === "below"
      ? (aboveSpace > belowSpace + detailFlipMargin ? "above" : "below")
      : (aboveSpace > belowSpace ? "above" : "below");

  const sideChanged = card.dataset.detailSide !== undefined && card.dataset.detailSide !== side;
  card.dataset.detailSide = side;
  card.dataset.detailVertical = vertical;
  if (!bounds) return { side, vertical, sideChanged };

  const height = detail.offsetHeight * scale;
  const left = side === "right" ? box.right + gap : box.left - gap - width;
  const top = vertical === "above" ? box.bottom - height : box.top;
  return {
    side, vertical, sideChanged,
    box: { left, right: left + width, top, bottom: top + height },
  };
}

/** 换边时重播一次展开动画，让新位置从锚点一侧摊开。 */
function replayDetailUnfold(detail: HTMLElement) {
  detail.style.animation = "none";
  void detail.offsetWidth;
  detail.style.removeProperty("animation");
}

function measureOverview(area: HTMLElement, latestCanvasId: string | undefined) {
  const pieces: CanvasRect[] = [];
  let latest: CanvasRect | undefined;
  for (const card of area.querySelectorAll<HTMLElement>('[data-canvas-item^="place:"], [data-canvas-item^="folder:"]')) {
    // 直接在纸面坐标中测量，避开画布缩放、滚动和便签入场动画。
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = card;
    const left = offsetLeft - offsetWidth / 2;
    const top = (card.parentElement?.offsetTop ?? 0) + offsetTop - offsetHeight / 2;
    const marker = card.querySelector<HTMLElement>(".atlas-marker");
    const rect = { left, top: top + (marker ? marker.offsetTop - 5 : 0), right: left + offsetWidth, bottom: top + offsetHeight };
    pieces.push(rect);
    if (card.dataset.canvasItem === latestCanvasId) latest = rect;
  }
  return atlasOverviewView(pieces, { width: area.clientWidth, height: area.clientHeight }, latest);
}

function pointInRect(point: CanvasPoint, rect: DOMRect, pad = 0) {
  return point.x >= rect.left - pad && point.x <= rect.right + pad &&
    point.y >= rect.top - pad && point.y <= rect.bottom + pad;
}

function rectCenter(rect: DOMRect): CanvasPoint {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function findMergeTarget(
  area: HTMLElement,
  pointer: CanvasPoint,
  cardCenter: CanvasPoint | undefined,
  excludedId: string,
  canMerge: (target: AtlasMergeTarget) => boolean,
): { target: AtlasMergeTarget; node: HTMLElement } | undefined {
  let best: { target: AtlasMergeTarget; node: HTMLElement; distance: number } | undefined;
  for (const card of area.querySelectorAll<HTMLElement>('[data-canvas-item^="place:"], [data-canvas-item^="folder:"]')) {
    const canvasId = card.dataset.canvasItem;
    if (!canvasId || canvasId === excludedId || card.hasAttribute("data-renaming")) continue;
    const label = card.querySelector<HTMLElement>(".atlas-place-label");
    if (!label) continue;
    const rect = label.getBoundingClientRect();
    if (!pointInRect(pointer, rect, 6) && (!cardCenter || !pointInRect(cardCenter, rect, 0))) continue;
    const center = rectCenter(rect);
    const distance = Math.hypot(pointer.x - center.x, pointer.y - center.y);
    if (!best || distance < best.distance) {
      const kind = canvasId.startsWith("folder:") ? "folder" : "place";
      const target = { kind, id: canvasId.slice(kind.length + 1) } as const;
      if (canMerge(target)) best = { target, node: card, distance };
    }
  }
  return best ? { target: best.target, node: best.node } : undefined;
}

export function useAtlasCanvas({
  ephemeral,
  places,
  folders,
  latestCanvasId,
  canMerge,
  onMovePlace,
  onMoveFolder,
  onMerge,
  onExtractToMap,
  onExtractToMerge,
}: {
  ephemeral?: boolean;
  places: Map<string, { anchorSlot: number; offset: Offset }>;
  folders: Map<string, AtlasFolder>;
  latestCanvasId?: string;
  canMerge?: (sourceId: string, target: AtlasMergeTarget) => boolean;
  onMovePlace: (conversationId: string, anchorSlot: number, offset: Offset) => void;
  onMoveFolder: (folderId: string, anchorSlot: number, offset: Offset) => void;
  onMerge: (draggedConversationId: string, target: AtlasMergeTarget) => boolean;
  onExtractToMap: (folderId: string, conversationId: string, anchorSlot: number, offset: Offset) => void;
  onExtractToMerge: (folderId: string, conversationId: string, target: AtlasMergeTarget) => void;
}) {
  const [previewOffsets, setPreviewOffsets] = useState(() => new Map<string, Offset>());
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const followOverview = useRef(true);
  const placesRef = useRef(places);
  placesRef.current = places;
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const actionsRef = useRef({ canMerge, onMovePlace, onMoveFolder, onMerge, onExtractToMap, onExtractToMerge });
  actionsRef.current = { canMerge, onMovePlace, onMoveFolder, onMerge, onExtractToMap, onExtractToMerge };

  const canvas = useCanvasViewport({
    onInteract: () => { followOverview.current = false; },
    resolvePointer(target, pointerType, clientPoint) {
      if (target.closest(".atlas-pan-surface")) return { kind: "pan" };

      const folderRow = target.closest<HTMLElement>(".atlas-folder-item");
      if (folderRow && !target.closest("button[data-folder-eject]")) {
        if (pointerType === "touch" && !target.closest(".atlas-folder-item-grip")) return;
        const folderId = folderRow.dataset.folderId;
        const conversationId = folderRow.dataset.placeId;
        const labelText = folderRow.dataset.placeTitle ?? "";
        const tone = folderRow.dataset.tone ?? "0";
        const area = viewport.current;
        const world = folderRow.closest<HTMLElement>(".atlas-world");
        if (!folderId || !conversationId || !area || !world) return;
        // 拖动期间画布和详情弹层不会移动，几何一次读齐即可。
        const areaRect = area.getBoundingClientRect();
        const popover = area.querySelector<HTMLElement>(".atlas-folder-detail");
        const popoverRect = popover?.getBoundingClientRect();
        let activeTarget: { target: AtlasMergeTarget; node: HTMLElement } | undefined;
        let lastClient = clientPoint;
        let dropPoint = clientPoint;
        let ghostStart: { item: CanvasRect; center: CanvasPoint } | undefined;

        function clearHighlight() {
          if (activeTarget) {
            delete activeTarget.node.dataset.mergeTarget;
            activeTarget = undefined;
          }
          if (dragGhostRef.current) delete dragGhostRef.current.dataset.mergeSource;
        }

        return {
          kind: "item",
          move(delta) {
            const scale = canvas.camera.current.scale || 1;
            const cx = clientPoint.x + delta.x * scale;
            const cy = clientPoint.y + delta.y * scale;
            lastClient = { x: cx, y: cy };
            const areaNode = viewport.current;
            const ghost = dragGhostRef.current;
            if (!areaNode || !ghost) return;
            if (ghost.hidden) {
              ghost.hidden = false;
              ghost.dataset.tone = tone;
              const textNode = ghost.querySelector<HTMLElement>(".atlas-place-text");
              if (textNode) textNode.textContent = labelText;
              const label = ghost.querySelector<HTMLElement>(".atlas-place-label");
              const box = ghost.getBoundingClientRect();
              const item = label ? itemFootprint(label, box) : box;
              ghostStart = { item, center: rectCenter(box) };
            }
            if (!ghostStart) return;
            const { item, center } = ghostStart;
            const movement = keepDragInView({ x: (cx - center.x) / scale, y: (cy - center.y) / scale }, scale, item, areaRect);
            dropPoint = { x: center.x + movement.x * scale, y: center.y + movement.y * scale };
            const worldX = (dropPoint.x - areaRect.left - areaNode.clientLeft - canvas.camera.current.x) / scale;
            const worldY = (dropPoint.y - areaRect.top - areaNode.clientTop - canvas.camera.current.y) / scale;
            ghost.style.setProperty("--atlas-ghost-x", `${worldX}px`);
            ghost.style.setProperty("--atlas-ghost-y", `${worldY}px`);

            const insidePopover = Boolean(popoverRect && pointInRect(lastClient, popoverRect, 0));
            if (popover) {
              if (insidePopover) delete popover.dataset.dragLeaving;
              else popover.dataset.dragLeaving = "";
            }

            const nextTarget = !insidePopover && pointInRect(lastClient, areaRect, 0)
              ? findMergeTarget(areaNode, lastClient, dropPoint, `folder:${folderId}`,
                (target) => actionsRef.current.canMerge?.(conversationId, target) !== false)
              : undefined;
            if (nextTarget?.node !== activeTarget?.node) {
              clearHighlight();
              if (nextTarget) {
                nextTarget.node.dataset.mergeTarget = nextTarget.target.kind;
                ghost.dataset.mergeSource = "";
                activeTarget = nextTarget;
              }
            }
          },
          finish(cancelled) {
            const areaNode = viewport.current ?? area;
            const ghost = dragGhostRef.current;
            if (popover) delete popover.dataset.dragLeaving;
            const merged = activeTarget?.target;
            clearHighlight();
            if (ghost) ghost.hidden = true;
            if (cancelled) return;

            if (!pointInRect(lastClient, areaRect, 0)) return;
            if (popoverRect && pointInRect(lastClient, popoverRect, 0)) return;
            const sourceFolderNode = areaNode.querySelector<HTMLElement>(`[data-canvas-item="folder:${folderId}"]`);
            const sourceLabelRect = sourceFolderNode?.querySelector<HTMLElement>(".atlas-place-label")?.getBoundingClientRect();
            if (sourceLabelRect && pointInRect(lastClient, sourceLabelRect, 0)) return;

            if (merged) {
              actionsRef.current.onExtractToMerge(folderId, conversationId, merged);
              return;
            }
            const folder = foldersRef.current.get(folderId);
            if (!folder || !sourceFolderNode) return;
            const scale = canvas.camera.current.scale || 1;
            const folderCenter = rectCenter(sourceFolderNode.getBoundingClientRect());
            const nextOffset = addOffset(folder.offset, {
              x: (dropPoint.x - folderCenter.x) / scale,
              y: (dropPoint.y - folderCenter.y) / scale,
            }, world.clientWidth);
            actionsRef.current.onExtractToMap(folderId, conversationId, folder.anchorSlot, nextOffset);
          },
          tap: pointerType === "touch"
            ? () => folderRow.querySelector<HTMLButtonElement>(".atlas-folder-item-open")?.click()
            : undefined,
        };
      }

      const label = target.closest<HTMLButtonElement>(".atlas-place-label");
      const card = label?.closest<HTMLElement>("[data-canvas-item]");
      const id = card?.dataset.canvasItem;
      const area = viewport.current;
      const world = card?.closest<HTMLElement>(".atlas-world");
      if (!label || label.disabled || !card || !id || !area || !world || card.hasAttribute("data-renaming")) return;
      const isPlace = id.startsWith("place:");
      const isFolder = id.startsWith("folder:");
      const entityId = isPlace ? id.slice(6) : isFolder ? id.slice(7) : id;
      const placeInfo = isPlace ? placesRef.current.get(entityId) : undefined;
      const folderInfo = isFolder ? foldersRef.current.get(entityId) : undefined;
      const before = isPlace ? (placeInfo?.offset ?? origin)
        : isFolder ? (folderInfo?.offset ?? origin)
          : (previewOffsets.get(id) ?? origin);
      const width = world.clientWidth;
      const areaRect = area.getBoundingClientRect();
      const labelBox = label.getBoundingClientRect();
      const item = itemFootprint(label, labelBox);
      // 合并目标判断需要卡片中心；拖动期间卡片只做 translate，中心可由起点加位移得到。
      const startCenter = rectCenter(labelBox);
      const detailNode = card.querySelector<HTMLElement>(".atlas-place-detail");
      let next = before;
      let activeTarget: { target: AtlasMergeTarget; node: HTMLElement } | undefined;

      function clearMergeHighlight() {
        if (activeTarget) {
          delete activeTarget.node.dataset.mergeTarget;
          activeTarget = undefined;
        }
        if (card) delete card.dataset.mergeSource;
      }

      return {
        kind: "item",
        move(delta) {
          const scale = canvas.camera.current.scale || 1;
          const movement = keepDragInView(delta, scale, item, areaRect);
          next = addOffset(before, movement, width);
          card.dataset.dragging = "";
          // 只写合成器位移；松手时才提交真实的百分比坐标。
          writeDrag(card, next, before, width);
          // 展开着拖动时实时换边：只改挂载方向，不在此刻推地图。
          if (detailNode && !card.hasAttribute("data-detail-exiting")) {
            const areaNode = viewport.current;
            if (areaNode && !mapIsNarrow(areaNode)) {
              const placed = placeDetail(label, card, detailNode, areaNode.getBoundingClientRect(), scale,
                { hysteresis: true });
              if (placed.sideChanged) replayDetailUnfold(detailNode);
            }
          }
          if (!isPlace) return;
          const pointer = { x: clientPoint.x + delta.x * scale, y: clientPoint.y + delta.y * scale };
          const draggedCenter = { x: startCenter.x + movement.x * scale, y: startCenter.y + movement.y * scale };
          const nextTarget = pointInRect(pointer, areaRect)
            ? findMergeTarget(area, pointer, draggedCenter, id,
              (target) => actionsRef.current.canMerge?.(entityId, target) !== false)
            : undefined;
          if (nextTarget?.node !== activeTarget?.node) {
            clearMergeHighlight();
            if (nextTarget) {
              nextTarget.node.dataset.mergeTarget = nextTarget.target.kind;
              card.dataset.mergeSource = "";
              activeTarget = nextTarget;
            }
          }
        },
        finish(cancelled) {
          delete card.dataset.dragging;
          const merged = activeTarget?.target;
          clearMergeHighlight();
          if (cancelled) {
            writeOffset(card, before);
            clearDrag(card);
            return;
          }
          if (isPlace && merged) {
            actionsRef.current.onMerge(entityId, merged);
            writeOffset(card, before);
            clearDrag(card);
            return;
          }
          commitDrag(card, next);
          if (isPlace && placeInfo) {
            actionsRef.current.onMovePlace(entityId, placeInfo.anchorSlot, next);
          } else if (isFolder && folderInfo) {
            actionsRef.current.onMoveFolder(entityId, folderInfo.anchorSlot, next);
          } else {
            setPreviewOffsets((current) => new Map(current).set(id, next));
          }
        },
        // 地点的触屏轻触沿用 click，避免接在拖动后时被浏览器吞掉。
        tap: pointerType === "touch" ? () => label.click() : undefined,
      };
    },
  });
  const { bounds, camera, isBusy, setCamera, viewportProps: { ref: viewport } } = canvas;

  useLayoutEffect(() => {
    const area = viewport.current;
    if (ephemeral || !area || !followOverview.current || isBusy()) return;
    const next = measureOverview(area, latestCanvasId);
    const current = camera.current;
    if (next.x !== current.x || next.y !== current.y || next.scale !== current.scale) setCamera(next);
  }, [bounds, camera, ephemeral, folders, isBusy, latestCanvasId, places, setCamera, viewport]);

  const reveal = useCallback((label: HTMLElement, detail?: HTMLElement) => {
    const area = viewport.current;
    if (!area || isBusy()) return;
    followOverview.current = false;
    const bounds = area.getBoundingClientRect();
    const { x, y, scale } = renderedView(area);
    const first = itemFootprint(label);
    const card = label.closest<HTMLElement>("[data-canvas-item]");
    // 窄屏沿用居中的上下弹层，只有宽屏才在左右两侧里挑空位多的一边。
    const narrow = mapIsNarrow(area);
    let second = first;
    let side: "left" | "right" | undefined;
    let vertical: "above" | "below" | undefined;
    if (detail && card && !narrow) {
      const placed = placeDetail(label, card, detail, bounds, scale, { remeasure: true, bounds: true });
      second = placed.box!;
      side = placed.side;
      vertical = placed.vertical;
    } else if (detail) {
      // 详情有以中心为原点的入场缩放。把最终尺寸纳入视野，避免展开后裁切边缘。
      const measured = detail.getBoundingClientRect();
      const insetX = (detail.offsetWidth * scale - measured.width) / 2;
      const insetY = (detail.offsetHeight * scale - measured.height) / 2;
      second = { left: measured.left - insetX, right: measured.right + insetX,
        top: measured.top - insetY, bottom: measured.bottom + insetY };
    }
    const minX = bounds.left + edgePadding, maxX = bounds.right - edgePadding;
    const minY = bounds.top + edgePadding, maxY = bounds.bottom - edgePadding;
    const left = Math.min(first.left, second.left), right = Math.max(first.right, second.right);
    const top = Math.min(first.top, second.top), bottom = Math.max(first.bottom, second.bottom);
    // 优先让便签和详情一起留在视野里；放不下时至少把详情完整移进来；
    // 只有详情本身比视野还大，才退而保证靠近便签的一边可见。
    const dx = right - left <= maxX - minX
      ? shiftIntoView(left, right, minX, maxX)
      : second.right - second.left <= maxX - minX
        ? shiftIntoView(second.left, second.right, minX, maxX)
        : side === "left" ? shiftIntoView(second.right, second.right, minX, maxX)
          : shiftIntoView(second.left, second.left, minX, maxX);
    const dy = bottom - top <= maxY - minY
      ? shiftIntoView(top, bottom, minY, maxY)
      : second.bottom - second.top <= maxY - minY
        ? shiftIntoView(second.top, second.bottom, minY, maxY)
        : vertical === "above" ? shiftIntoView(second.bottom, second.bottom, minY, maxY)
          : shiftIntoView(second.top, second.top, minY, maxY);
    if (dx || dy) setCamera({ scale, x: x + dx, y: y + dy });
  }, [isBusy, setCamera, viewport]);

  function resetView() {
    const area = viewport.current;
    if (!area || isBusy()) return;
    followOverview.current = true;
    setCamera(measureOverview(area, latestCanvasId), { smooth: true });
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
      const world = card?.closest<HTMLElement>(".atlas-world");
      if (!card || !id || !world) return;
      event.preventDefault();
      const worldWidth = world.clientWidth;
      const item = itemFootprint(label);
      const area = event.currentTarget.getBoundingClientRect();
      const delta = keepDragInView({ x: direction.x * 16, y: direction.y * 16 }, camera.current.scale, item, area);
      if (id.startsWith("place:")) {
        const conversationId = id.slice(6);
        const info = placesRef.current.get(conversationId);
        if (!info) return;
        const next = addOffset(info.offset, delta, worldWidth);
        writeOffset(card, next);
        actionsRef.current.onMovePlace(conversationId, info.anchorSlot, next);
      } else if (id.startsWith("folder:")) {
        const folderId = id.slice(7);
        const info = foldersRef.current.get(folderId);
        if (!info) return;
        const next = addOffset(info.offset, delta, worldWidth);
        writeOffset(card, next);
        actionsRef.current.onMoveFolder(folderId, info.anchorSlot, next);
      } else {
        const before = previewOffsets.get(id) ?? origin;
        const next = addOffset(before, delta, worldWidth);
        writeOffset(card, next);
        setPreviewOffsets((current) => new Map(current).set(id, next));
      }
      reveal(label, card.querySelector<HTMLElement>(".atlas-place-detail") ?? undefined);
    }
  }

  return {
    offsetStyle(offset?: Offset, previewId?: string): CSSProperties | undefined {
      const resolved = offset ?? (previewId ? previewOffsets.get(previewId) : undefined);
      if (resolved && (resolved.x !== 0 || resolved.y !== 0)) {
        return { "--atlas-offset-x": `${resolved.x}%`, "--atlas-offset-y": `${resolved.y}px` } as CSSProperties;
      }
    },
    dragGhostRef,
    reveal,
    forgetPreview: (id: string) => setPreviewOffsets((current) => {
      if (!current.has(id)) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    }),
    zoom: canvas.zoom,
    scale: canvas.zoomLevel,
    resetView,
    viewportProps: { ...canvas.viewportProps, onKeyDown, "data-dragging": canvas.interaction === "pan" || canvas.interaction === "item" || undefined },
  };
}
