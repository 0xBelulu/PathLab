"use client";

import { useLayoutEffect, useState, type RefObject } from "react";
import { textareaSelectionRects } from "@/lib/client/textarea-selection";
import type { ConsultationQuote } from "@/lib/consultation";

type Mark = { number: number; from: number; to: number; lines: { left: number; top: number; width: number }[]; left: number; top: number };
const badgeSize = 32;
const badgeOffsets = [0, 34, -34, 68, -68];

function draftMarks(field: HTMLTextAreaElement, draft: string, quotes: ConsultationQuote[]): Mark[] {
  const fieldBox = field.getBoundingClientRect();
  const left = fieldBox.left + field.clientLeft;
  const top = fieldBox.top + field.clientTop;
  const right = left + field.clientWidth;
  const bottom = top + field.clientHeight;
  const markers: { left: number; top: number }[] = [];
  return quotes.flatMap((quote, index) => {
    if (quote.source !== "draft" || draft.slice(quote.start, quote.start + quote.text.length) !== quote.text) return [];
    const from = draft.slice(0, quote.start).replace(/\r\n/g, "\n").length;
    const to = from + quote.text.replace(/\r\n/g, "\n").length;
    const lines = textareaSelectionRects(field, from, to)
      .filter((line) => line.width && line.right > left && line.left < right && line.bottom >= top && line.bottom <= bottom)
      .map((line) => ({
        left: Math.max(left, line.left) - fieldBox.left,
        top: line.bottom - fieldBox.top,
        width: Math.min(right, line.right) - Math.max(left, line.left),
      }));
    const last = lines.at(-1);
    if (!last) return [];
    const rightmost = field.clientWidth - badgeSize;
    const anchor = Math.min(last.left + last.width + 3, rightmost);
    const badgeTop = Math.max(0, last.top - (anchor < last.left + last.width ? 35 : 25));
    const badgeLeft = badgeOffsets.map((offset) => anchor + offset).find((candidate) => candidate >= 0 && candidate <= rightmost &&
      !markers.some((marker) => Math.abs(marker.left - candidate) < badgeSize && Math.abs(marker.top - badgeTop) < badgeSize)) ?? anchor;
    const marker = { left: badgeLeft, top: badgeTop };
    markers.push(marker);
    return [{ number: index + 1, from, to, lines, ...marker }];
  });
}

export function DraftQuoteMarks({ input, draft, quotes, editingIndex, onOpen }: {
  input: RefObject<HTMLTextAreaElement | null>; draft: string; quotes: ConsultationQuote[]; editingIndex: number;
  onOpen: (index: number, selection: { from: number; to: number }, marker: HTMLButtonElement) => void;
}) {
  const [marks, setMarks] = useState<Mark[]>([]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    let frame = 0;
    const update = () => setMarks(draftMarks(field, draft, quotes));
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(field);
    field.addEventListener("scroll", schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      field.removeEventListener("scroll", schedule);
    };
  }, [input, draft, quotes]);

  return <div className="consultation-draft-marks">
    {marks.map(({ number, from, to, lines, left, top }) => <div key={number}>
      {lines.map((line, index) => <span className="consultation-draft-underline" key={index} style={line} />)}
      <button type="button" aria-label={`编辑第 ${number} 条评论`} aria-expanded={editingIndex === number - 1}
        style={{ left, top }} onClick={(event) => onOpen(number - 1, { from, to }, event.currentTarget)}>
        <span className="consultation-quote-number">{number}</span>
      </button>
    </div>)}
  </div>;
}
