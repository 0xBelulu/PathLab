export type CanvasPoint = { x: number; y: number };
export type CanvasSize = { width: number; height: number };
export type CanvasRect = { left: number; top: number; right: number; bottom: number };
// scale 是纸面坐标映射到屏幕的实际倍率。界面显示的百分比以各视图的基准倍率为 100%。
export type CanvasView = CanvasPoint & { scale: number };
export type CanvasMotion = { from: CanvasView; to: CanvasView; start: number; duration: number };

export const initialCanvasView: CanvasView = { x: 0, y: 0, scale: 1 };
export const canvasScale = { min: .5, max: 2, step: 1.15, wheelRate: .00115, pinchPower: .85 };
export const canvasArrows: Record<string, CanvasPoint> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

export function readCanvasView(value: string | null, center: CanvasPoint = initialCanvasView, baseScale = 1): CanvasView {
  try {
    const saved = JSON.parse(value ?? "null") as Partial<CanvasView> | null;
    if (typeof saved?.x === "number" && Number.isFinite(saved.x) &&
        typeof saved.y === "number" && Number.isFinite(saved.y)) {
      const { x, y, scale = 1 } = saved;
      if (Number.isFinite(scale) && scale > 0 && scale <= canvasScale.max * baseScale) {
        const view = { x, y, scale };
        const restored = zoomCanvas(view, center, center, 1, baseScale);
        if (Number.isFinite(restored.x) && Number.isFinite(restored.y)) return restored;
      }
    }
  } catch { /* 损坏的记录使用初始视野。 */ }
  return { ...initialCanvasView, scale: baseScale };
}

export function canvasToScreen(point: CanvasPoint, view: CanvasView): CanvasPoint {
  return { x: view.x + point.x * view.scale, y: view.y + point.y * view.scale };
}

export function zoomCanvas(view: CanvasView, from: CanvasPoint, to: CanvasPoint, multiplier: number, baseScale = 1): CanvasView {
  const scale = Math.min(canvasScale.max * baseScale, Math.max(canvasScale.min * baseScale, view.scale * multiplier));
  if (scale === view.scale && from.x === to.x && from.y === to.y) return view;
  const ratio = scale / view.scale;
  return { x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio, scale };
}

export function canvasViewAt({ from, to, start, duration }: CanvasMotion, time: number): CanvasView {
  const elapsed = time - start;
  if (elapsed <= 0) return from;
  if (elapsed >= duration) return to;
  // 取这一时刻的视野，所有坐标用同一进度插值，让鼠标锚点在缩放途中保持稳定。
  const progress = 1 - (1 - elapsed / duration) ** 3;
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    scale: from.scale + (to.scale - from.scale) * progress,
  };
}

function rectCenter({ left, top, right, bottom }: CanvasRect): CanvasPoint {
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

export function fitCanvas(pieces: readonly CanvasRect[], area: CanvasSize, bottomInset = 0, baseScale = 1): CanvasView | undefined {
  if (!pieces.length || area.width <= 0 || area.height <= 0) return;
  const content = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const piece of pieces) {
    content.left = Math.min(content.left, piece.left);
    content.top = Math.min(content.top, piece.top);
    content.right = Math.max(content.right, piece.right);
    content.bottom = Math.max(content.bottom, piece.bottom);
  }
  const width = content.right - content.left, height = content.bottom - content.top;
  if (!(width > 0 && height > 0)) return;
  const usableHeight = Math.max(1, area.height - bottomInset);
  const fitWidth = Math.max(1, area.width - 36), fitHeight = Math.max(1, usableHeight - 36);
  const idealScale = Math.min(baseScale, fitWidth / width, fitHeight / height);
  const scale = Math.max(canvasScale.min * baseScale, idealScale);
  let focus = rectCenter(content);
  if (idealScale < scale) {
    const centers = pieces.map(rectCenter);
    const halfWidth = fitWidth / (2 * scale), halfHeight = fitHeight / (2 * scale);
    const hasVisiblePiece = centers.some(({ x, y }) => Math.abs(x - focus.x) <= halfWidth && Math.abs(y - focus.y) <= halfHeight);
    // 卡片分得很开时，居中可能只看见空白。此时定位到离总览中心最近的卡片。
    if (!hasVisiblePiece) {
      const distance = ({ x, y }: CanvasPoint) => Math.hypot(x - focus.x, y - focus.y);
      focus = centers.reduce((nearest, center) => distance(center) < distance(nearest) ? center : nearest);
    }
  }
  return {
    x: area.width / 2 - focus.x * scale,
    y: usableHeight / 2 - focus.y * scale,
    scale,
  };
}
