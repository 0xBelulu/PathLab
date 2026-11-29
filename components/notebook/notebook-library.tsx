"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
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

export function NotebookBookMenu({ books, activeBook, entriesByBook, loading, picking, onSelect, onCreate }: {
  books: NotebookBook[];
  activeBook?: NotebookBook;
  entriesByBook: ReadonlyMap<string, NotebookEntry[]>;
  loading: boolean;
  picking?: boolean;
  onSelect: (id: string) => void;
  onCreate: (title: string) => Promise<void>;
}) {
  const menuId = useId();
  const switcherRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const activeTitle = activeBook?.title ?? "手记";

  useEffect(() => {
    if (picking) {
      setOpen(false);
      setCreating(false);
    }
  }, [picking]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !switcherRef.current?.contains(event.target)) {
        setOpen(false);
        setCreating(false);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return <div className="notebook-book-switcher" ref={switcherRef} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
      setCreating(false);
    }
  }} onKeyDown={(event) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    setCreating(false);
    setOpen(false);
    triggerRef.current?.focus();
  }}>
    <h1 id="notebook-heading">
      <button ref={triggerRef} type="button" className="notebook-book-trigger"
        aria-expanded={!picking && open} aria-haspopup="menu" aria-controls={menuId}
        disabled={loading || picking} title={activeTitle}
        onClick={() => {
          if (picking) return;
          setCreating(false);
          setOpen((was) => !was);
        }}>
        <Icon name="notebook" size={16} />
        <span className="notebook-book-current">{activeTitle}</span>
        {!picking && <Icon name="chevron" size={12} className="notebook-book-chevron" />}
      </button>
    </h1>
    <div id={menuId} className="notebook-book-menu" hidden={!open || picking}>
      {books.length > 0 && <ul className="notebook-book-menu-list" role="menu" aria-label="切换手记">
        {books.map((book) => {
          const count = entriesByBook.get(book.id)?.length ?? 0;
          const current = book.id === activeBook?.id;
          return <li key={book.id} role="none">
            <button type="button" role="menuitemradio" aria-checked={current}
              className="notebook-book-option" data-current={current || undefined}
              disabled={loading} onClick={() => {
                onSelect(book.id);
                setCreating(false);
                setOpen(false);
                triggerRef.current?.focus();
              }}>
              <span className="notebook-book-option-check" aria-hidden="true">
                {current && <Icon name="check" size={13} />}
              </span>
              <span className="notebook-book-option-title" title={book.title}>{book.title}</span>
              <span className="notebook-book-option-count">{count}</span>
            </button>
          </li>;
        })}
      </ul>}
      <div className="notebook-book-menu-footer">
        {creating
          ? <NotebookNameForm onCancel={() => {
            setCreating(false);
            requestAnimationFrame(() => createButtonRef.current?.focus());
          }} onSave={async (title) => {
            await onCreate(title);
            setCreating(false);
            setOpen(false);
            requestAnimationFrame(() => triggerRef.current?.focus());
          }} />
          : <button ref={createButtonRef} type="button" className="notebook-book-create"
            disabled={loading} onClick={() => setCreating(true)}>
            <Icon name="plus" size={14} />新建手记
          </button>}
      </div>
    </div>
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
      {books.map((book, index) => {
        const count = entriesByBook.get(book.id)?.length ?? 0;
        const action = editing?.action !== "create" && editing?.id === book.id ? editing.action : undefined;
        return <li key={book.id} className="notebook-book" data-current={book.id === activeId || undefined}
          style={{ "--book-index": Math.min(index, 7) } as CSSProperties}>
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
