import { fitCanvas, initialCanvasView, type CanvasRect, type CanvasSize } from "@/lib/client/canvas-viewport";

export function atlasOverviewView(pieces: readonly CanvasRect[], area: CanvasSize, latest?: CanvasRect, fromOrigin = true) {
  function contains(piece: CanvasRect, { x, y, scale }: typeof initialCanvasView) {
    const padding = 8;
    return x + piece.left * scale >= padding && x + piece.right * scale <= area.width - padding &&
      y + piece.top * scale >= padding && y + piece.bottom * scale <= area.height - padding;
  }

  if (fromOrigin && pieces.every((piece) => contains(piece, initialCanvasView))) return initialCanvasView;
  const view = fitCanvas(pieces, area) ?? initialCanvasView;
  if (!latest || contains(latest, view)) return view;

  // 缩到 50% 仍放不下时，把最近留下的地点带进视野。
  const { scale } = view;
  return {
    x: area.width / 2 - ((latest.left + latest.right) / 2) * scale,
    y: area.height / 2 - ((latest.top + latest.bottom) / 2) * scale,
    scale,
  };
}
