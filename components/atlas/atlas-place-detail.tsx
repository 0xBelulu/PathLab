import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { questionCardTitle } from "@/lib/canvas-interactions";
import { newExplorationTitle, type ExperienceBlockRef, type ExperienceCollection } from "@/lib/experiences";
import type { ConversationPreview, ConversationSummary } from "@/lib/probe-events";
import { Icon } from "@/components/ui/icons";
import { localConversation } from "@/lib/client/local-history";
import { ApiRequestError } from "@/lib/client/client-api";

const updatedTime = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit",
});

function previewCards(collection: ExperienceCollection) {
  const cards = new Map<ExperienceBlockRef, { kind: string; title: string }>();
  for (const item of collection.questions ?? []) cards.set(`question:${item.id}`, { kind: "问题", title: questionCardTitle(item) });
  for (const item of collection.groups) cards.set(`path:${item.id}`, { kind: "经历", title: item.title });
  for (const item of collection.experiments ?? []) cards.set(`experiment:${item.id}`, { kind: "实验", title: item.title });
  for (const item of collection.thoughts ?? []) cards.set(`thought:${item.id}`, { kind: "想法", title: item.title });
  for (const item of collection.notes ?? []) cards.set(`note:${item.id}`, { kind: "参考文档", title: item.title });
  for (const item of collection.continuations ?? []) cards.set(`continuation:${item.id}`, { kind: "继续邀请", title: item.invitation });
  const order = (collection.order ?? []).filter((entry): entry is ExperienceBlockRef => typeof entry === "string");
  const preview = [];
  for (const ref of new Set([...order, ...cards.keys()])) {
    const item = cards.get(ref);
    if (!item?.title) continue;
    preview.push({ ref, ...item });
    if (preview.length === 2) break;
  }
  return preview;
}

export type InlineDetailRename = {
  draft: string;
  error: string;
  onChange: (draft: string) => void;
  onCancel: () => void;
};

export function AtlasPlaceDetail({
  panelId, item, question, accountId, offline, opening, renaming, renameBusy, renameReady, ephemeral,
  folderContext, inlineRename,
  onLoad, onOpen, onShare, onStartRename, onFinishRename, onDelete,
}: {
  panelId: string;
  item: ConversationSummary;
  question: string;
  accountId: string;
  offline: boolean;
  opening: boolean;
  renaming: boolean;
  renameBusy: boolean;
  renameReady: boolean;
  folderContext?: { title: string; onBack: () => void; highlighted?: boolean };
  inlineRename?: InlineDetailRename;
  onLoad: (id: string) => Promise<ConversationPreview>;
  onOpen: (id: string) => void;
  onShare?: (id: string) => void;
  ephemeral?: boolean;
  onStartRename: () => void;
  onFinishRename: () => void;
  onDelete?: (id: string) => Promise<void>;
}) {
  const { id, revision, title, updatedAt, status } = item;
  const customTitle = title && title !== newExplorationTitle ? title : "";
  const [detail, setDetail] = useState<ConversationPreview>();
  const [loading, setLoading] = useState(true);
  const [loadNotice, setLoadNotice] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [working, setWorking] = useState(false);
  const [editError, setEditError] = useState("");
  const openButton = useRef<HTMLButtonElement>(null);
  const showDetails = useEffectEvent(onLoad);

  useEffect(() => {
    let closed = false;
    setLoading(true);
    setLoadNotice("");
    void (async () => {
      const cached = ephemeral ? undefined : await localConversation(accountId, id).catch(() => undefined);
      if (closed) return;
      if (cached) setDetail((current) => !current || current.revision <= cached.revision
        ? { revision: cached.revision, experiences: cached.experiences, turnCount: cached.turns.length } : current);
      if (offline) {
        setLoading(false);
        if (!cached) setLoadNotice("联网后可读取这条探索的画布内容。");
        return;
      }
      try {
        const next = await showDetails(id);
        if (!closed) setDetail((current) => !current || current.revision <= next.revision ? next : current);
      } catch (error) {
        if (closed) return;
        if (error instanceof ApiRequestError && error.status === 404) {
          setDetail(undefined);
          setLoadNotice(error.message);
        } else {
          setLoadNotice(cached ? "同步失败，正在显示本机已保存的画布。"
            : error instanceof ApiRequestError ? error.message : "暂时无法读取画布详情。");
        }
      } finally {
        if (!closed) setLoading(false);
      }
    })();
    return () => { closed = true; };
  }, [accountId, id, revision, offline, ephemeral]);

  const collection = detail?.experiences;
  const counts = collection ? [
    [collection.items.length, "条经历"],
    [collection.thoughts?.length ?? 0, "张想法卡"],
    [collection.questions?.length ?? 0, "个问题"],
    [collection.experiments?.length ?? 0, "个实验"],
    [collection.notes?.length ?? 0, "份参考文档"],
    [collection.continuations?.length ?? 0, "张继续邀请"],
    [detail.turnCount, "轮对话"],
  ].filter(([count]) => count).map(([count, label]) => `${count} ${label}`) : [];
  const preview = collection ? previewCards(collection) : [];

  function cancelDelete() {
    setConfirmingDelete(false);
    window.requestAnimationFrame(() => openButton.current?.focus());
  }

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working || !onDelete) return;
    setWorking(true);
    setEditError("");
    try {
      await onDelete(id);
      setConfirmingDelete(false);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "操作失败，请稍后重试。");
    } finally {
      setWorking(false);
    }
  }

  return <section id={panelId} className="atlas-place-detail" aria-labelledby={panelId + "-title"} data-canvas-ui>
    {folderContext && <div className="atlas-folder-crumb">
      <button type="button" className="atlas-folder-back" disabled={opening || working}
        data-tutorial-highlight={folderContext.highlighted ? "target" : undefined} onClick={folderContext.onBack}>
        <Icon name="chevron" size={14} className="atlas-folder-back-icon" />
        <span>返回「{folderContext.title}」</span>
      </button>
    </div>}
    <div className="atlas-detail-copy">
      {renaming && inlineRename ? <form className="atlas-detail-inline-rename" onSubmit={(event) => {
        event.preventDefault();
        onFinishRename();
      }}>
        <label className="atlas-detail-label" id={panelId + "-title"} htmlFor={`${panelId}-rename`}>探索名称</label>
        <input id={`${panelId}-rename`} type="text" value={inlineRename.draft} maxLength={100}
          disabled={renameBusy} autoFocus
          onChange={(event) => inlineRename.onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              inlineRename.onCancel();
            }
          }} />
        {inlineRename.error && <p className="atlas-detail-rename-error" role="alert">{inlineRename.error}</p>}
      </form> : <>
        <p className="atlas-detail-label">{customTitle || !question ? "探索名称" : "原始问题"}</p>
        <h2 id={panelId + "-title"}>{customTitle || question || newExplorationTitle}</h2>
      </>}
      {question && (renaming || (customTitle && customTitle !== question)) && <>
        <p className="atlas-detail-label atlas-detail-origin">原始问题</p>
        <p className="atlas-detail-question">{question}</p>
      </>}
      <p className="atlas-detail-time"><Icon name="clock" size={14} />
        最近更新 <time dateTime={new Date(updatedAt).toISOString()}>{updatedTime.format(updatedAt)}</time>
      </p>
      {!!counts.length && <p className="atlas-detail-counts">{counts.join(" · ")}</p>}
      {loading && !detail && <p className="atlas-detail-notice" role="status"><span className="ink-loader" aria-hidden="true" />正在读取画布详情…</p>}
      {loadNotice && <p className="atlas-detail-notice" role="status">{loadNotice}</p>}
      {!!preview.length && <div className="atlas-detail-preview">
        <h3>画布预览</h3>
        <ul>{preview.map(({ ref, kind, title: cardTitle }) => <li key={ref}>
          <span>{kind} · </span>{cardTitle}
        </li>)}</ul>
      </div>}
    </div>
    <div className="atlas-detail-controls">
      {confirmingDelete ? <form className="history-edit atlas-detail-edit" onSubmit={remove}>
        <p>删除「{title}」及其画布内容？{!ephemeral && "同步删除后，公开分享也会失效。"}</p>
        {editError && <p className="error" role="alert">{editError}</p>}
        <div className="history-actions">
          <button className="secondary" type="button" disabled={working} autoFocus onClick={cancelDelete}>取消</button>
          <button className="destructive" type="submit" disabled={working}>确认删除</button>
        </div>
      </form> : <>
        <button className="paper-action atlas-detail-open" type="button" ref={openButton} disabled={opening} onClick={() => onOpen(id)}>
          打开画布<Icon name="arrow" />
        </button>
        {renaming ? <button type="button" className="paper-action atlas-detail-rename-done" disabled={renameBusy || !renameReady}
          onClick={onFinishRename}>
          <Icon name="check" />完成
        </button> : <>
          {onShare && <button type="button" className="paper-action" aria-haspopup="dialog" disabled={opening || offline}
            title={offline ? "联网后可分享探索" : undefined} onClick={() => onShare(id)}>
            <Icon name="share" />分享探索
          </button>}
          <button type="button" className="paper-action" disabled={opening || offline || status === "running"} onClick={onStartRename}>
            <Icon name="edit" />重命名
          </button>
          {onDelete && <button type="button" className="paper-action atlas-detail-delete" disabled={opening}
            onClick={() => { setEditError(""); setConfirmingDelete(true); }}>
            <Icon name="trash" />删除
          </button>}
        </>}
      </>}
    </div>
  </section>;
}
