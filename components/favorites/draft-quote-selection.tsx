"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { QuoteCommentForm } from "@/components/favorites/quote-comment-form";
import { Icon } from "@/components/ui/icons";
import { textareaSelectionRects } from "@/lib/client/textarea-selection";
import { selectionPopupPosition } from "@/lib/client/selection-popup";

type Selection = { from: number; to: number };

function placement(input: HTMLTextAreaElement, selection: Selection, panel: HTMLDivElement, commenting: boolean,
  marker?: HTMLButtonElement) {
  const viewport = window.visualViewport;
  const layout = input.closest(".consultation-layout")?.getBoundingClientRect();
  const field = input.getBoundingClientRect();
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportTop = viewport?.offsetTop ?? 0;
  const left = Math.max(layout?.left ?? 0, viewportLeft);
  const top = Math.max(layout?.top ?? 0, viewportTop);
  const right = Math.min(layout?.right ?? window.innerWidth, viewportLeft + (viewport?.width ?? window.innerWidth));
  const bottom = Math.min(layout?.bottom ?? window.innerHeight, viewportTop + (viewport?.height ?? window.innerHeight));
  const bounds = { left, top, right, bottom };
  const badge = marker?.getBoundingClientRect();
  if (badge?.width && badge.bottom > top && badge.top < bottom) return selectionPopupPosition(badge, badge, bounds, panel);
  const textTop = Math.max(top, field.top + input.clientTop);
  const textBottom = Math.min(bottom, field.top + input.clientTop + input.clientHeight);
  const lines = textareaSelectionRects(input, selection.from, selection.to).filter((line) => line.width > 0);
  const visible = lines.filter((line) => line.bottom > textTop && line.top < textBottom);
  const anchorLines = commenting && !visible.length ? lines : visible;
  const first = anchorLines[0];
  const last = anchorLines.at(-1);
  if (!first || !last) return;

  return selectionPopupPosition(first, last, bounds, panel);
}

export function DraftQuoteSelection({ input, selection, editing, onDismiss, onAdd, tutorialComment, onCommentOpen }: {
  input: RefObject<HTMLTextAreaElement | null>;
  selection: Selection;
  editing?: { marker: HTMLButtonElement; comment?: string };
  onDismiss: () => void;
  onAdd: (comment?: string) => void;
  tutorialComment?: string;
  onCommentOpen?: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [addingComment, setAddingComment] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const marker = editing?.marker;
  const commenting = Boolean(editing) || addingComment;
  const positioned = position !== undefined;
  const unplaced: CSSProperties = editing ? { opacity: 0, pointerEvents: "none" } : { visibility: "hidden" };

  useLayoutEffect(() => {
    const field = input.current;
    const element = panel.current;
    if (!field || !element) return;
    const viewport = window.visualViewport;
    let frame = 0;
    function update() {
      if (!field || !element) return;
      setPosition(placement(field, selection, element, commenting, marker));
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
    };
  }, [input, selection, commenting, marker]);

  useLayoutEffect(() => {
    if (marker && positioned) panel.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [marker, positioned]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !panel.current?.contains(target) && !marker?.contains(target) && target !== input.current) onDismiss();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [input, marker, onDismiss]);

  function cancel() {
    onDismiss();
    if (marker?.isConnected) {
      marker.focus({ preventScroll: true });
      return;
    }
    const field = input.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.selectionEnd, field.selectionEnd);
  }

  return <div ref={panel} className="favorite-selection consultation-draft-quote"
    style={position ?? unplaced} role="group" aria-label={editing ? "编辑评论" : "草稿选区"}
    onBlur={(event) => {
      const next = event.relatedTarget;
      if (next && next !== input.current && next !== marker && !event.currentTarget.contains(next)) onDismiss();
    }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    }}>
    {commenting ? <QuoteCommentForm initialComment={editing?.comment ?? tutorialComment} autoFocus={!editing} onCancel={cancel}
      highlight={tutorialComment !== undefined} onAdd={(comment) => {
      onAdd(comment);
      marker?.focus({ preventScroll: true });
    }} /> :
      <button type="button" data-tutorial-highlight={tutorialComment !== undefined ? "target" : undefined}
        onPointerDown={(event) => event.preventDefault()} onClick={() => { setAddingComment(true); onCommentOpen?.(); }}>
        <Icon name="quote" size={14} />引用到对话
      </button>}
  </div>;
}
