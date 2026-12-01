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

export function avoidFloatingTargets(
  card: Point & { width: number; height: number },
  bounds: { width: number; height: number },
  targets: readonly { left: number; top: number; right: number; bottom: number }[],
): Point {
  const gap = 20;
  const { width, height } = card;
  const obstacles = targets.map(({ left, top, right, bottom }) => ({
    left: left - gap, top: top - gap, right: right + gap, bottom: bottom + gap,
  }));
  const overlap = ({ x, y }: Point) => obstacles.reduce((total, target) => total +
    Math.max(0, Math.min(x + width, target.right) - Math.max(x, target.left)) *
    Math.max(0, Math.min(y + height, target.bottom) - Math.max(y, target.top)), 0);
  let best: Point = card;
  let bestOverlap = overlap(card);
  if (bestOverlap === 0) return best;

  let bestDistance = 0;
  const xs = [card.x, ...obstacles.flatMap(({ left, right }) => [Math.floor(left - width), Math.ceil(right)])];
  const ys = [card.y, ...obstacles.flatMap(({ top, bottom }) => [Math.floor(top - height), Math.ceil(bottom)])];
  for (const x of xs.map((value) => clampAxis(value, width, bounds.width))) {
    for (const y of ys.map((value) => clampAxis(value, height, bounds.height))) {
      const candidate = { x, y };
      const area = overlap(candidate);
      const distance = (x - card.x) ** 2 + (y - card.y) ** 2;
      if (area > bestOverlap || (area === bestOverlap && distance >= bestDistance)) continue;
      best = candidate;
      bestOverlap = area;
      bestDistance = distance;
    }
  }
  return best;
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
