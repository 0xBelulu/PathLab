import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import type { ExperienceBlockRef, ExperienceCollection } from "@/lib/experiences";
import type { ConversationDetail, ConversationSummary } from "@/lib/probe-events";
import { Icon } from "./icons";
import { localConversation } from "./local-history";
import { ApiRequestError } from "./client-api";

const updatedTime = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit",
});

function previewCards(collection: ExperienceCollection) {
  const cards = new Map<ExperienceBlockRef, { kind: string; title: string }>();
  for (const item of collection.questions ?? []) cards.set(`question:${item.id}`, { kind: "问题", title: item.question });
  for (const item of collection.groups) cards.set(`path:${item.id}`, { kind: "经历", title: item.title });
  for (const item of collection.experiments ?? []) cards.set(`experiment:${item.id}`, { kind: "实验", title: item.title });
  for (const item of collection.thoughts ?? []) cards.set(`thought:${item.id}`, { kind: "想法", title: item.title });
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

export function AtlasPlaceDetail({ panelId, item, question, accountId, offline, opening, onLoad, onOpen, onRename, onDelete }: {
  panelId: string;
  item: ConversationSummary;
  question: string;
  accountId: string;
  offline: boolean;
  opening: boolean;
  onLoad: (id: string) => Promise<ConversationDetail>;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const { id, revision, title, updatedAt, status } = item;
  const [detail, setDetail] = useState<ConversationDetail>();
  const [loading, setLoading] = useState(true);
  const [loadNotice, setLoadNotice] = useState("");
  const [edit, setEdit] = useState<"rename" | "delete">();
  const [draft, setDraft] = useState("");
  const [working, setWorking] = useState(false);
  const [editError, setEditError] = useState("");
  const openButton = useRef<HTMLButtonElement>(null);
  const showDetails = useEffectEvent(onLoad);

  useEffect(() => {
    let closed = false;
    setLoading(true);
    setLoadNotice("");
    void (async () => {
      const cached = await localConversation(accountId, id).catch(() => undefined);
      if (closed) return;
      if (cached) setDetail((current) => !current || current.revision <= cached.revision ? cached : current);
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
          setLoadNotice(cached ? "同步失败，正在显示本机已保存的画布。" : "暂时无法读取画布详情。");
        }
      } finally {
        if (!closed) setLoading(false);
      }
    })();
    return () => { closed = true; };
  }, [accountId, id, revision, offline]);

  const collection = detail?.experiences;
  const counts = collection ? [
    [collection.items.length, "条经历"],
    [collection.thoughts?.length ?? 0, "张想法卡"],
    [collection.questions?.length ?? 0, "个问题"],
    [collection.experiments?.length ?? 0, "个实验"],
    [collection.continuations?.length ?? 0, "张继续邀请"],
    [detail.turns.length, "轮对话"],
  ].filter(([count]) => count).map(([count, label]) => `${count} ${label}`) : [];
  const preview = collection ? previewCards(collection) : [];

  function startEdit(mode: "rename" | "delete") {
    setDraft(title);
    setEditError("");
    setEdit(mode);
  }

  function finishEdit() {
    setEdit(undefined);
    window.requestAnimationFrame(() => openButton.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || working || (edit === "rename" && (offline || status === "running" || !draft.trim()))) return;
    setWorking(true);
    setEditError("");
    try {
      if (edit === "rename") await onRename(id, draft.trim());
      else await onDelete(id);
      finishEdit();
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "操作失败，请稍后重试。");
    } finally {
      setWorking(false);
    }
  }

  return <section id={panelId} className="atlas-place-detail" aria-labelledby={panelId + "-title"}>
    <div className="atlas-detail-copy">
      <p className="atlas-detail-label">原始问题</p>
      <h2 id={panelId + "-title"}>{question}</h2>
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
      {edit ? <form className="history-edit atlas-detail-edit" onSubmit={submit}>
        {edit === "rename" ? <label>探索名称
          <input value={draft} maxLength={100} required disabled={working} autoFocus
            onChange={(event) => setDraft(event.target.value)} />
        </label> : <p>删除「{title}」及其画布内容？</p>}
        {editError && <p className="error" role="alert">{editError}</p>}
        <div className="history-actions">
          <button className="secondary" type="button" disabled={working} autoFocus={edit === "delete"} onClick={finishEdit}>取消</button>
          <button className={edit === "delete" ? "destructive" : "primary"} type="submit"
            disabled={working || (edit === "rename" && (offline || status === "running" || !draft.trim()))}>
            {edit === "delete" ? "确认删除" : "保存"}
          </button>
        </div>
      </form> : <>
        <button className="atlas-detail-open" type="button" ref={openButton} disabled={opening} onClick={() => onOpen(id)}>
          打开画布<Icon name="arrow" />
        </button>
        <button type="button" disabled={opening || offline || status === "running"} onClick={() => startEdit("rename")}>
          <Icon name="edit" />重命名
        </button>
        <button className="atlas-detail-delete" type="button" disabled={opening} onClick={() => startEdit("delete")}>
          <Icon name="trash" />删除
        </button>
      </>}
    </div>
  </section>;
}
