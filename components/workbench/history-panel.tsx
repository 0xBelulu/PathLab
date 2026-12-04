"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ConversationSummary } from "@/lib/probe-events";
import { Icon } from "@/components/ui/icons";
import { EmptyState, SkeletonList } from "@/components/ui/feedback";
import { SyncNotice } from "@/components/ui/sync-notice";

const timestamp = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function HistoryPanel({ items, activeId, loading, error, disabled, readOnly, notice, syncError = "", closing, onClose, onClosed, onOpen, onRename, onDelete }: {
  items: ConversationSummary[];
  activeId?: string;
  loading: boolean;
  error: string;
  disabled: boolean;
  readOnly: boolean;
  notice: string;
  syncError?: string;
  closing: boolean;
  onClose: () => void;
  onClosed: () => void;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<{ mode: "rename" | "delete"; id: string }>();
  const [title, setTitle] = useState("");
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState("");
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!editing) closeButton.current?.focus(); }, [editing]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || working || (editing.mode === "rename" && (readOnly || !title.trim()))) return;
    setWorking(true);
    setActionError("");
    try {
      if (editing.mode === "rename") await onRename(editing.id, title.trim());
      else await onDelete(editing.id);
      setEditing(undefined);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "操作失败，请稍后重试。");
    } finally {
      setWorking(false);
    }
  }

  function edit(mode: "rename" | "delete", item: ConversationSummary) {
    setEditing({ mode, id: item.id });
    setTitle(item.title);
    setActionError("");
  }

  return (
    <aside className={closing ? "history-panel paper-surface is-closing" : "history-panel paper-surface"} id="research-history" role="dialog" aria-modal="true" aria-labelledby="history-title"
      onAnimationEnd={(event) => { if (closing && event.target === event.currentTarget) onClosed(); }}>
      <div className="panel-heading">
        <div className="panel-heading-copy">
          <h2 id="history-title">管理记录</h2>
        </div>
        <button className="icon-button panel-close" type="button" aria-label="关闭记录管理" title="关闭记录管理"
          ref={closeButton} onClick={onClose}><Icon name="close" size={18} /></button>
      </div>
      <SyncNotice message={syncError} />
      <div className="history-list">
        {notice && <p className="history-notice" role="status">{notice}</p>}
        {disabled && <p className="history-notice" role="status"><span className="ink-loader" aria-hidden="true" />正在打开画布…</p>}
        {loading && <span className="visually-hidden" role="status">正在读取探索记录…</span>}
        {loading && items.length === 0 && <SkeletonList count={4} drawer />}
        {error && <p className="history-notice call-error" role="alert">{error}</p>}
        {!loading && !error && items.length === 0 && <EmptyState drawer icon={<Icon name="history" size={22} />}
          title="还没有探索记录" description={<p>从一个你最近在想的问题开始。</p>} />}
        <ul>
          {items.map((item) => <li key={item.id} className={item.id === activeId ? "history-item is-current" : "history-item"}>
            {editing?.id === item.id ? (
              <form className="history-edit" onSubmit={submit}>
                {editing.mode === "rename" ? <label>探索名称
                  <input type="text" value={title} maxLength={100} required disabled={working} autoFocus
                    onChange={(event) => setTitle(event.target.value)} />
                </label> : <p>删除「{item.title}」及其画布内容？同步删除后，公开分享也会失效。</p>}
                {actionError && <p className="call-error" role="alert">{actionError}</p>}
                <div className="history-actions">
                  <button className="secondary" type="button" disabled={working} autoFocus={editing.mode === "delete"}
                    onClick={() => setEditing(undefined)}>取消</button>
                  <button type="submit" className={editing.mode === "delete" ? "destructive" : "primary"}
                    disabled={working || (editing.mode === "rename" && (readOnly || !title.trim()))}>{editing.mode === "rename" ? "保存" : "确认删除"}</button>
                </div>
              </form>
            ) : <>
              <button className="history-select" type="button" aria-current={item.id === activeId ? "page" : undefined}
                disabled={disabled || working} onClick={() => onOpen(item.id)}>
                <strong>{item.title}</strong>
              </button>
              <div className="history-row-footer">
                <div className="history-meta">
                  <time dateTime={new Date(item.updatedAt).toISOString()}>{timestamp.format(item.updatedAt)}</time>
                  {item.status === "running" && <span className="history-state" data-status="running">探索中</span>}
                </div>
                <div className="history-actions">
                  <button className="paper-action is-quiet history-action" type="button" disabled={readOnly || disabled || working || item.status === "running"}
                    aria-label={`重命名「${item.title}」`} onClick={() => edit("rename", item)}>重命名</button>
                  <button className="paper-action is-quiet history-action" type="button" disabled={working}
                    aria-label={`删除「${item.title}」`} onClick={() => edit("delete", item)}>删除</button>
                </div>
              </div>
            </>}
          </li>)}
        </ul>
      </div>
    </aside>
  );
}
