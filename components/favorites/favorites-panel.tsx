"use client";

import Image from "next/image";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { FavoriteExplorationPreview } from "@/components/favorites/favorite-exploration-preview";
import { FavoriteReader } from "@/components/favorites/favorite-reader";
import { GroupChatDemo } from "@/components/favorites/group-chat-demo";
import { StudioSectionHeader, StudioSectionProvider } from "@/components/favorites/studio-section-header";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";
import { Icon } from "@/components/ui/icons";
import { SyncNotice } from "@/components/ui/sync-notice";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { copyText } from "@/lib/client/clipboard";
import { downloadTextFile } from "@/lib/client/download";
import { startPaperReveal } from "@/lib/client/motion";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";
import type { Experience } from "@/lib/experiences";
import { personSnapshotAvatar } from "@/lib/person-avatars";
import {
  favoriteChildSubtitle, favoriteNoteFilename, favoriteNoteMarkdown,
  groupFavoritesByExploration, type FavoriteEntry, type FavoriteKind,
} from "@/lib/favorites";

const childIcon: Record<Exclude<FavoriteKind, "exploration">, "user" | "document" | "quote"> = {
  person: "user",
  note: "document",
  quote: "quote",
};

const archiveSections = [
  { value: "favorites", label: "已收藏" },
  { value: "people", label: "我看过的人" },
  { value: "letters", label: "我的信稿" },
] as const;
const chatSection = { value: "group-chat", label: "分身群聊" } as const;
const avatarSection = { value: "my-avatar", label: "我的小像" } as const;
const studioSections = [...archiveSections, chatSection, avatarSection];
export type RevisitSection = typeof studioSections[number]["value"];
const collectedDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });

function startStudioEntrance(element: HTMLDivElement) {
  // 只给入场时已在桌上的纸卡编号，稍后到达的记录直接显示。
  const papers = element.querySelectorAll<HTMLElement>(
    ".favorite-bundle-head, .favorite-bundle:not([data-collapsed=true]) .favorite-child > .favorite-ticket, " +
    ":is(.revisit-list.postcard-grid, .revisit-pinned-tickets, .favorites-list.is-letters) > li:not([inert] *), " +
    ".group-chat-picker :is(.group-chat-person, .group-chat-selection, .group-chat-saved-row), " +
    ".studio-avatar-desk :is(.studio-avatar-choices, .studio-avatar-frame, .studio-avatar-preview)",
  );
  const stopReveal = startPaperReveal(element);
  if (!stopReveal) return;

  papers.forEach((paper, index) => {
    const order = paper.classList.contains("group-chat-selection") ? 1 : Math.min(index, 3);
    paper.dataset.studioEntryPaper = "";
    paper.style.setProperty("--studio-entry-index", String(order));
  });
  return () => {
    stopReveal();
    papers.forEach((paper) => {
      delete paper.dataset.studioEntryPaper;
      paper.style.removeProperty("--studio-entry-index");
    });
  };
}

export function FavoritesPanel({ entries, accountId, connected, demoPreview, loading, error, onSync, onRemove, onOpenExploration,
  onConsultFavorite, onShareExploration, findFavoritePerson, isExplorationDeleted, headingRef, visible = true, section, onSection,
  people, letters, onLettersIntent, groupChat, myAvatar, highlightPeople, highlightGroupChat, ephemeral, lockSection }: {
  entries: FavoriteEntry[]; accountId: string; connected: boolean;
  demoPreview?: (id: string) => CanvasSharePreview | undefined;
  loading: boolean; error: string; onSync?: () => void;
  onRemove: (id: string) => Promise<void>;
  onOpenExploration: (id: string, onError: (message: string) => void) => void;
  onConsultFavorite?: (entry: FavoriteEntry) => Promise<string | void> | string | void;
  onShareExploration?: (conversationId: string) => void;
  findFavoritePerson?: (entry: FavoriteEntry) => Experience | undefined;
  isExplorationDeleted?: (conversationId: string) => boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  visible?: boolean; section: RevisitSection; onSection: (value: RevisitSection) => void;
  people?: ReactNode; letters?: ReactNode; onLettersIntent?: () => void; groupChat?: ReactNode; myAvatar?: ReactNode;
  highlightPeople?: boolean; highlightGroupChat?: boolean; ephemeral?: boolean;
  lockSection?: boolean;
}) {
  const compact = useCompactWorkbench() && !ephemeral;
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const directoryToggle = useRef<HTMLButtonElement>(null);
  const directoryRef = useRef<HTMLElement>(null);
  const directoryIndicator = useRef<HTMLSpanElement>(null);
  const [reading, setReading] = useState<{ entry: FavoriteEntry; original?: Experience }>();
  const opened = reading?.entry;
  const [preview, setPreview] = useState<FavoriteEntry>();
  const [foldedGroups, setFoldedGroups] = useState<Set<string>>(() => new Set());
  const [consultingId, setConsultingId] = useState("");
  const [readerNotice, setReaderNotice] = useState<{ id: string; message: string }>();
  const [listNotice, setListNotice] = useState("");
  const [openingExplorationId, setOpeningExplorationId] = useState("");
  const [doneAction, setDoneAction] = useState<{ id: string; label: string }>();
  const deskRef = useRef<HTMLDivElement>(null);
  const cancelEntrance = useRef<(() => void) | undefined>(undefined);
  const readerHeading = useRef<HTMLHeadingElement>(null);
  const listScroll = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const readerStart = useRef(0);
  const pendingReturn = useRef<{ removed: boolean } | undefined>(undefined);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const idPrefix = useId();
  const groups = useMemo(() => groupFavoritesByExploration(entries), [entries]);

  useEffect(() => () => clearTimeout(doneTimer.current), []);

  useLayoutEffect(() => {
    const desk = deskRef.current;
    if (!visible || !desk) return;
    cancelEntrance.current = startStudioEntrance(desk);
    return () => {
      cancelEntrance.current?.();
      cancelEntrance.current = undefined;
    };
  }, [visible]);

  useLayoutEffect(() => {
    if (section !== "favorites" || !listScroll.current) return;
    if (opened) {
      listScroll.current.scrollTop = 0;
      readerHeading.current?.focus({ preventScroll: true });
    } else if (pendingReturn.current) {
      const { removed } = pendingReturn.current;
      pendingReturn.current = undefined;
      listScroll.current.scrollTop = readerStart.current;
      const row = trigger.current;
      (removed || !row?.isConnected ? headingRef.current : row)?.focus({ preventScroll: true });
    }
  }, [opened, section, headingRef]);

  function flashDone(id: string, label: string) {
    clearTimeout(doneTimer.current);
    setDoneAction({ id, label });
    doneTimer.current = setTimeout(() => {
      setDoneAction((current) => (current?.id === id ? undefined : current));
    }, 1600);
  }

  function open(entry: FavoriteEntry, button: HTMLButtonElement) {
    setListNotice("");
    if (entry.kind === "exploration") {
      setPreview(entry);
      return;
    }
    trigger.current = button;
    readerStart.current = listScroll.current?.scrollTop ?? 0;
    setReaderNotice(undefined);
    setReading({ entry, original: entry.kind === "person" ? findFavoritePerson?.(entry) : undefined });
  }

  function back(removed = false) {
    pendingReturn.current = { removed };
    setReading(undefined);
  }

  function toggleFold(conversationId: string) {
    setFoldedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(conversationId)) next.delete(conversationId);
      else next.add(conversationId);
      return next;
    });
  }

  function openExplorationHeader(conversationId: string) {
    if (openingExplorationId) return;
    if (isExplorationDeleted?.(conversationId)) {
      setListNotice("原探索已删除，这里仅保留当时收藏的内容。");
      return;
    }
    setListNotice("");
    setOpeningExplorationId(conversationId);
    onOpenExploration(conversationId, (message) => {
      setOpeningExplorationId("");
      setListNotice(message);
    });
  }

  async function consultEntry(entry: FavoriteEntry, source: "list" | "reader") {
    if (!onConsultFavorite || consultingId) return;
    setConsultingId(entry.id);
    if (source === "reader") setReaderNotice(undefined);
    else setListNotice("");
    try {
      const problem = await onConsultFavorite(entry);
      if (problem) {
        if (source === "reader") setReaderNotice({ id: entry.id, message: problem });
        else setListNotice(problem);
      }
    } finally {
      setConsultingId("");
    }
  }

  function downloadNote(entry: FavoriteEntry) {
    if (downloadTextFile(favoriteNoteFilename(entry.title), favoriteNoteMarkdown(entry))) {
      setListNotice("");
      setReaderNotice(undefined);
      flashDone(entry.id, "已导出");
    } else {
      const message = "当前环境暂不支持直接下载，可点开整理正文后复制。";
      if (opened?.id === entry.id) setReaderNotice({ id: entry.id, message });
      else setListNotice(message);
    }
  }

  async function copyQuote(entry: FavoriteEntry) {
    if (await copyText(entry.text)) {
      setListNotice("");
      setReaderNotice(undefined);
      flashDone(entry.id, "已复制");
    } else {
      const message = "未能写入剪贴板，请点开摘录后手动复制。";
      if (opened?.id === entry.id) setReaderNotice({ id: entry.id, message });
      else setListNotice(message);
    }
  }

  const directoryExpanded = directoryOpen || (!compact && (highlightPeople === true || highlightGroupChat === true));
  useSlidingIndicator(
    directoryRef,
    directoryIndicator,
    '[aria-current="page"]',
    `${section}:${directoryExpanded}`,
    "vertical",
  );
  const currentSection = studioSections.find(({ value }) => value === section) ?? archiveSections[0];
  const directoryId = `${idPrefix}-studio-directory`;
  const experimentId = `${directoryId}-experiments`;
  const inExperiment = section === chatSection.value || section === avatarSection.value;
  function renderSection(item: { value: RevisitSection; label: string }) {
    const onIntent = item.value === "letters" ? onLettersIntent : undefined;
    return <button key={item.value} type="button" className="studio-directory-link"
      aria-current={section === item.value ? "page" : undefined}
      disabled={lockSection && section !== item.value}
      data-tutorial-highlight={(highlightPeople && item.value === "people") || (highlightGroupChat && item.value === "group-chat") ? "target" : undefined}
      onPointerEnter={onIntent} onFocus={onIntent}
      onClick={() => {
        if (item.value !== section) {
          cancelEntrance.current?.();
          cancelEntrance.current = undefined;
          setReading(undefined);
        }
        setDirectoryOpen(false);
        onSection(item.value);
        if ((!compact || item.value === chatSection.value || item.value === avatarSection.value) &&
            directoryToggle.current?.getClientRects().length) directoryToggle.current.focus();
      }}>{item.label}</button>;
  }

  const studioSection = useMemo(() => ({ headingRef, titleId: "favorites-title" }), [headingRef]);
  const favoritesSubtitle = loading && groups.length === 0
    ? "正在打开收藏…"
    : groups.length > 0
      ? `共 ${groups.length} 组探索 · ${entries.length} 条收藏`
      : "在画布或工作室里收藏的内容，会按所属探索收在这里";

  return <section id="favorites-page" className="favorites-page paper-desk" aria-labelledby="studio-page-title"
    onKeyDown={(event) => {
      if (!opened || event.defaultPrevented || event.key !== "Escape") return;
      event.stopPropagation();
      back();
    }}>
    <div className="favorites-desk studio-layout" ref={deskRef} data-directory-open={directoryExpanded}
      data-compact={compact || undefined} data-reading={compact && section === "favorites" && Boolean(opened) || undefined}>
      <header className="studio-page-head">
        <div className="studio-page-head-main">
          <h1 id="studio-page-title" ref={headingRef} tabIndex={-1}>工作室</h1>
          <p className="studio-page-sub">把旅途中带回来的收获，留在这张桌上细究</p>
        </div>
        <button type="button" className="studio-directory-toggle" ref={directoryToggle}
          aria-label={compact ? "工作室实验栏目" : `工作室栏目：${currentSection.label}`}
          aria-controls={compact ? experimentId : directoryId} aria-expanded={directoryExpanded}
          onClick={() => setDirectoryOpen(!directoryOpen)}>
          {compact && !inExperiment ? "实验" : currentSection.label}<Icon name="chevron" size={13} />
        </button>
      </header>
      <nav id={directoryId} ref={directoryRef} className="studio-directory" aria-label="工作室栏目" data-tutorial-note="studio-directory">
        <span ref={directoryIndicator} className="sliding-tab-indicator studio-directory-indicator" aria-hidden="true" />
        <div className="studio-directory-group studio-archives" role="group" aria-label="档案">
          <span aria-hidden="true">档案</span>
          {archiveSections.map(renderSection)}
        </div>
        <div className="studio-directory-group studio-experiments" id={experimentId} role="group" aria-label="实验">
          <span aria-hidden="true">实验</span>
          {renderSection(chatSection)}
          {myAvatar && renderSection(avatarSection)}
        </div>
      </nav>
      <StudioSectionProvider value={studioSection}>
        <div className="studio-content" key={section}>
          {section === "people" ? people : section === "letters" ? letters : section === "group-chat" ?
            (groupChat ?? <GroupChatDemo key={accountId} storageScope={`account:${accountId}`} ephemeral={ephemeral} />) : section === "my-avatar" ? myAvatar : <>
          {(!compact || !opened) && <StudioSectionHeader title="已收藏" subtitle={favoritesSubtitle} />}
          {!opened && listNotice && <p className="favorite-status" role="status">{listNotice}</p>}
        <div className="favorites-body" ref={listScroll}>
          {groups.length === 0 ? <div className="favorites-empty" data-category="exploration" role="status" hidden={Boolean(opened)}>
            <span className="favorite-entry-icon"><Icon name="bookmark" size={16} /></span>
            <p>{loading ? "正在打开收藏…" : "在画布或工作室里点「收藏」，探索与衍生收获会按探索收在这里。"}</p>
          </div> : <div className="favorite-bundles" aria-label="按探索整理的收藏" hidden={Boolean(opened)}>
            {groups.map((group, groupIndex) => {
              const saved = group.savedExploration;
              const hasChildren = group.children.length > 0;
              const folded = hasChildren && foldedGroups.has(group.conversationId);
              const childrenId = `${idPrefix}-bundle-${groupIndex}`;
              const deleted = Boolean(isExplorationDeleted?.(group.conversationId));
              const openingThis = openingExplorationId === group.conversationId;

              return <section key={group.conversationId} className="favorite-bundle" data-collapsed={folded || undefined}>
                <div className="favorite-bundle-head" data-saved={Boolean(saved)}>
                  {hasChildren ? <button type="button" className="favorite-bundle-fold"
                    aria-expanded={!folded} aria-controls={childrenId}
                    aria-label={folded ? `展开「${group.title}」的收藏` : `收起「${group.title}」的收藏`}
                    onClick={() => toggleFold(group.conversationId)}>
                    <Icon name="chevron" size={14} className="favorite-fold-caret" />
                  </button> : <span className="favorite-bundle-fold is-empty" aria-hidden="true">
                    <span className="favorite-bundle-dot" />
                  </span>}

                  {saved ? <button type="button" className="favorite-bundle-main" aria-haspopup="dialog"
                    onClick={(event) => open(saved, event.currentTarget)}>
                    <span className="favorite-bundle-badge"><Icon name="bookmark" size={16} /></span>
                    <span className="favorite-bundle-title">{group.title}</span>
                    {hasChildren && <span className="favorite-bundle-count">{group.children.length}</span>}
                    <span className="favorite-bundle-meta">
                      <time dateTime={new Date(saved.createdAt).toISOString()}>{collectedDate.format(saved.createdAt)}</time>
                      <Icon name="chevron" size={13} className="favorite-entry-chevron" />
                    </span>
                  </button> : <button type="button" className="favorite-bundle-main"
                    disabled={openingThis}
                    onClick={() => openExplorationHeader(group.conversationId)}>
                    <span className="favorite-bundle-badge"><Icon name="compass" size={16} /></span>
                    <span className="favorite-bundle-title">{group.title}</span>
                    {hasChildren && <span className="favorite-bundle-count">{group.children.length}</span>}
                    <span className="favorite-bundle-jump-cue">
                      {openingThis ? "正在打开…" : deleted ? "已删除" : "回探索 ↗"}
                    </span>
                  </button>}

                  {saved && onShareExploration && <div className="favorite-bundle-dock">
                    <button type="button" className="favorite-bundle-action" aria-haspopup="dialog"
                      disabled={!connected || deleted}
                      title={deleted ? "原探索已删除，无法分享" : !connected ? "联网后可分享探索" : `分享「${group.title}」`}
                      onClick={() => onShareExploration(group.conversationId)}>
                      <Icon name="share" size={15} />
                      <span>分享</span>
                    </button>
                  </div>}
                </div>

                {hasChildren && <div id={childrenId} className="favorite-children-wrap" data-collapsed={folded || undefined}>
                  <div className="favorite-children-clip" inert={folded || undefined}>
                    <ul className="favorite-children" aria-label={`「${group.title}」下的收藏`}>
                      {group.children.map((entry) => {
                        const isDone = doneAction?.id === entry.id;
                        const kind = entry.kind as Exclude<FavoriteKind, "exploration">;
                        return <li key={entry.id} className="favorite-child">
                          <div className="favorite-ticket" data-category={entry.kind}>
                            <button type="button" className="favorite-entry-main"
                              onClick={(event) => open(entry, event.currentTarget)}>
                              <span className="favorite-entry-icon">
                                {entry.kind === "person"
                                  ? <Image src={personSnapshotAvatar(entry.portrait, entry.conversationId, entry.target.slice("person:".length))}
                                    unoptimized loading="eager" alt="" width={40} height={40} />
                                  : <Icon name={childIcon[kind]} size={19} />}
                              </span>
                              <span className="favorite-entry-text">
                                <span className="favorite-entry-title">{entry.kind === "quote" ? entry.text : entry.title}</span>
                                <span className="favorite-entry-source">{favoriteChildSubtitle(entry)}</span>
                              </span>
                              <span className="favorite-entry-meta">
                                <time dateTime={new Date(entry.createdAt).toISOString()}>{collectedDate.format(entry.createdAt)}</time>
                                <Icon name="chevron" size={14} className="favorite-entry-chevron" />
                              </span>
                            </button>
                            {entry.kind === "note" && <div className="favorite-entry-dock">
                              <button type="button" className="favorite-entry-action"
                                data-done={isDone || undefined}
                                aria-label={`下载 ${entry.title} Markdown`}
                                onClick={() => downloadNote(entry)}>
                                <Icon name={isDone ? "check" : "download"} size={15} />
                                <span>{isDone ? doneAction.label : "下载"}</span>
                              </button>
                            </div>}
                            {entry.kind === "quote" && <div className="favorite-entry-dock">
                              <button type="button" className="favorite-entry-action"
                                data-done={isDone || undefined}
                                aria-label="复制这段摘录"
                                onClick={() => { void copyQuote(entry); }}>
                                <Icon name={isDone ? "check" : "copy"} size={15} />
                                <span>{isDone ? doneAction.label : "复制"}</span>
                              </button>
                            </div>}
                            {entry.kind === "person" && onConsultFavorite && <div className="favorite-entry-dock">
                              <button type="button" className="favorite-entry-action"
                                aria-haspopup="dialog"
                                disabled={Boolean(consultingId)}
                                aria-label={`给「${entry.title}」的原作者写信`}
                                onClick={() => { void consultEntry(entry, "list"); }}>
                                <Icon name="edit" size={15} />
                                <span>{consultingId === entry.id ? "核对中" : "写信"}</span>
                              </button>
                            </div>}
                          </div>
                        </li>;
                      })}
                    </ul>
                  </div>
                </div>}
              </section>;
            })}
          </div>}
          {opened && <FavoriteReader key={opened.id} entry={opened} headingRef={readerHeading} singlePane={compact}
            original={reading.original}
            notice={readerNotice?.id === opened.id ? readerNotice.message : undefined}
            onBack={() => back()} onRemove={() => { void onRemove(opened.id); back(true); }}
            actions={<>
              {opened.kind === "person" && onConsultFavorite && <button type="button" className="paper-action is-primary revisit-head-consult"
                aria-haspopup="dialog" aria-label={consultingId === opened.id ? "核对原文中" : "写消息给作者"}
                disabled={Boolean(consultingId)} onClick={() => { void consultEntry(opened, "reader"); }}>
                <Icon name="edit" size={14} /><span>{consultingId === opened.id ? "核对原文…" : compact ? "写信" : "写消息给作者"}</span>
              </button>}
              {opened.kind === "note" && <button type="button" className="paper-action is-primary"
                data-done={doneAction?.id === opened.id || undefined} onClick={() => downloadNote(opened)}>
                <Icon name={doneAction?.id === opened.id ? "check" : "download"} size={14} />
                <span>{doneAction?.id === opened.id ? doneAction.label : "下载 .md"}</span>
              </button>}
              {opened.kind === "quote" && <button type="button" className="paper-action is-primary"
                data-done={doneAction?.id === opened.id || undefined} onClick={() => { void copyQuote(opened); }}>
                <Icon name={doneAction?.id === opened.id ? "check" : "copy"} size={14} />
                <span>{doneAction?.id === opened.id ? doneAction.label : "复制摘录"}</span>
              </button>}
            </>} />}
        </div>
        </>}
        </div>
      </StudioSectionProvider>
    </div>
    {preview && <FavoriteExplorationPreview key={preview.id} entry={preview} accountId={accountId} connected={connected} demoPreview={demoPreview}
      onOpen={onOpenExploration} onClose={() => setPreview(undefined)} onRemove={() => {
        void onRemove(preview.id);
        setPreview(undefined);
        window.requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
      }} />}
    {section === "favorites" && <SyncNotice message={error} onRetry={onSync} />}
  </section>;
}
