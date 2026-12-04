"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { FavoriteExplorationPreview } from "@/components/favorites/favorite-exploration-preview";
import { Icon, type IconName } from "@/components/ui/icons";
import { SafeMarkdown } from "@/components/ui/markdown";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { SyncNotice } from "@/components/ui/sync-notice";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { afterNextPaint } from "@/lib/client/motion";
import { favoriteKinds, type FavoriteEntry, type FavoriteKind } from "@/lib/favorites";

const categoryDetails: Record<FavoriteKind, { label: string; icon: IconName; empty: string }> = {
  exploration: { label: "探索", icon: "compass", empty: "在画布上点「收藏探索」，以后可以从这里打开。" },
  person: { label: "经历", icon: "user", empty: "读到想再看的经历，可以在人物详情里收藏。" },
  note: { label: "整理", icon: "document", empty: "收藏一张整理卡，就能在这里翻到它的正文。" },
  quote: { label: "摘录", icon: "quote", empty: "划选想留住的文字，点「收藏摘录」。" },
};
const favoriteCategories = favoriteKinds.map((value) => ({ value, label: categoryDetails[value].label }));
const revisitSections = [
  { value: "favorites", label: "已收藏" },
  { value: "people", label: "我看过的人" },
  { value: "letters", label: "我写过的信" },
] as const;
export type RevisitSection = typeof revisitSections[number]["value"];
const collectedDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });

export function FavoritesPanel({ entries, accountId, connected, demoPreview, loading, error, onSync, onRemove, onOpenExploration,
  onConsultFavorite, headingRef, section, onSection, people, peopleView, letters, lettersView, highlightPeople }: {
  entries: FavoriteEntry[]; accountId: string; connected: boolean;
  demoPreview?: (id: string) => CanvasSharePreview | undefined;
  loading: boolean; error: string; onSync?: () => void;
  onRemove: (id: string) => Promise<void>;
  onOpenExploration: (id: string, onError: (message: string) => void) => void;
  onConsultFavorite?: (entry: FavoriteEntry) => Promise<string | void> | string | void;
  headingRef: RefObject<HTMLHeadingElement | null>;
  section: RevisitSection; onSection: (value: RevisitSection) => void;
  people?: ReactNode; peopleView: string; letters?: ReactNode; lettersView?: string; highlightPeople?: boolean;
}) {
  const [category, setCategory] = useState<FavoriteKind>("exploration");
  const [opened, setOpened] = useState<FavoriteEntry>();
  const [preview, setPreview] = useState<FavoriteEntry>();
  const [consultingFavorite, setConsultingFavorite] = useState(false);
  const [consultError, setConsultError] = useState("");
  const desk = useRef<HTMLDivElement>(null);
  const readerHeading = useRef<HTMLHeadingElement>(null);
  const listScroll = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const readerStart = useRef(0);
  const visible = entries.filter((entry) => entry.kind === category);
  const current = categoryDetails[category];
  const view = section === "people" ? peopleView : section === "letters" ? (lettersView ?? section) : section;
  const previousView = useRef(view);

  useLayoutEffect(() => {
    if (previousView.current === view) return;
    previousView.current = view;
    const panel = desk.current;
    if (!panel?.getAnimations || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cancelled = false;
    panel.dataset.revisitReveal = "pending";
    const cancelFrame = afterNextPaint(() => {
      panel.dataset.revisitReveal = "playing";
      const animations = panel.getAnimations({ subtree: true }).filter(({ effect }) =>
        effect && Number.isFinite(effect.getComputedTiming().endTime));
      void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
        if (!cancelled) delete panel.dataset.revisitReveal;
      });
    });
    return () => {
      cancelled = true;
      cancelFrame();
      delete panel.dataset.revisitReveal;
    };
  }, [view]);

  function open(entry: FavoriteEntry, button: HTMLButtonElement) {
    if (entry.kind === "exploration") {
      setPreview(entry);
      return;
    }
    trigger.current = button;
    readerStart.current = listScroll.current?.scrollTop ?? 0;
    setConsultError("");
    setConsultingFavorite(false);
    setOpened(entry);
    window.requestAnimationFrame(() => readerHeading.current?.focus({ preventScroll: true }));
  }

  function back(removed = false) {
    setOpened(undefined);
    setConsultError("");
    setConsultingFavorite(false);
    window.requestAnimationFrame(() => {
      if (listScroll.current) listScroll.current.scrollTop = readerStart.current;
      const row = trigger.current;
      if (removed || !row?.isConnected) headingRef.current?.focus({ preventScroll: true });
      else row.focus({ preventScroll: true });
    });
  }

  async function consultFavorite(entry: FavoriteEntry) {
    if (!onConsultFavorite || consultingFavorite) return;
    setConsultingFavorite(true);
    setConsultError("");
    try {
      const problem = await onConsultFavorite(entry);
      if (problem) setConsultError(problem);
    } finally {
      setConsultingFavorite(false);
    }
  }

  return <section id="favorites-page" className="favorites-page paper-desk" aria-labelledby={opened ? "favorite-reader-title" : "favorites-title"}
    onKeyDown={(event) => {
      if (!opened || event.defaultPrevented || event.key !== "Escape") return;
      event.stopPropagation();
      back();
    }}>
    <div className="favorites-desk" ref={desk} hidden={Boolean(opened)}>
      <header className="favorites-heading">
        <h1 id="favorites-title" ref={headingRef} tabIndex={-1}>回看</h1>
        <PaperSwitch label="回看栏目" value={section} options={revisitSections} onChange={onSection}
          highlight={highlightPeople ? "people" : undefined} />
      </header>
      {section === "people" ? people : section === "letters" ? letters : <>
        <div className="favorite-categories">
          <PaperSwitch label="收藏类型" value={category} options={favoriteCategories} onChange={setCategory} />
        </div>
        <div className="favorites-body" ref={listScroll}>
          {visible.length === 0 ? <div key={category} className="favorites-empty" data-category={category} role="status">
            <span className="favorite-entry-icon"><Icon name={current.icon} size={16} /></span>
            <p>{loading ? "正在打开收藏…" : current.empty}</p>
          </div> : <ul key={category} className="favorites-list" data-category={category} aria-label={`${current.label}收藏`}>
            {visible.map((entry, index) => <li key={entry.id} style={{ "--favorite-index": Math.min(index, 5) } as CSSProperties}>
              <button type="button" className="favorite-entry" aria-haspopup={category === "exploration" ? "dialog" : undefined}
                onClick={(event) => open(entry, event.currentTarget)}>
                <span className="favorite-entry-icon">
                  {category === "person" && entry.portrait ? <img src={entry.portrait} alt="" width={40} height={40} />
                    : <Icon name={current.icon} size={20} />}
                </span>
                <span className="favorite-entry-text">
                  <span className="favorite-entry-title">{category === "quote" ? entry.text : entry.title}</span>
                  <span className="favorite-entry-source">{category === "exploration" ? entry.text || "探索画布"
                    : category === "quote" ? `${entry.exploration} · ${entry.title}` : entry.exploration}</span>
                </span>
                <span className="favorite-entry-meta">
                  <time dateTime={new Date(entry.createdAt).toISOString()}>{collectedDate.format(entry.createdAt)}</time>
                  <Icon name="chevron" size={14} className="favorite-entry-chevron" />
                </span>
              </button>
            </li>)}
          </ul>}
        </div>
      </>}
    </div>
    {opened && <div className="favorites-desk favorites-reader" data-category={category} key={opened.id}>
      <div className="favorites-reader-actions">
        <button className="paper-action" type="button" onClick={() => back()}><Icon name="chevron" size={14} />返回收藏</button>
        <div className="favorites-reader-right-actions">
          {opened.kind === "person" && onConsultFavorite && <button type="button" className="paper-action is-primary"
            aria-haspopup="dialog" disabled={consultingFavorite} onClick={() => { void consultFavorite(opened); }}>
            <Icon name="edit" size={14} /><span>{consultingFavorite ? "正在核对原文…" : "写消息给作者"}</span>
          </button>}
          <button className="text-button" type="button" onClick={() => { void onRemove(opened.id); back(true); }}>取消收藏</button>
        </div>
      </div>
      {consultError && <p className="favorite-status" role="status">{consultError}</p>}
      <article className="favorite-reader-paper paper-card">
        <p className="favorite-reader-source">{opened.exploration}
          {category === "quote" && ` · ${opened.title}`}</p>
        <h1 id="favorite-reader-title" ref={readerHeading} tabIndex={-1}>{category === "quote" ? "摘录" : opened.title}</h1>
        {category === "quote" ? <blockquote className="favorite-reader-quote">{opened.text}</blockquote>
          : <div className="note-markdown favorite-reader-body"><SafeMarkdown text={opened.body ?? ""} tableClass="note-table" /></div>}
        {opened.attribution && <p className="favorite-attribution">{opened.attribution}</p>}
      </article>
    </div>}
    {preview && <FavoriteExplorationPreview key={preview.id} entry={preview} accountId={accountId} connected={connected} demoPreview={demoPreview}
      onOpen={onOpenExploration} onClose={() => setPreview(undefined)} onRemove={() => {
        void onRemove(preview.id);
        setPreview(undefined);
        window.requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
      }} />}
    {section === "favorites" && <SyncNotice message={error} onRetry={onSync} />}
  </section>;
}
