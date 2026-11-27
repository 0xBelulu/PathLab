"use client";

import { useRef, useState, type CSSProperties, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import { notebookTitleLimit, type NotebookBook, type NotebookEntry } from "@/lib/notebook";

export function NotebookNameForm({ initial, onCancel, onSave }: {
  initial?: string; onCancel: () => void; onSave: (title: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial ?? "");
  const [saving, setSaving] = useState(false);
  return <form className="notebook-books notebook-name-form" onSubmit={async (event) => {
    event.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    try { await onSave(title); } finally { setSaving(false); }
  }} onKeyDown={(event) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    if (!saving) onCancel();
  }}>
    <input aria-label="手记名称" placeholder="手记名称" value={title} onChange={(event) => setTitle(event.target.value)}
      maxLength={notebookTitleLimit} disabled={saving} autoFocus onFocus={(event) => { if (initial !== undefined) event.currentTarget.select(); }} />
    <button type="submit" className="paper-action" disabled={saving || !title.trim()}>{initial === undefined ? "创建" : "保存"}</button>
    <button type="button" className="icon-button" aria-label="取消" title="取消" disabled={saving} onClick={onCancel}>
      <Icon name="close" size={16} />
    </button>
  </form>;
}

export function NotebookTabs({ books, activeId, loading, listRef, onSelect }: {
  books: NotebookBook[]; activeId?: string; loading: boolean;
  listRef?: Ref<HTMLDivElement>; onSelect: (id: string) => void;
}) {
  return <div className="notebook-tab-scroll" role="group" aria-label="切换手记" ref={listRef}>
    {books.map((book, index) => <button key={book.id} type="button" className="notebook-book-tab"
      aria-pressed={book.id === activeId} title={book.title} disabled={loading}
      style={{ "--tab-index": index } as CSSProperties} onClick={() => onSelect(book.id)}>
      <span>{book.title}</span>
    </button>)}
  </div>;
}

type BookEdit = { action: "create" } | { action: "rename" | "delete"; id: string };

export function NotebookLibrary({ books, activeId, entriesByBook, loading, onSelect, onCreate, onRename, onDelete }: {
  books: NotebookBook[]; activeId?: string; entriesByBook: ReadonlyMap<string, NotebookEntry[]>; loading: boolean;
  onSelect: (id: string) => void; onCreate: (title: string) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>; onDelete: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<BookEdit>();
  const [deleting, setDeleting] = useState(false);
  const trigger = useRef<{ edit: BookEdit; button: HTMLButtonElement } | undefined>(undefined);
  const newBook = useRef<HTMLButtonElement>(null);

  function begin(edit: BookEdit, button: HTMLButtonElement) {
    trigger.current = { edit, button };
    setEditing(edit);
  }

  function dismiss() {
    const origin = trigger.current;
    if (!origin || origin.edit !== editing) return;
    trigger.current = undefined;
    setEditing(undefined);
    requestAnimationFrame(() => {
      if (!trigger.current) (origin.button.isConnected ? origin.button : newBook.current)?.focus();
    });
  }

  return <aside className="notebook-library" aria-labelledby="notebook-library-heading">
    <div className="notebook-library-header">
      <h2 id="notebook-library-heading">手记列表</h2>
      <button ref={newBook} type="button" className="paper-action" aria-label="新建手记" aria-expanded={editing?.action === "create"}
        disabled={loading || deleting} onClick={(event) => begin({ action: "create" }, event.currentTarget)}>
        <Icon name="plus" size={14} />新建
      </button>
    </div>
    {editing?.action === "create" && <NotebookNameForm onCancel={dismiss} onSave={async (title) => { await onCreate(title); dismiss(); }} />}
    <ul className="notebook-book-list">
      {books.map((book) => {
        const count = entriesByBook.get(book.id)?.length ?? 0;
        const action = editing?.action !== "create" && editing?.id === book.id ? editing.action : undefined;
        return <li key={book.id} className="notebook-book" data-current={book.id === activeId || undefined}>
          <div className="notebook-book-row">
            <button type="button" className="notebook-book-open" aria-current={book.id === activeId ? "true" : undefined}
              disabled={loading} onClick={() => onSelect(book.id)}>
              <span className="notebook-book-title" title={book.title}>{book.title}</span><span className="notebook-book-count">{count} 条</span>
            </button>
            <div className="notebook-book-actions">
              <button type="button" className="icon-button" title="重命名" aria-label={`重命名「${book.title}」`} aria-expanded={action === "rename"}
                disabled={loading || deleting} onClick={(event) => begin({ action: "rename", id: book.id }, event.currentTarget)}>
                <Icon name="edit" size={15} />
              </button>
              <button type="button" className="icon-button notebook-remove" title="删除手记" aria-label={`删除「${book.title}」`} aria-expanded={action === "delete"}
                disabled={loading || deleting} onClick={(event) => begin({ action: "delete", id: book.id }, event.currentTarget)}>
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
          {action === "rename" && <NotebookNameForm initial={book.title} onCancel={dismiss}
            onSave={async (title) => { await onRename(book.id, title); dismiss(); }} />}
          {action === "delete" && <form className="notebook-delete-book" onSubmit={async (event) => {
            event.preventDefault();
            if (deleting) return;
            setDeleting(true);
            try { await onDelete(book.id); dismiss(); } finally { setDeleting(false); }
          }} onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            if (!deleting) dismiss();
          }}>
            <p>删除「{book.title}」{count > 0 ? `及其中的 ${count} 条内容` : ""}？此操作无法撤销。</p>
            <div>
              <button type="button" className="text-button" disabled={deleting} onClick={dismiss} autoFocus>取消</button>
              <button type="submit" className="destructive" disabled={deleting}>确认删除</button>
            </div>
          </form>}
        </li>;
      })}
    </ul>
  </aside>;
}
