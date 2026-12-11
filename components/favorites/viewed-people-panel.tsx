"use client";

import type { RevisitTarget } from "@/lib/client/experience-view";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ExperienceAuthorFooter, ExperienceDetailContent } from "@/components/experiences/experience-detail";
import { PersonCard, Portrait } from "@/components/experiences/experience-cards";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { FavoriteSelection } from "@/components/favorites/favorite-selection";
import { StudioReader, StudioReaderBack } from "@/components/favorites/studio-reader";
import { StudioSectionHeader } from "@/components/favorites/studio-section-header";
import { Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { SyncNotice } from "@/components/ui/sync-notice";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";
import { experienceAvatar, experienceName, type Experience } from "@/lib/experiences";
import { createExperienceMotion } from "@/lib/client/experience-motion";
import {
  partitionViewedPeople, personVisitKey, recentCard, revisitInitialLimits, revisitPersonTones,
  type PersonVisit, type ViewedCard, type ViewedPerson,
} from "@/lib/revisit";
import { consultationSourceUrl, type ConsultationQuote, type ConsultationTarget } from "@/lib/consultation";

const layouts = [{ value: "cards", label: "明信片" }, { value: "split", label: "同页阅读" }] as const;
export type RevisitLayout = typeof layouts[number]["value"];
const dateFormat = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });
const phaseLabels = {
  mirror: { label: "当时", ariaLabel: "当时怎么卡住" },
  solution: { label: "后来", ariaLabel: "后来怎么走" },
  general: { label: "经历" },
};

function readerMotionPage(layout: RevisitLayout | "list", person: ViewedPerson, cardId: string) {
  return JSON.stringify([layout, personVisitKey(person.visit), cardId]);
}

export function ViewedPeoplePanel({ people, loading, error, layout, onLayout, onRead, onSync, onOpenExploration, onFavorite, isSaved,
  consultationOpen, onConsult, tutorialGuide, onReaderChange, toneSource, hasMore, loadingMore, totalCount, onLoadMore }: {
  people: ViewedPerson[]; loading: boolean; error: string; layout: RevisitLayout;
  onLayout: (layout: RevisitLayout) => void;
  onRead: (person: ViewedPerson, cardId: string) => void;
  onSync?: () => void;
  onOpenExploration: (id: string, onError: (message: string) => void, target: RevisitTarget) => void;
  onFavorite?: (person: ViewedPerson, item: Experience) => void;
  isSaved: (person: ViewedPerson, item: Experience) => boolean;
  consultationOpen?: boolean;
  onConsult?: (target: ConsultationTarget, sourceUrl: string, quote?: ConsultationQuote) => void;
  tutorialGuide?: "person" | "author";
  onReaderChange?: (open: boolean) => void;
  toneSource?: readonly Pick<PersonVisit, "personKey">[];
  hasMore?: boolean;
  loadingMore?: boolean;
  totalCount?: number;
  onLoadMore?: () => void;
}) {
  const compact = useCompactWorkbench() && !tutorialGuide;
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const recentListRef = useRef<HTMLUListElement>(null);
  const motionOrigin = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef<"top" | "restore" | undefined>(undefined);
  const listScroll = useRef(0);
  const pendingFocusRecentIndex = useRef<number | undefined>(undefined);
  const [motion] = useState(() => createExperienceMotion({
    letter: ".revisit-reader", closeSurface: ".revisit-rail", openSurface: ".revisit-reader",
    pairSurface: ".revisit-preview-scroll > .experience-letter",
  }));
  const listId = useId();
  const readerId = useId();
  const pinnedGroupId = useId();
  const [selection, setSelection] = useState<{ key: string; cardId: string; readerOpen: boolean }>();
  const [recentPages, setRecentPages] = useState(0);
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [seenPinned, setSeenPinned] = useState<ReadonlySet<string>>(() => new Set());
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const tones = useMemo(() => revisitPersonTones(toneSource?.length ? toneSource : people), [toneSource, people]);
  const presentation = compact ? "list" : layout;
  const split = presentation === "split";
  const postcards = presentation === "cards";
  const listLayout = compact ? "split" : layout;
  const limits = revisitInitialLimits[listLayout];
  const recentLimit = limits.recent + recentPages * limits.step;

  useEffect(() => {
    const savedKeys = people.filter((target) => target.cards.some(({ item }) => isSaved(target, item)))
      .map(({ visit }) => personVisitKey(visit));
    setSeenPinned((previous) => {
      if (savedKeys.every((key) => previous.has(key))) return previous;
      const next = new Set(previous);
      for (const key of savedKeys) next.add(key);
      return next;
    });
  }, [people, isSaved]);

  const selected = selection && people.find(({ visit }) => personVisitKey(visit) === selection.key);
  const selectedKey = selected && personVisitKey(selected.visit);
  const partition = partitionViewedPeople({
    people,
    isPinned: (target) => target.cards.some(({ item }) => isSaved(target, item)),
    layout: listLayout,
    recentLimit,
    pinnedExpanded,
    stickyKeys: seenPinned,
    activeKey: split ? selectedKey : undefined,
    serverHasMore: hasMore,
  });
  const firstVisible = (pinnedOpen ? partition.pinned[0] : undefined) ?? partition.recent[0] ?? partition.pinned[0] ?? people[0];
  const person = split ? selected ?? firstVisible : selection?.readerOpen ? selected : undefined;
  const card = person && ((selected && person.cards.find(({ item }) => item.id === selection?.cardId)) || recentCard(person));
  const activeKey = person && personVisitKey(person.visit);
  const activeCardId = card?.item.id;
  const motionPage = person && card ? readerMotionPage(presentation, person, card.item.id) : "people";
  const author = card?.item.source.author?.trim();
  const authorSource = card && consultationSourceUrl(card.item.source.url);
  const consult = person && card && author && authorSource && onConsult
    ? (quote?: ConsultationQuote) => onConsult({
      conversationId: person.visit.conversationId, branchId: person.branchId, cardId: card.item.id,
    }, authorSource, quote) : undefined;
  const quoteSource = consult && card ? `person:${card.item.id}` as const : undefined;
  const displayTotal = hasMore && totalCount !== undefined ? Math.max(totalCount, people.length) : people.length;
  const shownTotal = partition.allPinnedCount + partition.recent.length;
  const remainingCount = !hasMore
    ? partition.remainingLocalRecentCount
    : totalCount !== undefined
      ? Math.max(0, totalCount - shownTotal)
      : undefined;

  useEffect(() => {
    const focusAt = pendingFocusRecentIndex.current;
    if (focusAt === undefined || loadingMore) return;
    if (partition.hasMoreRecent) {
      if (partition.recent.length > focusAt) pendingFocusRecentIndex.current = undefined;
      return;
    }
    pendingFocusRecentIndex.current = undefined;
    const rows = recentListRef.current?.querySelectorAll<HTMLElement>("[data-revisit-person] button");
    rows?.[focusAt]?.focus({ preventScroll: true });
  }, [loadingMore, partition.hasMoreRecent, partition.recent.length]);

  useLayoutEffect(() => {
    if ((split || compact) && reader.current) reader.current.scrollTop = 0;
  }, [split, compact, activeKey, activeCardId]);

  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [layout]);

  // 开信笺或折回列表时，先把滚动位置放好，动效才能量到落定后的卡片与信笺。
  useLayoutEffect(() => {
    const mode = pendingScroll.current;
    if (!mode) return;
    pendingScroll.current = undefined;
    if (content.current) content.current.scrollTop = mode === "top" ? 0 : listScroll.current;
  }, [selection, split]);

  useLayoutEffect(() => motion.play(content.current, motionOrigin.current, motionPage), [motion, motionPage]);

  function switchLayout(next: RevisitLayout) {
    if (next === layout) return;
    setSelection((current) => current?.readerOpen ? { ...current, readerOpen: false } : current);
    if (next === "cards") onReaderChange?.(false);
    onLayout(next);
  }

  function handleLoadMore(keyboard: boolean) {
    if (loadingMore) return;
    const nextLimit = recentLimit + limits.step;
    if (keyboard) pendingFocusRecentIndex.current = partition.recent.length;
    setRecentPages((current) => current + 1);
    if (hasMore && partition.allRecentCount < nextLimit + limits.grace) {
      onLoadMore?.();
    }
  }

  function read(target: ViewedPerson, cardId = recentCard(target).item.id, focus = true) {
    if (focus && !split) {
      listScroll.current = content.current?.scrollTop ?? 0;
      pendingScroll.current = "top";
      if (!compact) motion.prepare(content.current, readerMotionPage(layout, target, cardId), {
        kind: "open", cardId: `${listId}person-${cardId}`,
      });
    }
    setSelection({ key: personVisitKey(target.visit), cardId, readerOpen: true });
    setOpenError("");
    onReaderChange?.(true);
    onRead(target, cardId);
    if (focus && !split) requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  function back() {
    const key = selection?.key;
    const target = key ? people.find(({ visit }) => personVisitKey(visit) === key) : undefined;
    if (!split && target) {
      pendingScroll.current = "restore";
      if (!compact) motion.prepare(content.current, "people", { kind: "close", cardId: `${listId}person-${recentCard(target).item.id}` });
    }
    setSelection(undefined);
    setOpenError("");
    onReaderChange?.(false);
    requestAnimationFrame(() => {
      const row = [...(root.current?.querySelectorAll<HTMLElement>("[data-revisit-person]") ?? [])]
        .find((slot) => slot.dataset.revisitPerson === key);
      row?.querySelector("button")?.focus({ preventScroll: true });
    });
  }

  function openExploration(target: ViewedPerson, cardId: string) {
    setOpening(true);
    setOpenError("");
    onOpenExploration(target.visit.conversationId, (message) => { setOpening(false); setOpenError(message); },
      { branchId: target.branchId, cardId });
  }

  function phases(target: ViewedPerson, current: ViewedCard) {
    if (target.cards.length < 2) return;
    return <PaperSwitch label="经历段落" value={current.item.id}
      options={target.cards.map(({ item, role }) => ({ value: item.id, ...phaseLabels[role] }))}
      onChange={(id) => {
        if (id === current.item.id) return;
        const currentIndex = target.cards.indexOf(current);
        const nextIndex = target.cards.findIndex(({ item }) => item.id === id);
        if (!compact) motion.prepare(content.current, readerMotionPage(layout, target, id), {
          kind: "pair", direction: nextIndex > currentIndex ? 1 : -1,
        });
        read(target, id, false);
      }} />;
  }

  function renderPersonList(items: ViewedPerson[], pinned: boolean, listRef?: RefObject<HTMLUListElement | null>) {
    const ariaLabel = pinned ? "已收藏的人物" : partition.allPinnedCount > 0 ? "最近看过的人物" : "看过的人物";
    const asPinnedTickets = postcards && pinned && items.length > 0 && items.length < 3;
    return <ul ref={listRef} className={asPinnedTickets ? "revisit-pinned-tickets" : postcards ? "postcard-grid revisit-list" : "revisit-list"} aria-label={ariaLabel}>
      {items.map((target) => {
        const key = personVisitKey(target.visit);
        const { item } = recentCard(target);
        const time = new Date(target.visit.viewedAt);
        const date = dateFormat.format(time);
        const count = target.cards.length > 1 ? `${target.cards.length} 段经历` : "";
        const active = key === activeKey;
        const itemSaved = pinned && target.cards.some(({ item: entry }) => isSaved(target, entry));
        const consultCard = target.cards.find(({ item: c }) => c.source.author?.trim() && consultationSourceUrl(c.source.url))?.item;
        const consultSource = consultCard && consultationSourceUrl(consultCard.source.url);
        const cardConsult = onConsult && consultCard && consultSource
          ? () => onConsult({ conversationId: target.visit.conversationId, branchId: target.branchId, cardId: consultCard.id }, consultSource)
          : undefined;
        const tagsText = item.tags?.slice(0, 2).join(" · ");
        const name = experienceName(item);
        const ticketNote = item.personLabel || (item.title !== name ? item.title : "");
        return <li key={key} className={`paper-tone${postcards && !asPinnedTickets ? " revisit-postcard-slot" : ""}`}
          data-paper={tones.get(target.visit.personKey)} data-revisit-person={key}
          data-tutorial-note={!split && tutorialGuide === "person" ? "revisit-person" : undefined}>
          {asPinnedTickets ? <div className="favorite-ticket paper-tone" id={`${listId}person-${item.id}`}
            data-paper={tones.get(target.visit.personKey)}>
            <button type="button" className="favorite-entry-main" onClick={() => read(target)}>
              <span className="favorite-entry-icon"><Portrait item={item} className="" /></span>
              <span className="favorite-entry-text">
                <span className="letter-ticket-title-row">
                  <span className="favorite-entry-title">{name}</span>
                  {ticketNote && <span className="letter-ticket-recipient">{ticketNote}</span>}
                </span>
                <span className="favorite-entry-source">{[target.title, count, tagsText].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="favorite-entry-meta">
                <time dateTime={time.toISOString()}>{date}</time>
                <Icon name="chevron" size={14} className="favorite-entry-chevron" />
              </span>
            </button>
            {cardConsult && <div className="favorite-entry-dock">
              <button type="button" className="favorite-entry-action" aria-haspopup="dialog"
                aria-label={`给「${experienceName(item)}」的原探索作者写信`} onClick={cardConsult}>
                <Icon name="edit" size={15} /><span>写信</span>
              </button>
            </div>}
          </div> : postcards ? <>
            <PersonCard item={item} idPrefix={listId} onOpen={() => read(target)}
              footer={{
                label: [itemSaved ? "已收藏" : "", target.title, date, count].filter(Boolean).join("，"),
                content: <>
                  <span>{target.title}{count && <small> · {count}</small>}</span>
                  <span className="revisit-postcard-date">
                    {itemSaved && <Icon name="bookmark" size={11} className="revisit-pin-mark" />}
                    <time dateTime={time.toISOString()}>{date}</time>
                  </span>
                </>,
              }} />
            {cardConsult && <button type="button" className="revisit-postcard-consult" aria-haspopup="dialog"
              aria-label={`给「${experienceName(item)}」的原探索作者写信`} onClick={cardConsult}>
              <Icon name="edit" size={12} /><span>写信</span>
            </button>}
          </> : <button type="button" className="revisit-row paper-index-item" aria-pressed={split ? active : undefined}
            aria-controls={split ? readerId : undefined} onClick={() => read(target)}>
            <Portrait item={item} className="revisit-avatar" />
            <span className="revisit-row-caption">
              <span className="revisit-row-top">
                <strong>{name}</strong>
                <span className="revisit-row-meta">
                  {itemSaved && <Icon name="bookmark" size={11} className="revisit-pin-mark" />}
                  <time dateTime={time.toISOString()}>{date}</time>
                </span>
              </span>
              <span className="revisit-row-sub">
                <span className="revisit-row-title">{compact ? ticketNote || target.title : target.title}</span>
                {!compact && count && <span className="revisit-row-count"> · {count}</span>}
              </span>
            </span>
            <Icon name={active ? "check" : "chevron"} size={14} />
          </button>}
        </li>;
      })}
    </ul>;
  }

  return <div className="revisit-people" ref={root} data-layout={presentation} data-reading={compact && Boolean(person) || undefined}
    onKeyDown={(event) => {
      if (split || !person || event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      back();
    }}>
    {(!compact || !person) && <StudioSectionHeader
      kicker="02 · 档案"
      title="我看过的人"
      subtitle={displayTotal > 0 ? `在画布里读过的经历记录 · ${displayTotal} 位人物` : "在探索里打开过的人物，会出现在这里"}
    >
      {!compact && <PaperSwitch label="人物阅读布局" value={layout} options={layouts} onChange={switchLayout} />}
    </StudioSectionHeader>}
    <div className="revisit-content favorites-body" ref={content}>
      {!people.length ? <div className="favorites-empty" role="status">
        <span className="favorite-entry-icon"><Icon name="user" size={16} /></span>
        <p>{loading ? "正在打开浏览记录…" : hasMore ? "最近的浏览在当前版本不可见。" : "在探索里打开过的人物，会出现在这里。"}</p>
        {!loading && hasMore && onLoadMore && <button type="button" className="paper-action" disabled={loadingMore}
          onClick={onLoadMore}>{loadingMore ? "正在读取更早记录…" : "加载更早的记录"}</button>}
      </div> : <div className="revisit-views">
        {(!person || split) && <div className="revisit-rail">
          {partition.allPinnedCount > 0 && <div className="revisit-group is-pinned">
            <div className="revisit-group-head">
              <button type="button" className="revisit-group-toggle" aria-expanded={pinnedOpen} aria-controls={pinnedGroupId}
                onClick={() => setPinnedOpen((open) => !open)}>
                <Icon name="bookmark" size={12} className="revisit-pin-mark" />
                <span>已收藏</span>
                <span className="revisit-group-count">{partition.allPinnedCount}</span>
                <Icon name="chevron" size={12} className="revisit-group-chevron" />
              </button>
            </div>
            <Reveal id={pinnedGroupId} open={pinnedOpen}>
              <div className="revisit-group-body">
                {renderPersonList(partition.pinned, true)}
                {(partition.hiddenPinnedCount > 0 || pinnedExpanded) &&
                  partition.allPinnedCount > limits.pinned + limits.pinnedGrace && (
                  <div className="revisit-group-more">
                    <button type="button" className="paper-action is-quiet revisit-more-button"
                      onClick={() => setPinnedExpanded((expanded) => !expanded)}>
                      {pinnedExpanded ? "收起部分收藏" : `展开其余 ${partition.hiddenPinnedCount} 位收藏`}
                    </button>
                  </div>
                )}
              </div>
            </Reveal>
          </div>}
          {(partition.recent.length > 0 || partition.hasMoreRecent) && <div className="revisit-group is-recent">
            {partition.allPinnedCount > 0 && <div className="revisit-group-head">
              <p className="revisit-group-label">最近看过</p>
            </div>}
            {partition.recent.length > 0 && renderPersonList(partition.recent, false, recentListRef)}
            {partition.hasMoreRecent && <div className="revisit-more">
              <button type="button" className="paper-action revisit-more-button" disabled={loadingMore}
                onClick={(event) => handleLoadMore(event.detail === 0)}>
                {loadingMore ? "正在读取更早记录…"
                  : remainingCount ? `加载更多（还有 ${remainingCount} 位）` : "加载更多"}
              </button>
            </div>}
          </div>}
        </div>}
        {person && card && !split && !compact && <StudioReaderBack onBack={back} />}
        {person && card && <StudioReader id={readerId} label={split ? "人物详情预览" : "人物详情"} split={split} singlePane={compact} scrollRef={reader}
          paper={tones.get(person.visit.personKey)}
          onBack={compact ? back : undefined}
          person={{ name: experienceName(card.item), portrait: experienceAvatar(card.item.source.ref, card.item.personRef) }}
          phases={phases(person, card)}
          actions={(consult || onFavorite) && <>
            {consult && <button type="button" className="paper-action is-primary revisit-head-consult" aria-haspopup="dialog" aria-label="写消息给作者"
              onClick={() => consult()}>
              <Icon name="edit" size={14} /><span>{compact ? "写信" : "写消息给作者"}</span>
            </button>}
            {onFavorite && <FavoriteButton saved={isSaved(person, card.item)} label="收藏经历"
              onToggle={() => onFavorite(person, card.item)} />}
          </>}
          footer={<ExperienceAuthorFooter item={card.item} opening={opening} openError={openError}
            onConsult={consult && !compact ? () => consult() : undefined}
            highlightConsult={tutorialGuide === "author"} onOpenExploration={() => openExploration(person, card.item.id)} />}>
          <article className="experience-letter" data-favorite-quote={quoteSource}>
            <ExperienceDetailContent item={card.item} headingRef={heading} compact={compact} headingLeading={
              !split && card.item.personLabel && card.item.personLabel !== card.item.title &&
                <p className="revisit-person-note">{card.item.personLabel}</p>
            } />
          </article>
        </StudioReader>}
      </div>}
      <div className="experience-motion-origin" ref={motionOrigin} aria-hidden="true" inert />
    </div>
    <SyncNotice message={error} onRetry={onSync} />
    {consult && !consultationOpen && <FavoriteSelection key={JSON.stringify([activeKey, activeCardId])}
      canQuote={(target) => target === quoteSource} onQuote={(source, text, comment) => consult({ source, text, comment })} />}
  </div>;
}
