export type Point = { x: number; y: number };
export type AxisAnchor = "start" | "end";

/** 距离容器右/下边界小于该值时改用对侧锚定。 */
export const followZone = 160;
/** 指针移动达到该距离才视为拖拽，而不是点击。 */
export const dragThreshold = 5;

/** 是否已超过拖拽阈值（与原实现 dx² + dy² >= 25 一致）。 */
export function dragMoved(start: Point, point: Point): boolean {
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  return dx * dx + dy * dy >= dragThreshold * dragThreshold;
}

/** 将坐标限制在容器内，四周至少留 12px；容器不足时边距自动减半。 */
export function clampAxis(value: number, size: number, extent: number, margin = 12): number {
  const edge = Math.min(margin, Math.max(0, (extent - size) / 2));
  return Math.max(edge, Math.min(value, Math.max(edge, extent - size - edge)));
}

/** 靠近右/下边界时改为从对侧量取偏移，避免浮层横跨容器。 */
export function snapAxis(offset: number, size: number, extent: number): { anchor: AxisAnchor; value: number } {
  return extent - (offset + size) <= followZone
    ? { anchor: "end", value: extent - size - offset }
    : { anchor: "start", value: offset };
}

/** 方向键位移；默认 16px，可按需指定 Shift 步长。 */
export function arrowDelta(
  key: string,
  { step = 16, shiftStep, shiftKey = false }: { step?: number; shiftStep?: number; shiftKey?: boolean } = {},
): Point | undefined {
  const distance = shiftKey && shiftStep ? shiftStep : step;
  switch (key) {
    case "ArrowUp": return { x: 0, y: -distance };
    case "ArrowDown": return { x: 0, y: distance };
    case "ArrowLeft": return { x: -distance, y: 0 };
    case "ArrowRight": return { x: distance, y: 0 };
    default: return undefined;
  }
}
