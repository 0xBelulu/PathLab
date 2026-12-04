"use client";

import type { CSSProperties } from "react";
import { Icon } from "@/components/ui/icons";
import { SyncNotice } from "@/components/ui/sync-notice";
import type { ConsultationSummary } from "@/lib/consultation";

const letterDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });

/** 展示当前账号发起过对话或写过草稿的作者列表，点击直接续写。 */
export function LettersPanel({ items, loading, error, connected, onOpen, onSync }: {
  items: ConsultationSummary[];
  loading: boolean;
  error: string;
  connected: boolean;
  onOpen: (item: ConsultationSummary) => void;
  onSync?: () => void;
}) {
  return <div className="revisit-letters">
    <div className="revisit-toolbar">
      {items.length > 0 && <p>{items.length} 位作者</p>}
    </div>
    <div className="favorites-body">
      {items.length === 0 ? <div className="favorites-empty" data-category="letter" role="status">
        <span className="favorite-entry-icon"><Icon name="edit" size={16} /></span>
        <p>{loading ? "正在打开写信记录…" : !connected ? "联网后可查看写过的信。" : "在人物经历页点「写消息给作者」，写过的信会集中留在这里。"}</p>
      </div> : <ul className="favorites-list" data-category="letter" aria-label="我写过的信">
        {items.map((item, index) => {
          const time = new Date(item.submittedAt);
          return <li key={JSON.stringify([item.target.conversationId, item.target.branchId, item.target.cardId])}
            style={{ "--favorite-index": Math.min(index, 5) } as CSSProperties}>
            <button type="button" className="favorite-entry letter-archive-entry" aria-haspopup="dialog" onClick={() => onOpen(item)}>
              <span className="favorite-entry-icon">
                <img src={item.portrait} alt="" width={40} height={40} />
              </span>
              <span className="favorite-entry-text">
                <span className="letter-archive-head">
                  <span className="favorite-entry-title">{item.personName}</span>
                  <span className="letter-archive-recipient">致 {item.author}</span>
                </span>
                {item.draftPreview && <span className="letter-archive-draft">{item.draftPreview}</span>}
                <span className="favorite-entry-source">{item.exploration} · {item.experienceTitle} · {item.turnCount} 轮</span>
              </span>
              <span className="favorite-entry-meta">
                <time dateTime={time.toISOString()}>{letterDate.format(time)}</time>
                <Icon name="chevron" size={14} className="favorite-entry-chevron" />
              </span>
            </button>
          </li>;
        })}
      </ul>}
    </div>
    <SyncNotice message={error} onRetry={onSync} />
  </div>;
}
