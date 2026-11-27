"use client";

import { useRef, useState, type ReactNode, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import type { NotebookBook, NotebookEntry } from "@/lib/notebook";
import { NotebookLibrary, NotebookNameForm } from "./notebook-library";

const date = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });

export function NotebookPanel({ books, activeBook, entries, entriesByBook, compact, picking, loading, pending, error, canPick, landingRef, closeRef, moveHandle,
  onClose, onExpand, onPick, onOpen, onRemove, onSync, onSelectBook, onCreateBook, onRenameBook, onDeleteBook }: {
  books: NotebookBook[]; activeBook?: NotebookBook; entriesByBook: ReadonlyMap<string, NotebookEntry[]>;
  entries: NotebookEntry[]; compact: boolean; picking?: boolean; loading: boolean; pending: number; error: string;
  canPick?: boolean; landingRef?: Ref<HTMLSpanElement>; closeRef?: Ref<HTMLButtonElement>;
  moveHandle?: ReactNode;
  onClose: () => void; onExpand?: () => void; onPick?: () => void; onOpen: (entry: NotebookEntry) => void;
  onRemove: (id: string) => void; onSync?: () => void;
  onSelectBook: (id: string) => void; onCreateBook: (title: string) => Promise<void>;
  onRenameBook: (id: string, title: string) => Promise<void>; onDeleteBook: (id: string) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const bookSelect = useRef<HTMLSelectElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  function closeCreation(saved: boolean) {
    setCreating(false);
    requestAnimationFrame(() => (saved ? bookSelect.current : newButton.current)?.focus());
  }

  return <section id={compact ? "notebook-preview" : "notebook-page"} className="notebook-panel"
    data-compact={compact} data-picking={picking || undefined} aria-labelledby="notebook-heading">
    {!compact && <NotebookLibrary books={books} activeId={activeBook?.id} entriesByBook={entriesByBook} loading={loading}
      onSelect={onSelectBook} onCreate={onCreateBook} onRename={onRenameBook} onDelete={onDeleteBook} />}
    <div className="notebook-reading">
      <header className="notebook-heading">
        <div className="notebook-heading-title">{moveHandle}
          <h1 id="notebook-heading"><Icon name="notebook" size={compact ? 20 : 26} /><span>{compact ? "手记" : activeBook?.title ?? "手记"}</span></h1>
        </div>
        <div className="notebook-heading-actions">
          {canPick && !creating && <button type="button" className="paper-action notebook-pick" aria-pressed={Boolean(picking)} onClick={onPick}>
            <Icon name={picking ? "check" : "plus"} size={14} />{picking ? "完成" : "从画布选卡"}
          </button>}
          {onExpand && !picking && <button type="button" className="icon-button" aria-label="展开手记" title="展开手记" onClick={onExpand}>
            <Icon name="external" size={16} />
          </button>}
          <button type="button" ref={closeRef} className="icon-button" aria-label={compact ? "收起手记" : "返回工作台"}
            title={compact ? "收起手记" : "返回工作台"} onClick={onClose}><Icon name="close" size={17} /></button>
        </div>
        <span className="notebook-landing" ref={landingRef} aria-hidden="true" />
      </header>
      {picking && activeBook && <p className="notebook-pick-hint" role="status">点选卡片，收进「{activeBook.title}」</p>}
      {compact && !picking && (creating
        ? <NotebookNameForm onCancel={() => closeCreation(false)} onSave={async (title) => { await onCreateBook(title); closeCreation(true); }} />
        : <div className="notebook-books">
          {activeBook && <select ref={bookSelect} aria-label="切换手记" value={activeBook.id} disabled={loading}
            onChange={(event) => onSelectBook(event.target.value)}>
            {books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
          </select>}
          <button ref={newButton} type="button" className="paper-action" aria-label="新建手记" disabled={loading} onClick={() => setCreating(true)}>
            <Icon name="plus" size={14} />新建
          </button>
        </div>)}
      <div className="notebook-list-wrap" key={activeBook?.id}>
        {error && <p className="notebook-status" role="status">{error}{onSync && <button type="button" className="text-button" onClick={onSync}>重试</button>}</p>}
        {!error && pending > 0 && <p className="notebook-status" role="status">{pending} 条改动待同步</p>}
        {entries.length === 0 && <p className="notebook-empty" role="status">{loading ? "正在打开手记…" : activeBook
          ? "画布上的卡片、读到的一句话，都能收进手记。" : "还没有手记。新建一本，就可以开始收录。"}</p>}
        <ol className="notebook-entries">
          {entries.map((entry) => <li key={entry.id} className="notebook-entry">
            <div className="notebook-entry-meta"><span>{entry.exploration} · {entry.kind === "quote" ? "摘录" : "卡片"}</span>
              <time dateTime={new Date(entry.createdAt).toISOString()}>{date.format(entry.createdAt)}</time></div>
            {entry.kind === "quote" ? <blockquote>{entry.text}</blockquote> : <>
              <h2>{entry.title}</h2>{entry.text && <p>{entry.text}</p>}
            </>}
            <div className="notebook-entry-actions">
              <button type="button" className="text-button" onClick={() => onOpen(entry)}>{entry.kind === "quote" ? `回到原处 · ${entry.title}` : "回到原卡"}<Icon name="arrow" size={14} /></button>
              <button type="button" className="icon-button notebook-remove" aria-label={`移除条目：${entry.title}`}
                title="移除条目" onClick={() => onRemove(entry.id)}><Icon name="trash" size={14} /></button>
            </div>
          </li>)}
        </ol>
      </div>
    </div>
  </section>;
}
