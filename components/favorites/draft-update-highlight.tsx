"use client";

import { useLayoutEffect, useState, type RefObject } from "react";
import { textareaRangesRects } from "@/lib/client/textarea-selection";

export function DraftUpdateHighlight({ input, ranges, onEnd }: {
  input: RefObject<HTMLTextAreaElement | null>; ranges: readonly { from: number; to: number }[]; onEnd: () => void;
}) {
  const [overlay, setOverlay] = useState<{
    top: number; left: number; width: number; height: number; bands: { top: number; height: number }[];
  }>();

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    let frame = 0;

    function update(field: HTMLTextAreaElement, reveal = false) {
      const fieldTop = field.getBoundingClientRect().top + field.clientTop;
      const scrollTop = field.scrollTop;
      const bands = textareaRangesRects(field, ranges).flatMap((lines) => {
        const first = lines.find(({ width }) => width > 0);
        const last = lines.findLast(({ width }) => width > 0);
        return first && last ? [{ top: first.top - fieldTop - 3, height: last.bottom - first.top + 6 }] : [];
      });
      const first = bands[0];
      if (reveal && first) {
        const visibleHeight = Math.min(first.height, field.clientHeight - 20);
        if (first.top < 0 || first.top + visibleHeight > field.clientHeight) field.scrollTop += first.top - 10;

        const layout = field.closest<HTMLElement>(".consultation-layout");
        if (layout && layout.scrollHeight > layout.clientHeight) {
          const { top, bottom } = layout.getBoundingClientRect();
          const bandTop = fieldTop + first.top - (field.scrollTop - scrollTop);
          const bandBottom = Math.min(bandTop + first.height, fieldTop + field.clientHeight);
          if (bandTop < top || bandBottom > bottom) {
            const paperTop = field.closest(".consultation-paper")?.getBoundingClientRect().top ?? fieldTop;
            layout.scrollTop += (bandBottom - paperTop <= layout.clientHeight ? paperTop : bandTop - 10) - top;
          }
        }
      }

      const scrollDelta = field.scrollTop - scrollTop;
      setOverlay({ top: field.clientTop, left: field.clientLeft, width: field.clientWidth, height: field.clientHeight,
        bands: bands.map(({ top, height }) => ({ top: top - scrollDelta, height })) });
    }

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => update(field));
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(field);
    field.addEventListener("scroll", schedule);
    update(field, true);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      field.removeEventListener("scroll", schedule);
    };
  }, [input, ranges]);

  return <div aria-hidden="true" className="consultation-draft-update" onAnimationEnd={onEnd}
    style={overlay && { top: overlay.top, left: overlay.left, width: overlay.width, height: overlay.height }}>
    {overlay?.bands.map((band, index) => <span key={index} style={band} />)}
  </div>;
}
