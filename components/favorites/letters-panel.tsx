"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { StudioSectionHeader } from "@/components/favorites/studio-section-header";
import { Icon } from "@/components/ui/icons";
import { SyncNotice } from "@/components/ui/sync-notice";
import { copyText } from "@/lib/client/clipboard";
import type { ConsultationSummary } from "@/lib/consultation";
import { personSnapshotAvatar } from "@/lib/person-avatars";
import { revisitPersonTones } from "@/lib/revisit";

const letterDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });

/** 展示当前账号发起过对话或写过草稿的作者列表，采用等厚票根并支持直接复制草稿或看原文。 */
export function LettersPanel({ items, loading, error, connected, onOpen, onSync }: {
  items: ConsultationSummary[];
  loading: boolean;
  error: string;
  connected: boolean;
  onOpen: (item: ConsultationSummary) => void;
  onSync?: () => void;
}) {
  const [doneKey, setDoneKey] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const doneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tones = useMemo(
    () => revisitPersonTones(items.map(({ target }) => ({ visit: { conversationId: target.conversationId, personKey: target.cardId } }))),
    [items],
  );

  useEffect(() => () => clearTimeout(doneTimer.current), []);

  async function copyDraft(key: string, text: string) {
    if (await copyText(text)) {
      setCopyNotice("");
      setDoneKey(key);
      clearTimeout(doneTimer.current);
      doneTimer.current = setTimeout(() => {
        setDoneKey((current) => (current === key ? "" : current));
      }, 1600);
    } else {
      setCopyNotice("未能写入剪贴板，请点开写信窗后使用「复制草稿」。");
    }
  }

  const lettersSubtitle = loading && items.length === 0
    ? "正在打开写信记录…"
    : items.length > 0
      ? `向作者请教的对话与草稿 · ${items.length} 封信稿`
      : "从人物经历页向作者请教后，对话与草稿会留在这里";

  return <div className="revisit-letters">
    <StudioSectionHeader kicker="03 · 档案" title="我的信稿" subtitle={lettersSubtitle} />
    {copyNotice && <p className="favorite-status" role="status">{copyNotice}</p>}
    <div className="favorites-body">
      {items.length === 0 ? <div className="favorites-empty" data-category="letter" role="status">
        <span className="favorite-entry-icon"><Icon name="edit" size={16} /></span>
        <p>{loading ? "正在打开写信记录…" : !connected ? "联网后可查看写过的信。" : "在人物经历页点「写消息给作者」，写过的信会集中留在这里。"}</p>
      </div> : <ul className="favorites-list is-letters" aria-label="我的信稿">
        {items.map((item, index) => {
          const time = new Date(item.submittedAt);
          const itemKey = JSON.stringify([item.target.conversationId, item.target.branchId, item.target.cardId]);
          const tone = tones.get(`${item.target.conversationId}\0${item.target.cardId}`) ?? "mist";
          const draft = item.latestDraft || item.draftPreview;
          const isDone = doneKey === itemKey;
          const recipient = item.author.trim() === item.personName.trim() ? "致作者" : `致 ${item.author}`;
          const subtitle = [item.exploration, `${item.turnCount} 轮`, item.draftPreview || "暂未生成草稿"].join(" · ");
          return <li key={itemKey} style={{ "--favorite-index": Math.min(index, 6) } as CSSProperties}>
            <div className="favorite-ticket paper-tone is-letter" data-paper={tone}>
              <button type="button" className="favorite-entry-main" aria-haspopup="dialog" onClick={() => onOpen(item)}>
                <span className="favorite-entry-icon">
                  <Image src={personSnapshotAvatar(item.portrait, item.target.conversationId, item.target.cardId)}
                    unoptimized loading="eager" alt="" width={40} height={40} />
                </span>
                <span className="favorite-entry-text">
                  <span className="letter-ticket-title-row">
                    <span className="favorite-entry-title">{item.personName}</span>
                    <span className="letter-ticket-recipient">{recipient}</span>
                  </span>
                  <span className="favorite-entry-source">{subtitle}</span>
                </span>
              </button>
              <span className="favorite-entry-meta">
                <time dateTime={time.toISOString()}>{letterDate.format(time)}</time>
                <Icon name="chevron" size={14} className="favorite-entry-chevron" />
              </span>
              <div className="favorite-entry-dock">
                {draft ? <button type="button" className="favorite-entry-action"
                  data-done={isDone || undefined}
                  aria-label={`复制写给 ${item.author} 的草稿`}
                  onClick={() => { void copyDraft(itemKey, draft); }}>
                  <Icon name={isDone ? "check" : "copy"} size={15} />
                  <span>{isDone ? "已复制" : "复制"}</span>
                </button> : <a className="favorite-entry-action" href={item.sourceUrl} target="_blank" rel="noreferrer"
                  aria-label={`查看 ${item.author} 的知乎原文`}>
                  <Icon name="external" size={15} />
                  <span>原文</span>
                </a>}
              </div>
            </div>
          </li>;
        })}
      </ul>}
    </div>
    <SyncNotice message={error} onRetry={onSync} />
  </div>;
}
