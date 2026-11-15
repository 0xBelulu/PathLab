export type CanvasPoint = { x: number; y: number };
export type CanvasView = CanvasPoint & { scale: number };
export type CanvasBounds = { left: number; top: number; right: number; bottom: number };
export type ViewportSize = { width: number; height: number };
export type CanvasPinch = { center: CanvasPoint; distance: number };

export const minCanvasScale = 0.08;
export const maxCanvasScale = 2.5;

export function zoomCanvas(view: CanvasView, requestedScale: number, anchor: CanvasPoint): CanvasView {
  const scale = Math.max(minCanvasScale, Math.min(maxCanvasScale, requestedScale));
  if (scale === view.scale) return view;
  const ratio = scale / view.scale;
  return { x: anchor.x + (view.x - anchor.x) * ratio, y: anchor.y + (view.y - anchor.y) * ratio, scale };
}

export function pinchCanvas(view: CanvasView, before: CanvasPinch, after: CanvasPinch): CanvasView {
  const zoomed = before.distance > 0 ? zoomCanvas(view, view.scale * after.distance / before.distance, before.center) : view;
  return { ...zoomed, x: zoomed.x + after.center.x - before.center.x, y: zoomed.y + after.center.y - before.center.y };
}

export function fitCanvas(size: ViewportSize, bounds: CanvasBounds): CanvasView {
  const padding = Math.min(48, size.width * .08, size.height * .08);
  const scale = Math.max(minCanvasScale, Math.min(1,
    (size.width - 2 * padding) / Math.max(1, bounds.right - bounds.left),
    (size.height - 2 * padding) / Math.max(1, bounds.bottom - bounds.top),
  ));
  return {
    x: -(bounds.left + bounds.right) / 2 * scale,
    y: -(bounds.top + bounds.bottom) / 2 * scale,
    scale,
  };
}

export function revealCanvasBounds(view: CanvasView, size: ViewportSize, bounds: CanvasBounds): CanvasView {
  function reveal(offset: number, start: number, end: number, length: number) {
    const edge = Math.max(0, length / 2 - 16);
    const minimum = -edge - start * view.scale;
    const maximum = edge - end * view.scale;
    if (minimum > maximum) return (minimum + maximum) / 2;
    return Math.max(minimum, Math.min(maximum, offset));
  }
  const x = reveal(view.x, bounds.left, bounds.right, size.width);
  const y = reveal(view.y, bounds.top, bounds.bottom, size.height);
  return x === view.x && y === view.y ? view : { x, y, scale: view.scale };
}
