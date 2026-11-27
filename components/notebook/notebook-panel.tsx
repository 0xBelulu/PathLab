"use client";

import { useRef, useState, type ReactNode, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import type { NotebookArrival } from "@/lib/client/notebook-source";
import type { NotebookBook, NotebookEntry, NotebookPoint, PlacedNotebookEntry } from "@/lib/notebook";
import { NotebookCollage } from "./notebook-collage";
import { NotebookLibrary, NotebookNameForm, NotebookTabs } from "./notebook-library";

export function NotebookPanel({ accountId, books, activeBook, entries, entriesByBook, compact, picking = false, loading, pending, error, canPick,
  closeRef, moveHandle, arrival, onArrived, onClose, onExpand, onPick, onOpen, onRemove, onMove, onSync, onSelectBook, onCreateBook,
  onRenameBook, onDeleteBook }: {
  accountId: string; books: NotebookBook[]; activeBook?: NotebookBook; entriesByBook: ReadonlyMap<string, NotebookEntry[]>;
  entries: PlacedNotebookEntry[]; compact: boolean; picking?: boolean; loading: boolean; pending: number; error: string;
  canPick?: boolean; closeRef?: Ref<HTMLButtonElement>; arrival?: NotebookArrival; onArrived?: (id: string) => void;
  moveHandle?: ReactNode;
  onClose: () => void; onExpand?: () => void; onPick?: () => void; onOpen: (entry: NotebookEntry) => void;
  onRemove: (id: string) => void; onSync?: () => void;
  onMove: (book: string, id: string, point: NotebookPoint) => Promise<void>;
  onSelectBook: (id: string) => void; onCreateBook: (title: string) => Promise<void>;
  onRenameBook: (id: string, title: string) => Promise<void>; onDeleteBook: (id: string) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [arrangingBook, setArrangingBook] = useState<string>();
  const arranging = !picking && activeBook !== undefined && arrangingBook === activeBook.id;
  const bookTabs = useRef<HTMLDivElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  function closeCreation(saved: boolean) {
    setCreating(false);
    if (saved) setArrangingBook(undefined);
    requestAnimationFrame(() => {
      if (saved) (bookTabs.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? newButton.current)?.focus();
      else newButton.current?.focus();
    });
  }
  function selectBook(id: string) {
    if (id !== activeBook?.id) setArrangingBook(undefined);
    onSelectBook(id);
  }

  return <section id={compact ? "notebook-preview" : "notebook-page"} className="notebook-panel"
    data-compact={compact} data-picking={picking || undefined} aria-labelledby="notebook-heading"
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
          <h1 id="notebook-heading"><Icon name="notebook" size={compact ? 18 : 26} /><span>{compact ? "手记" : activeBook?.title ?? "手记"}</span></h1>
        </div>
        <div className="notebook-heading-actions">
          {canPick && !creating && !arranging && <button type="button" className="paper-action notebook-pick" aria-pressed={picking}
            aria-label={picking ? "完成选卡" : "从画布选卡"} title={picking ? "完成选卡" : "从画布选卡"} onClick={onPick}>
            <Icon name={picking ? "check" : "plus"} size={14} />{picking ? "完成" : compact ? "选卡" : "从画布选卡"}
          </button>}
          {!picking && !creating && <button type="button" className="paper-action notebook-arrange" aria-pressed={arranging}
            aria-label={arranging ? "完成编排" : "编排"} title={arranging ? "完成编排" : "拖动和摆放摘录"}
            onClick={() => setArrangingBook(arranging ? undefined : activeBook?.id)}>
            <Icon name={arranging ? "check" : "edit"} size={14} />
            <span className="notebook-arrange-label">{arranging ? "完成" : "编排"}</span>
          </button>}
          {onExpand && !picking && !creating && <span className="notebook-heading-divider" aria-hidden="true" />}
          {onExpand && !picking && <button type="button" className="icon-button" aria-label="展开手记" title="展开手记" onClick={onExpand}>
            <Icon name="external" size={16} />
          </button>}
          <button type="button" ref={closeRef} className="icon-button" aria-label={compact ? "收起手记" : "返回工作台"}
            title={compact ? "收起手记" : "返回工作台"} onClick={onClose}><Icon name="close" size={17} /></button>
        </div>
      </header>
      {picking && activeBook && <p className="notebook-pick-hint" role="status">点选卡片，收进「{activeBook.title}」</p>}
      {compact && !picking && (creating
        ? <NotebookNameForm onCancel={() => closeCreation(false)} onSave={async (title) => { await onCreateBook(title); closeCreation(true); }} />
        : <div className="notebook-book-tabs">
          <NotebookTabs books={books} activeId={activeBook?.id} loading={loading} listRef={bookTabs} onSelect={selectBook} />
          <button ref={newButton} type="button" className="paper-action" aria-label="新建手记" disabled={loading} onClick={() => setCreating(true)}>
            <Icon name="plus" size={14} />新建
          </button>
        </div>)}
      <div className="notebook-list-wrap" data-has-pieces={entries.length > 0 || undefined}>
        {error && <p className="notebook-status" data-error role="status">{error}{onSync && <button type="button" className="text-button" onClick={onSync}>重试</button>}</p>}
        {!error && pending > 0 && <p className="notebook-status" role="status">{pending} 条改动待同步</p>}
        {entries.length === 0 && <p className="notebook-empty" role="status">{loading ? "正在打开手记…" : activeBook
          ? "画布上的卡片、读到的一句话，都能收进手记。" : "还没有手记。新建一本，就可以开始收录。"}</p>}
        {activeBook && <NotebookCollage key={activeBook.id} entries={entries} arranging={arranging} picking={picking} baseScale={compact ? 1 : 1.45}
          cameraKey={`pathlab:notebook-paper:${accountId}:${activeBook.id}:${compact ? "window" : "page"}`}
          arrival={arrival} onArrived={onArrived} onMove={(id, point) => onMove(activeBook.id, id, point)}
          onOpen={onOpen} onRemove={onRemove} />}
      </div>
    </div>
  </section>;
}
