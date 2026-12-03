type Bounds = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;

export function selectionPopupPosition(first: DOMRectReadOnly, last: DOMRectReadOnly, bounds: Bounds, panel: HTMLElement) {
  const { left, right, top, bottom } = bounds;
  const gap = 8;
  panel.style.maxWidth = `${Math.max(0, right - left - gap * 2)}px`;
  const height = panel.offsetHeight;
  const width = panel.offsetWidth;
  const above = first.top - top;
  const below = bottom - last.bottom;
  const preferAbove = above >= height + gap || (below < height + gap && above >= below);
  const line = preferAbove ? first : last;
  const y = preferAbove ? line.top - gap - height : line.bottom + gap;
  return {
    left: Math.max(left + gap, Math.min(right - gap - width, line.left + (line.width - width) / 2)),
    top: Math.max(top + gap, Math.min(bottom - gap - height, y)),
  };
}
