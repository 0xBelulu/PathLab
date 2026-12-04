"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { favoriteTargetPattern, type FavoriteTarget } from "@/lib/favorites";
import { messageQuoteLimit } from "@/lib/message-quotes";
import { selectionPopupPosition } from "@/lib/client/selection-popup";
import { QuoteCommentForm } from "@/components/favorites/quote-comment-form";
import { Icon } from "@/components/ui/icons";

type Excerpt = { target: FavoriteTarget; text: string; first: DOMRect; last: DOMRect;
  bounds: { top: number; right: number; bottom: number; left: number } };

function selectedExcerpt(): Excerpt | undefined {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const container = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)
    ?.closest<HTMLElement>("[data-favorite-quote]");
  const source = container(selection.anchorNode);
  if (!source || source !== container(selection.focusNode) || source.closest("[hidden], [inert]")) return;
  const target = source.dataset.favoriteQuote;
  const text = selection.toString().trim();
  if (!target || !favoriteTargetPattern.test(target) || !text) return;
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const bottom = top + (viewport?.height ?? window.innerHeight);
  const left = viewport?.offsetLeft ?? 0;
  const right = left + (viewport?.width ?? window.innerWidth);
  const lines = Array.from(selection.getRangeAt(0).getClientRects()).filter((line) =>
    line.width && line.bottom > top && line.top < bottom && line.right > left && line.left < right);
  const first = lines[0];
  const last = lines.at(-1);
  if (first && last) return { target: target as FavoriteTarget, text, first, last, bounds: { top, right, bottom, left } };
}

export function FavoriteSelection({ onSave, canQuote, onQuote, canConsult, onConsult }: {
  onSave?: (target: FavoriteTarget, text: string) => void;
  canQuote?: (target: FavoriteTarget) => boolean;
  onQuote?: (target: FavoriteTarget, text: string, comment?: string) => void;
  canConsult?: (target: FavoriteTarget) => boolean;
  onConsult?: (target: FavoriteTarget, text: string, comment?: string) => void;
}) {
  const [excerpt, setExcerpt] = useState<Excerpt>();
  const [commenting, setCommenting] = useState<"quote" | "consult">();
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const panel = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (excerpt && panel.current) setPosition(selectionPopupPosition(excerpt.first, excerpt.last, excerpt.bounds, panel.current));
  }, [excerpt, commenting]);

  function dismiss() {
    setCommenting(undefined);
    setExcerpt(undefined);
  }

  function cancel() {
    previousFocus.current?.focus({ preventScroll: true });
    window.getSelection()?.removeAllRanges();
    dismiss();
  }

  function finish(action: () => void) {
    window.getSelection()?.removeAllRanges();
    dismiss();
    action();
  }

  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      if (commenting || panel.current?.contains(document.activeElement)) return;
      timer = window.setTimeout(() => {
        if (!panel.current?.contains(document.activeElement)) setExcerpt(selectedExcerpt());
      }, 95);
    };
    const outside = (event: PointerEvent) => {
      if (commenting && event.target instanceof Node && !panel.current?.contains(event.target)) dismiss();
    };
    const key = (event: KeyboardEvent) => {
      if (!panel.current || event.isComposing) return;
      const focused = panel.current.contains(document.activeElement);
      if (event.key === "Escape" && !commenting && (focused || selectedExcerpt())) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      } else if (event.key === "Tab" && !event.shiftKey && !focused && selectedExcerpt()) {
        const button = panel.current.querySelector<HTMLButtonElement>("button:not(:disabled)");
        if (!button) return;
        event.preventDefault();
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        button.focus({ preventScroll: true });
      }
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("pointerup", update);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key, true);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerup", update);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [commenting]);

  const quotable = excerpt && onQuote && canQuote?.(excerpt.target);
  const consultable = excerpt && onConsult && canConsult?.(excerpt.target);
  if (!excerpt || (!onSave && !quotable && !consultable)) return null;
  const overLimit = excerpt.text.length > messageQuoteLimit;
  const startComment = (mode: "quote" | "consult") => {
    if (!panel.current?.contains(document.activeElement)) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    setCommenting(mode);
  };
  return createPortal(<div ref={panel} className="favorite-selection" role="group" aria-label="选中文字"
    style={{ ...position, visibility: position ? undefined : "hidden" }}
    onBlur={(event) => {
      if (!commenting && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) dismiss();
    }}>
    {commenting ? <QuoteCommentForm onCancel={cancel}
      onAdd={(comment) => finish(() => {
        if (commenting === "consult") onConsult?.(excerpt.target, excerpt.text, comment);
        else onQuote?.(excerpt.target, excerpt.text, comment);
      })} /> : <>
      {onSave && <button type="button" onPointerDown={(event) => event.preventDefault()}
        onClick={() => finish(() => onSave(excerpt.target, excerpt.text))}><Icon name="bookmark" size={14} />收藏摘录</button>}
      {quotable && <button type="button" onPointerDown={(event) => event.preventDefault()}
        disabled={overLimit} title={overLimit ? `一次最多引用 ${messageQuoteLimit} 字` : undefined}
        onClick={() => startComment("quote")}><Icon name="quote" size={14} />引用到对话</button>}
      {consultable && <button type="button" onPointerDown={(event) => event.preventDefault()}
        disabled={overLimit} title={overLimit ? `一次最多引用 ${messageQuoteLimit} 字` : undefined}
        onClick={() => startComment("consult")}><Icon name="edit" size={14} />引用写信</button>}
    </>}
  </div>, document.body);
}
