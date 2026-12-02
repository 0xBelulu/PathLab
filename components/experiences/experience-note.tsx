"use client";

import { memo, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { SafeMarkdown } from "@/components/ui/markdown";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import type { ExperienceNote } from "@/lib/experiences";

export function noteScrollState(metrics: { scrollHeight: number; scrollTop: number; clientHeight: number }) {
  const overflows = metrics.scrollHeight > metrics.clientHeight + 1;
  const atBottom = overflows && metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <= 2;
  return { overflows, atBottom };
}

const NoteBody = memo(function NoteBody({ content, target }: { content: string; target?: string }) {
  return <div className="note-markdown" data-favorite-quote={target}>
    <SafeMarkdown text={content} tableClass="note-table" />
  </div>;
});

export function ExperienceNoteCard({ note, saved, onSave, tutorialTarget }: {
  note: ExperienceNote; saved?: boolean; onSave?: () => void; tutorialTarget?: boolean;
}) {
  const scrollId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const keepCollapsedInView = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const [atBottom, setAtBottom] = useState(false);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const content = scroll?.firstElementChild;
    if (!scroll) return;
    const sync = () => {
      if (expanded) return;
      const next = noteScrollState(scroll);
      setOverflows((prev) => (prev === next.overflows ? prev : next.overflows));
      setAtBottom((prev) => (prev === next.atBottom ? prev : next.atBottom));
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(scroll);
    if (content instanceof Element) observer.observe(content);
    let active = true;
    void document.fonts?.ready.then(() => { if (active) sync(); });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [expanded, note.content]);

  useLayoutEffect(() => {
    if (expanded || !keepCollapsedInView.current) return;
    keepCollapsedInView.current = false;
    const card = cardRef.current;
    if (!card) return;
    const workspace = card.closest(".people-workspace");
    const topEdge = workspace ? workspace.getBoundingClientRect().top : 0;
    if (card.getBoundingClientRect().top < topEdge) {
      card.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [expanded]);

  function syncBottom() {
    const scroll = scrollRef.current;
    if (!scroll || expanded || !overflows) return;
    const bottom = noteScrollState(scroll).atBottom;
    setAtBottom((prev) => (prev === bottom ? prev : bottom));
  }

  function toggle() {
    if (expanded) {
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      setAtBottom(false);
      keepCollapsedInView.current = true;
      setExpanded(false);
      return;
    }
    setExpanded(true);
  }

  return <article ref={cardRef} className="canvas-exhibit canvas-note paper-inset"
    data-expanded={expanded || undefined} data-overflows={overflows || undefined} data-tutorial-note={tutorialTarget || undefined}>
    <header className="note-head">
      <div className="note-head-main">
        <div className="note-folio">
          <span className="note-kicker">一份参考</span>
          {note.version > 1 && <span className="note-revised">已更新</span>}
        </div>
        <h2 className="note-title">{note.title}</h2>
      </div>
      {onSave && <FavoriteButton saved={Boolean(saved)} onToggle={onSave} label="收藏整理" />}
    </header>
    <div className="note-body" data-clipped={overflows && !expanded && !atBottom || undefined}>
      <div ref={scrollRef} id={scrollId} className="note-scroll" onScroll={syncBottom}>
        <NoteBody content={note.content} target={onSave ? `note:${note.id}` : undefined} />
      </div>
    </div>
    {(overflows || expanded) && <div className="note-foot">
      <button type="button" className="note-toggle" aria-expanded={expanded} aria-controls={scrollId} onClick={toggle}>
        <span>{expanded ? "收起内容" : "展开全部"}</span>
        <Icon name="chevron" size={13} className="note-toggle-icon" />
      </button>
    </div>}
  </article>;
}
