"use client";

import type { ReactNode, Ref } from "react";
import { Icon } from "@/components/ui/icons";
import type { NotebookEntry } from "@/lib/notebook";

const date = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });

export function NotebookPanel({ entries, compact, picking, loading, pending, error, canPick, landingRef, closeRef, moveHandle,
  onClose, onExpand, onPick, onOpen, onRemove, onSync }: {
  entries: NotebookEntry[]; compact: boolean; picking?: boolean; loading: boolean; pending: number; error: string;
  canPick?: boolean; landingRef?: Ref<HTMLSpanElement>; closeRef?: Ref<HTMLButtonElement>;
  moveHandle?: ReactNode;
  onClose: () => void; onExpand?: () => void; onPick?: () => void; onOpen: (entry: NotebookEntry) => void;
  onRemove: (id: string) => void; onSync?: () => void;
}) {
  return <section id={compact ? "notebook-preview" : "notebook-page"} className="notebook-panel"
    data-compact={compact} data-picking={picking || undefined} aria-labelledby="notebook-heading">
    <header className="notebook-heading">
      <div className="notebook-heading-title">{moveHandle}<h1 id="notebook-heading"><Icon name="notebook" size={compact ? 20 : 26} />手记</h1></div>
      <div className="notebook-heading-actions">
        {canPick && <button type="button" className="paper-action notebook-pick" aria-pressed={Boolean(picking)} onClick={onPick}>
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
    {picking && <p className="notebook-pick-hint" role="status">点选要放进手记的卡片</p>}
    <div className="notebook-list-wrap">
      {error && <p className="notebook-status" role="status">{error}{onSync && <button type="button" className="text-button" onClick={onSync}>重试</button>}</p>}
      {!error && pending > 0 && <p className="notebook-status" role="status">{pending} 条改动待同步</p>}
      {entries.length === 0 && <p className="notebook-empty" role="status">{loading ? "正在打开手记…" : "画布上的卡片、读到的一句话，都能收进手记。"}</p>}
      <ol className="notebook-entries">
        {entries.map((entry) => <li key={entry.id} className="notebook-entry">
          <div className="notebook-entry-meta"><span>{entry.exploration} · {entry.kind === "quote" ? "摘录" : "卡片"}</span>
            <time dateTime={new Date(entry.createdAt).toISOString()}>{date.format(entry.createdAt)}</time></div>
          {entry.kind === "quote" ? <blockquote>{entry.text}</blockquote> : <>
            <h2>{entry.title}</h2>{entry.text && <p>{entry.text}</p>}
          </>}
          <div className="notebook-entry-actions">
            <button type="button" className="text-button" onClick={() => onOpen(entry)}>{entry.kind === "quote" ? `回到原处 · ${entry.title}` : "回到原卡"}<Icon name="arrow" size={14} /></button>
            <button type="button" className="icon-button notebook-remove" aria-label={`移除手记：${entry.title}`}
              title="移除手记" onClick={() => onRemove(entry.id)}><Icon name="trash" size={14} /></button>
          </div>
        </li>)}
      </ol>
    </div>
  </section>;
}
