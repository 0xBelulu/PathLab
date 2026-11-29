"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import type { NotebookArrival } from "@/lib/client/notebook-source";
import type { NotebookBook, NotebookEntry, NotebookPoint, PlacedNotebookEntry } from "@/lib/notebook";
import { NotebookCollage } from "./notebook-collage";
import { NotebookBookMenu, NotebookLibrary } from "./notebook-library";

export function NotebookPanel({ accountId, books, activeBook, entries, entriesByBook, compact, picking = false, loading, pending, error, canPick, ephemeral,
  closeRef, moveHandle, arrival, onArrived, onClose, onExpand, onPick, onOpen, onRemove, onMove, onSync, onSelectBook, onCreateBook,
  onRenameBook, onDeleteBook }: {
  accountId: string; books: NotebookBook[]; activeBook?: NotebookBook; entriesByBook: ReadonlyMap<string, NotebookEntry[]>;
  entries: PlacedNotebookEntry[]; compact: boolean; picking?: boolean; loading: boolean; pending: number; error: string;
  canPick?: boolean; ephemeral?: boolean; closeRef?: Ref<HTMLButtonElement>; arrival?: NotebookArrival; onArrived?: (id: string) => void;
  moveHandle?: ReactNode;
  onClose: () => void; onExpand?: () => void; onPick?: () => void; onOpen: (entry: NotebookEntry) => void;
  onRemove: (id: string) => void; onSync?: () => void;
  onMove: (book: string, id: string, point: NotebookPoint) => Promise<void>;
  onSelectBook: (id: string) => void; onCreateBook: (title: string) => Promise<void>;
  onRenameBook: (id: string, title: string) => Promise<void>; onDeleteBook: (id: string) => Promise<void>;
}) {
  const [arrangingBook, setArrangingBook] = useState<string>();
  const [reveal, setReveal] = useState<"pending" | "playing">(() => compact ? "playing" : "pending");
  const prevBookId = useRef(activeBook?.id);
  const [titleTurn, setTitleTurn] = useState(0);
  const arranging = !picking && activeBook !== undefined && arrangingBook === activeBook.id;

  // 整页手记等首帧排版完成后再播放开场动效，浮窗由外框自己控制落定。
  useEffect(() => {
    if (compact) return;
    if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setReveal("playing");
      return;
    }
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setReveal("playing"));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [compact]);

  useEffect(() => {
    if (compact || !activeBook?.id) return;
    if (prevBookId.current && prevBookId.current !== activeBook.id) {
      setTitleTurn((count) => count + 1);
    }
    prevBookId.current = activeBook.id;
  }, [activeBook?.id, compact]);

  function selectBook(id: string) {
    if (id !== activeBook?.id) setArrangingBook(undefined);
    onSelectBook(id);
  }

  return <section id={compact ? "notebook-preview" : "notebook-page"} className="notebook-panel"
    data-compact={compact} data-picking={picking || undefined} data-reveal={!compact ? reveal : undefined}
    aria-labelledby="notebook-heading"
    onKeyDown={(event) => {
      if (event.key === "Escape" && arranging) {
        event.stopPropagation();
        setArrangingBook(undefined);
      }
    }}>
    {!compact && <NotebookLibrary books={books} activeId={activeBook?.id} entriesByBook={entriesByBook} loading={loading}
      onSelect={selectBook} onCreate={onCreateBook} onRename={onRenameBook} onDelete={onDeleteBook} />}
    <div className="notebook-reading">
      <header className="notebook-heading">
        <div className="notebook-heading-title">{moveHandle}
          {compact
            ? <NotebookBookMenu books={books} activeBook={activeBook} entriesByBook={entriesByBook}
              loading={loading} picking={picking} onSelect={selectBook} onCreate={async (title) => {
                setArrangingBook(undefined);
                await onCreateBook(title);
              }} />
            : <h1 id="notebook-heading"><Icon name="notebook" size={26} />
              <span key={titleTurn} data-book-turn={titleTurn > 0 ? "true" : undefined}>{activeBook?.title ?? "手记"}</span>
            </h1>}
        </div>
        <div className="notebook-heading-actions">
          {canPick && !arranging && <button type="button" className="paper-action notebook-pick" aria-pressed={picking}
            aria-label={picking ? "完成选卡" : "从画布选卡"} title={picking ? "完成选卡" : "从画布选卡"} onClick={onPick}>
            <Icon name={picking ? "check" : "plus"} size={14} />{picking ? "完成" : compact ? "选卡" : "从画布选卡"}
          </button>}
          {!picking && <button type="button" className="paper-action notebook-arrange" aria-pressed={arranging}
            aria-label={arranging ? "完成编排" : "编排"} title={arranging ? "完成编排" : "显示对齐网格并集中摆放"}
            onClick={() => setArrangingBook(arranging ? undefined : activeBook?.id)}>
            <Icon name={arranging ? "check" : "edit"} size={14} />
            <span className="notebook-arrange-label">{arranging ? "完成" : "编排"}</span>
          </button>}
          {onExpand && !picking && <span className="notebook-heading-divider" aria-hidden="true" />}
          {onExpand && !picking && <button type="button" className="icon-button" aria-label="展开手记" title="展开手记" onClick={onExpand}>
            <Icon name="external" size={16} />
          </button>}
          <button type="button" ref={closeRef} className="icon-button" aria-label={compact ? "收起手记" : "返回工作台"}
            title={compact ? "收起手记" : "返回工作台"} onClick={onClose}><Icon name="close" size={17} /></button>
        </div>
      </header>
      {picking && activeBook && <p className="notebook-pick-hint" role="status">点选卡片，收进「{activeBook.title}」</p>}
      <div className="notebook-list-wrap" data-has-pieces={entries.length > 0 || undefined}>
        {error && <p className="notebook-status" data-error role="status">{error}{onSync && <button type="button" className="text-button" onClick={onSync}>重试</button>}</p>}
        {!error && pending > 0 && <p className="notebook-status" role="status">{pending} 条改动待同步</p>}
        {entries.length === 0 && <p className="notebook-empty" role="status">{loading ? "正在打开手记…" : activeBook
          ? "画布上的卡片、读到的一句话，都能收进手记。" : "还没有手记。新建一本，就可以开始收录。"}</p>}
        {activeBook && <NotebookCollage key={activeBook.id} entries={entries} loading={loading} arranging={arranging} picking={picking} baseScale={compact ? 1 : 1.45}
          cameraKey={ephemeral ? undefined : `pathlab:notebook-paper:${accountId}:${activeBook.id}:${compact ? "window" : "page"}`}
          arrival={arrival} onArrived={onArrived} onMove={(id, point) => onMove(activeBook.id, id, point)}
          onOpen={onOpen} onRemove={onRemove} />}
      </div>
    </div>
  </section>;
}
