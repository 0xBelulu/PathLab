"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { FavoritesPanel, type RevisitSection } from "@/components/favorites/favorites-panel";
import { FavoriteSelection } from "@/components/favorites/favorite-selection";
import { ConsultationDialog } from "@/components/favorites/consultation-dialog";
import { ViewedPeoplePanel, type RevisitLayout } from "@/components/favorites/viewed-people-panel";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { useFavorites } from "@/hooks/use-favorites";
import { useViewedPeople } from "@/hooks/use-viewed-people";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { consultationSourceUrl, type ConsultationQuote, type ConsultationTarget } from "@/lib/consultation";
import { experienceAvatar, experiencePersonKey, newExplorationTitle, type Experience, type ExperienceCollection } from "@/lib/experiences";
import { favoriteBodyLimit, favoriteQuoteLimit, type FavoriteCapture, type FavoriteTarget } from "@/lib/favorites";
import type { ModelCatalog, ModelSelection } from "@/lib/model-options";
import { viewedPerson } from "@/lib/revisit";

export function useWorkspaceFavorites({
  accountId, connected, enabled, conversationId, branchId = "original", experiences, title, question, ephemeral, suspended, deleted,
  demoPreview, onOpenExploration, consultation,
}: {
  accountId: string; connected: boolean; enabled: boolean; conversationId?: string;
  experiences?: ExperienceCollection; title: string; question?: string;
  branchId?: string; ephemeral?: boolean; suspended?: RefObject<boolean>; deleted?: RefObject<ReadonlySet<string>>;
  demoPreview?: (id: string) => CanvasSharePreview | undefined;
  consultation?: { modelCatalog: ModelCatalog; defaultSelection?: ModelSelection; onModelUse: () => void };
  onOpenExploration: (id: string, onOpened: () => void, onError: (message: string) => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<RevisitSection>("favorites");
  const [layout, setLayout] = useState<RevisitLayout>("cards");
  const [notice, setNotice] = useState<{ text: string; added?: string }>();
  const [letter, setLetter] = useState<{ key: string; target: ConsultationTarget; sourceUrl: string;
    open: boolean; incomingQuote?: ConsultationQuote }>();
  const [quoteChoice, setQuoteChoice] = useState<{ conversationId: string; branchId: string; quote: ConsultationQuote;
    authors: { item: Experience; url: string }[] }>();
  const tabRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const favorites = useFavorites(accountId, connected, open, { ephemeral, suspended });
  const viewed = useViewedPeople(accountId, connected, open && section === "people", { ephemeral, suspended, deleted });
  const saved = useMemo(() => new Map(favorites.entries.filter((entry) => entry.kind !== "quote" && entry.conversationId === conversationId)
    .map(({ target, id }) => [target, id])), [conversationId, favorites.entries]);
  const canSave = enabled && !favorites.loading && Boolean(conversationId);
  const explorationTarget = conversationId ? `exploration:${conversationId}` as const : undefined;
  const canConsult = consultation && !ephemeral;
  const authors = canConsult ? experiences?.items.flatMap((item) => {
    const url = consultationSourceUrl(item.source.url);
    return item.source.author?.trim() && url ? [{ item, url }] : [];
  }) ?? [] : [];

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function close() {
    setOpen(false);
    window.requestAnimationFrame(() => tabRef.current?.focus());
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
      entry.body = [person.summary, ...person.sections.map(({ heading, text }) => `## ${heading}\n\n${text}`)].join("\n\n");
      entry.attribution = [person.source.author, person.source.title].filter(Boolean).join(" · ").trim().slice(0, 500) || undefined;
      entry.portrait = experienceAvatar(person.source.ref, person.gender);
    }
    if (entry.kind === "note" && note) entry.body = note.content.trim();
    if ((entry.body?.length ?? 0) > favoriteBodyLimit) {
      setNotice({ text: "正文过长，可以划选想保留的一段话。" });
      return;
    }
    const added = await favorites.add(entry);
    setNotice(added ? { text: entry.kind === "quote" ? "摘录已收藏" : "已收藏", added: added.id } : { text: "这条内容已收藏" });
  }

  function readPerson(cardId: string) {
    const item = experiences?.items.find(({ id }) => id === cardId);
    if (!enabled || !conversationId || !item) return;
    const visit = { conversationId, cardId, personKey: experiencePersonKey(item.source.ref, item.personRef), viewedAt: 0 };
    const person = viewedPerson(visit, title || newExplorationTitle, branchId, experiences);
    if (person) viewed.record(person, cardId);
  }

  function openOriginal(id: string, onError: (message: string) => void) {
    onOpenExploration(id, () => setOpen(false), onError);
  }

  function openLetter(target: ConsultationTarget, sourceUrl: string, incomingQuote?: ConsultationQuote) {
    if (deleted?.current.has(target.conversationId) || suspended?.current) return;
    const key = JSON.stringify([accountId, target.conversationId, target.branchId, target.cardId]);
    setLetter((previous) => ({ key, target: previous?.key === key ? previous.target : target, sourceUrl, open: true, incomingQuote }));
  }

  function quoteInLetter(source: FavoriteTarget, text: string, comment?: string) {
    if (!conversationId || !authors.length) return;
    const quote = { source, text, comment };
    const author = authors.find(({ item }) => source === `person:${item.id}`) ?? (authors.length === 1 ? authors[0] : undefined);
    if (author) openLetter({ conversationId, branchId, cardId: author.item.id }, author.url, quote);
    else setQuoteChoice({ conversationId, branchId, quote, authors });
  }

  return {
    open, tabRef, close,
    readPerson, forgetDemoVisit: viewed.forgetDemo,
    hide: () => setOpen(false),
    toggle: () => {
      if (open) close();
      else {
        setSection("favorites");
        setOpen(true);
        window.requestAnimationFrame(() => headingRef.current?.focus());
      }
    },
    exploration: explorationTarget && canSave ? {
      saved: saved.has(explorationTarget), onToggle: () => { void capture(explorationTarget); },
    } : undefined,
    gallery: canSave ? {
      saved, onSave: (target: `person:${string}` | `note:${string}`) => { void capture(target); },
    } : undefined,
    turnProps: { favoritesEnabled: canSave },
    panel: open && <FavoritesPanel accountId={accountId} connected={connected} demoPreview={demoPreview}
      entries={favorites.entries} loading={favorites.loading} pending={favorites.pendingCount} error={favorites.error} headingRef={headingRef}
      section={section} onSection={setSection} onOpenExploration={openOriginal} peopleView={`${layout}:${viewed.people.length > 0}`}
      people={section === "people" && <ViewedPeoplePanel people={viewed.people} loading={viewed.loading} error={viewed.error}
        layout={layout} onLayout={setLayout} onOpenExploration={openOriginal}
        consultationOpen={letter?.open} onConsult={canConsult ? openLetter : undefined}
        onRead={(person, cardId) => {
          if (person.visit.cardId !== cardId) viewed.record(person, cardId, person.visit.viewedAt);
        }}
        onSync={connected && !ephemeral ? () => { void viewed.refresh(); } : undefined}
        isSaved={(person, item) => favorites.entries.some((entry) => entry.kind === "person" &&
          entry.conversationId === person.visit.conversationId && entry.target === `person:${item.id}`)}
        onFavorite={favorites.loading ? undefined : (person, item) => {
          void capture(`person:${item.id}`, undefined, { id: person.visit.conversationId, title: person.title, person: item });
        }} />}
      onSync={connected && !ephemeral ? () => { void favorites.refresh(); } : undefined} onRemove={favorites.remove} />,
    feedback: <>
      {canSave && !open && !letter?.open && !quoteChoice && <FavoriteSelection key={JSON.stringify([conversationId, branchId])}
        onSave={(target, text) => { void capture(target, text); }} canQuote={() => authors.length > 0} onQuote={quoteInLetter} />}
      {quoteChoice && <ShareDialog title="引用到哪封信？" closeLabel="取消引用" onClose={() => setQuoteChoice(undefined)}>
        <ul className="consultation-targets">
          {quoteChoice.authors.map(({ item, url }) => <li key={item.id}>
            <button className="paper-index-item" type="button" onClick={() => {
              const { conversationId, branchId, quote } = quoteChoice;
              setQuoteChoice(undefined);
              openLetter({ conversationId, branchId, cardId: item.id }, url, quote);
            }}>
              <strong>{item.source.author}</strong>
              <span>{item.title}</span>
            </button>
          </li>)}
        </ul>
      </ShareDialog>}
      {letter && consultation && canConsult && <ConsultationDialog key={letter.key} target={letter.target}
        open={letter.open} sourceUrl={letter.sourceUrl} incomingQuote={letter.incomingQuote} {...consultation} accountId={accountId}
        connected={connected} onClose={() => setLetter((previous) => previous && { ...previous, open: false, incomingQuote: undefined })} />}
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
