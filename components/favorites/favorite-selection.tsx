"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { favoriteTargetPattern, type FavoriteTarget } from "@/lib/favorites";
import { Icon } from "@/components/ui/icons";

type Excerpt = { target: FavoriteTarget; text: string; x: number; y: number; below: boolean };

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
  const visible = selection.getRangeAt(0).getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const bottom = top + (viewport?.height ?? window.innerHeight);
  const left = viewport?.offsetLeft ?? 0;
  const right = left + (viewport?.width ?? window.innerWidth);
  if (visible.bottom < top || visible.top > bottom || visible.right < left || visible.left > right || !visible.width) return;
  const below = visible.top < top + 58;
  return { target: target as FavoriteTarget, text, below,
    x: Math.max(left + 76, Math.min(right - 76, visible.left + visible.width / 2)),
    y: below ? Math.min(bottom - 48, visible.bottom + 9) : visible.top - 9 };
}

export function FavoriteSelection({ onSave }: { onSave: (target: FavoriteTarget, text: string) => void }) {
  const [excerpt, setExcerpt] = useState<Excerpt>();
  function save(item: Excerpt) {
    onSave(item.target, item.text);
    window.getSelection()?.removeAllRanges();
    setExcerpt(undefined);
  }

  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setExcerpt(selectedExcerpt()), 95);
    };
    const dismiss = () => { window.clearTimeout(timer); setExcerpt(undefined); };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && selectedExcerpt()) dismiss();
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("pointerup", update);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerup", update);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, []);

  return excerpt ? createPortal(<button type="button" className="favorite-selection" data-below={excerpt.below}
    style={{ left: excerpt.x, top: excerpt.y }} onPointerDown={(event) => event.preventDefault()}
    onClick={() => save(excerpt)}><Icon name="bookmark" size={14} />收藏摘录</button>, document.body) : null;
}
