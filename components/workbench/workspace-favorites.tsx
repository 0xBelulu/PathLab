"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { FavoritesPanel, type RevisitSection } from "@/components/favorites/favorites-panel";
import { FavoriteSelection } from "@/components/favorites/favorite-selection";
import { ConsultationDialog } from "@/components/favorites/consultation-dialog";
import { LettersPanel } from "@/components/favorites/letters-panel";
import { ViewedPeoplePanel, type RevisitLayout } from "@/components/favorites/viewed-people-panel";
import { GroupChat } from "@/components/favorites/group-chat";
import { StudioAvatar } from "@/components/favorites/studio-avatar";
import { useConsultations } from "@/hooks/use-consultations";
import { useFavorites } from "@/hooks/use-favorites";
import { useGroupChatIndex } from "@/hooks/use-group-chat-index";
import { useViewedPeople } from "@/hooks/use-viewed-people";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { localConversation } from "@/lib/client/local-history";
import { consultationSourceUrl, type ConsultationQuote, type ConsultationTarget } from "@/lib/consultation";
import type { MessageQuote } from "@/lib/message-quotes";
import { experienceAvatar, experiencePersonKey, newExplorationTitle, type Experience, type ExperienceCollection } from "@/lib/experiences";
import { favoriteBodyLimit, favoriteExperienceBody, favoriteQuoteLimit, type FavoriteCapture, type FavoriteEntry, type FavoriteTarget } from "@/lib/favorites";
import type { ModelCatalog, ModelSelection } from "@/lib/model-options";
import type { ConversationDetail } from "@/lib/probe-events";
import type { KanshanAvatarVariant } from "@/lib/person-avatars";
import type { RevisitTarget } from "@/lib/client/experience-view";
import { viewedPerson, type ViewedPerson } from "@/lib/revisit";
import { tutorialModel, tutorialReasoningTarget } from "@/lib/client/tutorial-lesson";

export function useWorkspaceFavorites({
  accountId, avatar, savingAvatar, onSaveAvatar, initiallyOpen = false, visible,
  connected, enabled, conversationId, branchId = "original", experiences, title, question, ephemeral, suspended, deleted,
  demoPreview, demoConsultation, demoGroupChat, onOpenExploration, onShareExploration, consultation, onQuoteToExploration, onStudioInflow,
}: {
  accountId: string; connected: boolean; enabled: boolean; conversationId?: string;
  initiallyOpen?: boolean; visible: boolean;
  avatar?: KanshanAvatarVariant; savingAvatar?: boolean; onSaveAvatar?: (avatar: KanshanAvatarVariant) => Promise<void> | void;
  experiences?: ExperienceCollection; title: string; question?: string;
  branchId?: string; ephemeral?: boolean; suspended?: RefObject<boolean>; deleted?: RefObject<ReadonlySet<string>>;
  demoPreview?: (id: string) => CanvasSharePreview | undefined;
  demoConsultation?: { cardId?: string; onComplete: () => void };
  demoGroupChat?: (people: readonly ViewedPerson[]) => ReactNode;
  consultation?: { modelCatalog: ModelCatalog; defaultSelection?: ModelSelection; onModelUse: () => void };
  onQuoteToExploration?: (quote: MessageQuote) => void;
  onShareExploration?: (id: string) => void;
  onStudioInflow?: () => void;
  onOpenExploration: (id: string, onOpened: () => void, onError: (message: string) => void, target?: RevisitTarget) => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [section, setSection] = useState<RevisitSection>("favorites");
  const [layout, setLayout] = useState<RevisitLayout>(demoConsultation ? "split" : "cards");
  const [readingDemoPerson, setReadingDemoPerson] = useState(false);
  const [notice, setNotice] = useState<{ text: string; added?: string }>();
  const [letter, setLetter] = useState<{ key: string; target: ConsultationTarget; sourceUrl: string;
    open: boolean; incomingQuote?: ConsultationQuote }>();
  const tabRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | undefined>(undefined);
  const favorites = useFavorites(accountId, connected, open, { ephemeral, suspended });
  const favoritePersonTargets = useMemo(() => new Set(
    favorites.entries.filter((entry) => entry.kind === "person")
      .map(({ conversationId, target }) => `${conversationId}\0${target.slice("person:".length)}`),
  ), [favorites.entries]);
  const groupChatVisible = open && section === "group-chat";
  const viewed = useViewedPeople(accountId, connected, open && (section === "people" || section === "group-chat"), {
    ephemeral, suspended, deleted, favoritePersonTargets, preload: open && connected && !ephemeral,
  });
  const groupChatIndex = useGroupChatIndex(accountId, connected && !ephemeral && !suspended?.current, open, groupChatVisible);
  const consultations = useConsultations(accountId, connected, open && section === "letters", {
    ephemeral, suspended, deleted,
  });
  const saved = useMemo(() => new Map(favorites.entries.filter((entry) => entry.kind !== "quote" && entry.conversationId === conversationId)
    .map(({ target, id }) => [target, id])), [conversationId, favorites.entries]);
  const canSave = enabled && !favorites.loading && Boolean(conversationId);
  const explorationTarget = conversationId ? `exploration:${conversationId}` as const : undefined;
  const demoPerson = demoConsultation?.cardId ? viewed.people.find(({ cards }) =>
    cards.some(({ item }) => item.id === demoConsultation.cardId)) : undefined;
  const letterConsultation = ephemeral ? demoConsultation && demoPerson && {
    modelCatalog: { models: [tutorialModel] }, defaultSelection: { modelId: tutorialModel.id, reasoningLevel: tutorialReasoningTarget },
    tutorial: demoConsultation.onComplete,
  } : consultation;
  const people = demoConsultation ? demoPerson ? [demoPerson] : [] : viewed.people;
  const demoGuide = demoPerson ? layout === "split" || readingDemoPerson ? "author" : "person" : undefined;
  const revisitStep: "revisit" | "people" | "loading" | "person" | "author" = !open ? "revisit"
    : section !== "people" ? "people" : demoGuide ?? "loading";

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function hide() {
    setOpen(false);
    setReadingDemoPerson(false);
    opener.current = undefined;
  }

  function close() {
    const trigger = opener.current;
    hide();
    window.requestAnimationFrame(() => (trigger?.isConnected ? trigger : tabRef.current)?.focus({ preventScroll: true }));
  }

  function show(next: RevisitSection, trigger?: HTMLButtonElement) {
    opener.current = trigger;
    setSection(next);
    setOpen(true);
    window.requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  }

  async function capture(target: FavoriteTarget, quote?: string, from?: { id: string; title: string; person: Experience }) {
    const id = from?.id ?? conversationId;
    if (!id || (from ? favorites.loading || deleted?.current.has(id) : !canSave) || suspended?.current) return;
    const existingId = quote === undefined && (from
      ? favorites.entries.find((entry) => entry.kind === "person" && entry.conversationId === id && entry.target === target)?.id
      : saved.get(target));
    if (existingId) {
      await favorites.remove(existingId);
      setNotice({ text: "已取消收藏" });
      return;
    }
    if (quote !== undefined && quote.length > favoriteQuoteLimit) {
      setNotice({ text: `一次最多收藏 ${favoriteQuoteLimit} 字，请缩短选区。` });
      return;
    }
    const exploration = (from?.title ?? title).trim().slice(0, 100) || newExplorationTitle;
    const targetId = target.slice(target.indexOf(":") + 1);
    const person = from?.person ?? (target.startsWith("person:") ? experiences?.items.find((item) => item.id === targetId) : undefined);
    const note = target.startsWith("note:") ? experiences?.notes?.find((item) => item.id === targetId) : undefined;
    const source = person ?? note;
    const isExploration = target.startsWith("exploration:");
    if (!source && !isExploration && !target.startsWith("reply:")) return;
    if (quote === undefined && !source && !isExploration) return;
    const entry: FavoriteCapture = {
      conversationId: id, exploration, target, kind: quote !== undefined ? "quote" : person ? "person" : note ? "note" : "exploration",
      title: (source?.title ?? (isExploration ? exploration : "Agent 回复")).trim().slice(0, 240),
      text: (quote ?? person?.summary ?? (isExploration ? question ?? experiences?.query : "") ?? "").trim().slice(0, favoriteQuoteLimit),
    };
    if (entry.kind === "person" && person) {
      entry.body = favoriteExperienceBody(person);
      entry.attribution = [person.source.author, person.source.title].filter(Boolean).join(" · ").trim().slice(0, 500) || undefined;
      entry.portrait = experienceAvatar(person.source.ref, person.personRef);
    }
    if (entry.kind === "note" && note) entry.body = note.content.trim();
    if ((entry.body?.length ?? 0) > favoriteBodyLimit) {
      setNotice({ text: "正文过长，可以划选想保留的一段话。" });
      return;
    }
    const added = await favorites.add(entry);
    if (added) onStudioInflow?.();
    setNotice(added ? { text: entry.kind === "quote" ? "摘录已收藏" : "已收藏", added: added.id } : { text: "这条内容已收藏" });
  }

  function readPerson(cardId: string) {
    const item = experiences?.items.find(({ id }) => id === cardId);
    if (!enabled || !conversationId || !item) return;
    const visit = { conversationId, cardId, personKey: experiencePersonKey(item.source.ref, item.personRef), viewedAt: 0 };
    const person = viewedPerson(visit, title || newExplorationTitle, branchId, experiences);
    if (person) void viewed.record(person, cardId).then((added) => {
      if (added && !deleted?.current.has(conversationId)) onStudioInflow?.();
    });
  }

  function openOriginal(id: string, onError: (message: string) => void, target?: RevisitTarget) {
    onOpenExploration(id, () => { setOpen(false); setReadingDemoPerson(false); }, onError, target);
  }

  function openLetter(target: ConsultationTarget, sourceUrl: string, incomingQuote?: ConsultationQuote) {
    if (deleted?.current.has(target.conversationId) || suspended?.current) return;
    const key = JSON.stringify([accountId, target.conversationId, target.branchId, target.cardId]);
    setLetter((previous) => ({ key, target: previous?.key === key ? previous.target : target, sourceUrl, open: true, incomingQuote }));
  }

  function findFavoritePerson(entry: FavoriteEntry) {
    const cardId = entry.target.slice("person:".length);
    const fromLive = entry.conversationId === conversationId ? experiences?.items.find(({ id }) => id === cardId) : undefined;
    return fromLive ?? people
      .filter(({ visit }) => visit.conversationId === entry.conversationId)
      .flatMap(({ cards }) => cards)
      .find(({ item }) => item.id === cardId)?.item;
  }

  async function consultFavorite(entry: FavoriteEntry): Promise<string | void> {
    if (entry.kind !== "person" || !letterConsultation || suspended?.current) return;
    if (deleted?.current.has(entry.conversationId)) return "原探索已删除，这条收藏仅保留当时保存的正文。";
    const cardId = entry.target.slice("person:".length);
    const resolveItems = (items: Experience[] | undefined, targetBranch: string) => {
      const card = items?.find(({ id }) => id === cardId);
      const sourceUrl = card && card.source.author?.trim() ? consultationSourceUrl(card.source.url) : undefined;
      return card && sourceUrl ? { target: { conversationId: entry.conversationId, branchId: targetBranch, cardId }, sourceUrl } : undefined;
    };
    const fromLive = entry.conversationId === conversationId ? resolveItems(experiences?.items, branchId) : undefined;
    const immediate = fromLive ?? people
      .filter((item) => item.visit.conversationId === entry.conversationId)
      .map((item) => resolveItems(item.cards.map(({ item: card }) => card), item.branchId))
      .find(Boolean);
    if (immediate) {
      openLetter(immediate.target, immediate.sourceUrl);
      return;
    }
    const local = !ephemeral ? await localConversation(accountId, entry.conversationId).catch(() => undefined) : undefined;
    const resolvedLocal = local && resolveItems(local.experiences?.items, local.branchId ?? "original");
    if (!connected || ephemeral) {
      if (resolvedLocal) {
        openLetter(resolvedLocal.target, resolvedLocal.sourceUrl);
        return;
      }
      return ephemeral ? "当前演示仅支持从「我看过的人」写信。" : "离线时暂无法核对原探索，联网后再试。";
    }
    try {
      const { conversation } = await api<{ conversation: ConversationDetail }>(
        `/api/conversations?id=${encodeURIComponent(entry.conversationId)}`, undefined, "GET", accountId,
      );
      const resolved = resolveItems(conversation.experiences?.items, conversation.branchId ?? "original");
      if (!resolved) return "原探索当前版本已找不到这段经历，或缺少知乎原文链接。";
      openLetter(resolved.target, resolved.sourceUrl);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) {
        return "原探索已删除，这条收藏仅保留当时保存的正文。";
      }
      return error instanceof Error ? error.message : "暂时无法打开写信窗口，请稍后重试。";
    }
  }

  return {
    open, section, tabRef, close, revisitStep, consultationOpen: Boolean(letter?.open),
    readPerson, forgetDemoVisit: viewed.forgetDemo,
    consultPerson: enabled && conversationId && letterConsultation ? (item: Experience) => {
      const sourceUrl = item.source.author?.trim() ? consultationSourceUrl(item.source.url) : undefined;
      if (sourceUrl) openLetter({ conversationId, branchId, cardId: item.id }, sourceUrl);
    } : undefined,
    hide,
    openAvatar: onSaveAvatar && ((trigger: HTMLButtonElement) => show("my-avatar", trigger)),
    toggle: () => {
      if (open) close();
      else show("favorites");
    },
    exploration: explorationTarget && canSave ? {
      saved: saved.has(explorationTarget), onToggle: () => { void capture(explorationTarget); },
    } : undefined,
    gallery: canSave ? {
      saved, onSave: (target: `person:${string}` | `note:${string}`) => { void capture(target); },
    } : undefined,
    turnProps: { favoritesEnabled: canSave },
    panel: open && <FavoritesPanel accountId={accountId} connected={connected} demoPreview={demoPreview} ephemeral={ephemeral}
      visible={visible}
      entries={favorites.entries} loading={favorites.loading} error={favorites.error} headingRef={headingRef}
      section={section} onSection={(next) => {
        if (next === section) return;
        setSection(next);
        setReadingDemoPerson(false);
      }}
      onOpenExploration={openOriginal} onConsultFavorite={letterConsultation ? consultFavorite : undefined}
      onShareExploration={!ephemeral ? onShareExploration : undefined}
      findFavoritePerson={findFavoritePerson}
      isExplorationDeleted={(id) => Boolean(deleted?.current.has(id))}
      onLettersIntent={!ephemeral && connected ? consultations.preload : undefined}
      highlightPeople={Boolean(demoConsultation && section !== "people" && section !== "my-avatar")}
      highlightGroupChat={Boolean(demoGroupChat && section !== "group-chat" && section !== "my-avatar")}
      groupChat={groupChatVisible ? (demoGroupChat?.(viewed.people) ?? (!ephemeral ? <GroupChat key={accountId} accountId={accountId} connected={connected}
        indexState={groupChatIndex}
        people={viewed.people} loadingPeople={viewed.loading} peopleError={viewed.error}
        onRefreshPeople={viewed.refresh} onLoadMore={viewed.hasMore ? viewed.loadMore : undefined} loadingMore={viewed.loadingMore}
        preferredModelId={consultation?.defaultSelection?.modelId} onModelUse={consultation?.onModelUse} /> : undefined)) : undefined}
      myAvatar={onSaveAvatar && <StudioAvatar avatar={avatar} connected={connected}
        saving={savingAvatar} ephemeral={ephemeral} onSave={onSaveAvatar} />}
      letters={section === "letters" && <LettersPanel items={consultations.items} loading={consultations.loading}
        error={consultations.error} connected={connected}
        onOpen={(entry) => openLetter(entry.target, entry.sourceUrl)}
        onSync={connected && !ephemeral ? () => { void consultations.refresh(); } : undefined} />}
      people={section === "people" && <ViewedPeoplePanel people={people} loading={viewed.loading} error={viewed.error}
        toneSource={demoConsultation ? undefined : viewed.allVisits}
        hasMore={demoConsultation ? false : viewed.hasMore} loadingMore={demoConsultation ? false : viewed.loadingMore}
        totalCount={demoConsultation ? undefined : viewed.totalCount} onLoadMore={demoConsultation ? undefined : viewed.loadMore}
        layout={layout} onLayout={setLayout} onOpenExploration={openOriginal}
        tutorialGuide={demoGuide}
        onReaderChange={demoConsultation ? setReadingDemoPerson : undefined}
        consultationOpen={letter?.open} onConsult={letterConsultation ? openLetter : undefined}
        onRead={(person, cardId) => {
          if (person.visit.cardId !== cardId) void viewed.record(person, cardId, person.visit.viewedAt);
        }}
        onSync={connected && !ephemeral ? () => { void viewed.refresh(); } : undefined}
        isSaved={(person, item) => favorites.entries.some((entry) => entry.kind === "person" &&
          entry.conversationId === person.visit.conversationId && entry.target === `person:${item.id}`)}
        onFavorite={favorites.loading ? undefined : (person, item) => {
          void capture(`person:${item.id}`, undefined, { id: person.visit.conversationId, title: person.title, person: item });
        }} />}
      onSync={connected && !ephemeral ? () => { void favorites.refresh(); } : undefined} onRemove={favorites.remove} />,
    feedback: <>
      {enabled && !open && !letter?.open && (canSave || onQuoteToExploration) && <FavoriteSelection key={JSON.stringify([conversationId, branchId])}
        onSave={canSave ? (target, text) => { void capture(target, text); } : undefined}
        canQuote={(target) => !target.startsWith("exploration:")}
        onQuote={onQuoteToExploration && ((source, text, comment) => onQuoteToExploration({ source, text, comment }))} />}
      {letter && letterConsultation && <ConsultationDialog key={letter.key} target={letter.target}
        open={letter.open} sourceUrl={letter.sourceUrl} incomingQuote={letter.incomingQuote} {...letterConsultation} accountId={accountId}
        onTurnSaved={onStudioInflow}
        connected={connected} onClose={() => {
          setLetter((previous) => previous && { ...previous, open: false, incomingQuote: undefined });
          if (!ephemeral && open && section === "letters") void consultations.refresh();
        }} />}
      {notice && <div className="favorite-notice" key={notice.text}>
        <span role="status">{notice.text}</span>
        {notice.added && <button type="button" className="text-button" onClick={() => {
          if (notice.added) void favorites.remove(notice.added);
          setNotice({ text: "已撤销" });
        }}>撤销</button>}
      </div>}
    </>,
  };
}
