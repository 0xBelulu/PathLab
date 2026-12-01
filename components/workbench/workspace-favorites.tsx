"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { FavoritesPanel } from "@/components/favorites/favorites-panel";
import { FavoriteSelection } from "@/components/favorites/favorite-selection";
import { useFavorites } from "@/hooks/use-favorites";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { experienceAvatar, type ExperienceCollection } from "@/lib/experiences";
import { favoriteBodyLimit, favoriteQuoteLimit, type FavoriteCapture, type FavoriteTarget } from "@/lib/favorites";

export function useWorkspaceFavorites({
  accountId, connected, enabled, conversationId, experiences, title, question, ephemeral, suspended, demoPreview, onOpenExploration,
}: {
  accountId: string; connected: boolean; enabled: boolean; conversationId?: string;
  experiences?: ExperienceCollection; title: string; question?: string;
  ephemeral?: boolean; suspended?: RefObject<boolean>;
  demoPreview?: (id: string) => CanvasSharePreview | undefined;
  onOpenExploration: (id: string, onOpened: () => void, onError: (message: string) => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; added?: string }>();
  const tabRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const favorites = useFavorites(accountId, connected, open, { ephemeral, suspended });
  const saved = useMemo(() => new Map(favorites.entries.filter((entry) => entry.kind !== "quote" && entry.conversationId === conversationId)
    .map(({ target, id }) => [target, id])), [conversationId, favorites.entries]);
  const canSave = enabled && !favorites.loading && Boolean(conversationId);
  const explorationTarget = conversationId ? `exploration:${conversationId}` as const : undefined;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function close() {
    setOpen(false);
    window.requestAnimationFrame(() => tabRef.current?.focus());
  }

  async function capture(target: FavoriteTarget, quote?: string) {
    if (!canSave || !conversationId || suspended?.current) return;
    const existingId = quote === undefined && saved.get(target);
    if (existingId) {
      await favorites.remove(existingId);
      setNotice({ text: "已取消收藏" });
      return;
    }
    if (quote !== undefined && quote.length > favoriteQuoteLimit) {
      setNotice({ text: `一次最多收藏 ${favoriteQuoteLimit} 字，请缩短选区。` });
      return;
    }
    const exploration = title.trim().slice(0, 100) || "新探索";
    const id = target.slice(target.indexOf(":") + 1);
    const person = target.startsWith("person:") ? experiences?.items.find((item) => item.id === id) : undefined;
    const note = target.startsWith("note:") ? experiences?.notes?.find((item) => item.id === id) : undefined;
    const source = person ?? note;
    const isExploration = target.startsWith("exploration:");
    if (!source && !isExploration && !target.startsWith("reply:")) return;
    if (quote === undefined && !source && !isExploration) return;
    const entry: FavoriteCapture = {
      conversationId, exploration, target, kind: quote !== undefined ? "quote" : person ? "person" : note ? "note" : "exploration",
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

  return {
    open, tabRef, close,
    hide: () => setOpen(false),
    toggle: () => {
      if (open) close();
      else {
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
      onOpenExploration={(id, onError) => onOpenExploration(id, () => setOpen(false), onError)}
      onSync={connected && !ephemeral ? () => { void favorites.refresh(); } : undefined} onRemove={favorites.remove} />,
    feedback: <>
      {canSave && !open && <FavoriteSelection key={conversationId} onSave={(target, text) => { void capture(target, text); }} />}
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
