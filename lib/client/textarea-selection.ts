const textLayoutProperties = [
  "direction", "font", "letterSpacing", "wordSpacing", "textAlign", "textIndent", "textTransform",
  "tabSize", "whiteSpace", "overflowWrap", "wordBreak", "lineHeight",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
] as const;

export function textareaSelectionRects(input: HTMLTextAreaElement, from: number, to: number): DOMRect[] {
  return textareaRangesRects(input, [{ from, to }])[0] ?? [];
}

export function textareaRangesRects(input: HTMLTextAreaElement, ranges: readonly { from: number; to: number }[]): DOMRect[][] {
  if (!ranges.length || !input.clientWidth) return [];
  // textarea 的原生选区没有 DOM Range，用同样的排版测量选中的各行。
  const mirror = input.ownerDocument.createElement("div");
  const layout = window.getComputedStyle(input);
  Object.assign(mirror.style, {
    position: "fixed", top: "0", left: "0", visibility: "hidden", pointerEvents: "none",
    boxSizing: "border-box", border: "0", width: `${input.clientWidth}px`,
  });
  for (const property of textLayoutProperties) mirror.style[property] = layout[property];

  const text = input.ownerDocument.createTextNode(input.value);
  mirror.append(text);
  input.ownerDocument.body.append(mirror);
  try {
    const range = input.ownerDocument.createRange();
    const origin = mirror.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const dx = field.left + input.clientLeft - origin.left - input.scrollLeft;
    const dy = field.top + input.clientTop - origin.top - input.scrollTop;
    return ranges.map(({ from, to }) => {
      if (from < 0 || to <= from || to > text.length) return [];
      range.setStart(text, from);
      range.setEnd(text, to);
      return Array.from(range.getClientRects(), ({ x, y, width, height }) => new DOMRect(x + dx, y + dy, width, height));
    });
  } finally {
    mirror.remove();
  }
}
