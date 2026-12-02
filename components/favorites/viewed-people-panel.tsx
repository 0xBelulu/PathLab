"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { ExperienceAuthorFooter, ExperienceDetailContent } from "@/components/experiences/experience-detail";
import { BackButton, PersonCard, Portrait } from "@/components/experiences/experience-cards";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { ConsultationDialog } from "@/components/favorites/consultation-dialog";
import { Icon } from "@/components/ui/icons";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { experienceName, type Experience } from "@/lib/experiences";
import { personVisitKey, recentCard, revisitPersonTones, type ViewedCard, type ViewedPerson } from "@/lib/revisit";
import { consultationSourceUrl, type ConsultationTarget } from "@/lib/consultation";

const layouts = [{ value: "cards", label: "明信片" }, { value: "split", label: "同页阅读" }] as const;
export type RevisitLayout = typeof layouts[number]["value"];
const dateFormat = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });
const phaseLabels = {
  mirror: { label: "当时", ariaLabel: "当时怎么卡住" },
  solution: { label: "后来", ariaLabel: "后来怎么走" },
  general: { label: "经历" },
};

export function ViewedPeoplePanel({ people, loading, error, layout, onLayout, onRead, onSync, onOpenExploration, onFavorite, isSaved, consultation }: {
  people: ViewedPerson[]; loading: boolean; error: string; layout: RevisitLayout;
  onLayout: (layout: RevisitLayout) => void;
  onRead: (person: ViewedPerson, cardId: string) => void;
  onSync?: () => void;
  onOpenExploration: (id: string, onError: (message: string) => void) => void;
  onFavorite?: (person: ViewedPerson, item: Experience) => void;
  isSaved: (person: ViewedPerson, item: Experience) => boolean;
  consultation?: Pick<ComponentProps<typeof ConsultationDialog>, "accountId" | "connected" | "modelCatalog" | "defaultSelection" | "onModelUse">;
}) {
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const postcardScroll = useRef(0);
  const listId = useId();
  const readerId = useId();
  const previousPortraits = useRef<Map<string, DOMRect> | undefined>(undefined);
  const [selection, setSelection] = useState<{ key: string; cardId: string; postcardOpen: boolean }>();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const [letter, setLetter] = useState<{ key: string; target: ConsultationTarget; author: string; sourceUrl: string; open: boolean }>();
  const tones = useMemo(() => revisitPersonTones(people), [people]);
  const split = layout === "split";
  const selected = selection && people.find(({ visit }) => personVisitKey(visit) === selection.key);
  const postcardPerson = selection?.postcardOpen ? selected : undefined;
  const person = split ? selected ?? people[0] : postcardPerson;
  const card = person && ((selected && person.cards.find(({ item }) => item.id === selection?.cardId)) || recentCard(person));
  const activeKey = person && personVisitKey(person.visit);
  const activeCardId = card?.item.id;
  const author = card?.item.source.author?.trim();
  const authorSource = card && consultationSourceUrl(card.item.source.url);

  function openLetter(target: ViewedPerson, item: Experience, author: string, sourceUrl: string) {
    const { conversationId } = target.visit;
    const key = JSON.stringify([conversationId, target.branchId, item.id]);
    setLetter((previous) => previous?.key === key ? { ...previous, open: true }
      : { key, target: { conversationId, branchId: target.branchId, cardId: item.id }, author, sourceUrl, open: true });
  }

  useLayoutEffect(() => {
    if (split && reader.current) reader.current.scrollTop = 0;
  }, [split, activeKey, activeCardId]);

  function portraits() {
    return [...(root.current?.querySelectorAll<HTMLElement>("[data-revisit-portrait]") ?? [])]
      .flatMap((slot) => {
        const image = slot.querySelector<HTMLImageElement>(".person-postcard-avatar, .revisit-avatar, .letter-avatar");
        return image ? [{ key: slot.dataset.revisitPortrait!, image }] : [];
      });
  }

  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    const previous = previousPortraits.current;
    previousPortraits.current = undefined;
    if (!previous) return;
    const easing = "cubic-bezier(.22,.78,.24,1)";
    for (const { key, image } of portraits()) {
      const before = previous.get(key);
      const after = image.getBoundingClientRect();
      if (!before?.width || !after.width) continue;
      const x = before.left + before.width / 2 - after.left - after.width / 2;
      const y = before.top + before.height / 2 - after.top - after.height / 2;
      image.animate([{ transform: `translate(${x}px, ${y}px) scale(${before.width / after.width})` }, { transform: "none" }],
        { duration: 370, easing });
    }
    root.current?.querySelector(".revisit-reader")?.animate([
      { opacity: .65, translate: layout === "split" ? "10px 6px" : "-10px 6px" }, { opacity: 1, translate: "0 0" },
    ], { duration: 340, easing });
  }, [layout]);

  function switchLayout(next: RevisitLayout) {
    if (next === layout) return;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches && typeof Element.prototype.animate === "function") {
      previousPortraits.current = new Map(portraits().map(({ key, image }) => [key, image.getBoundingClientRect()]));
    }
    setSelection((current) => current?.postcardOpen ? { ...current, postcardOpen: false } : current);
    onLayout(next);
  }

  function read(target: ViewedPerson, cardId = recentCard(target).item.id, focus = true) {
    if (focus && !split) postcardScroll.current = content.current?.scrollTop ?? 0;
    setSelection({ key: personVisitKey(target.visit), cardId, postcardOpen: !split });
    setOpenError("");
    onRead(target, cardId);
    if (focus && !split) requestAnimationFrame(() => {
      if (content.current) content.current.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    });
  }

  function back() {
    const key = selection?.key;
    setSelection(undefined);
    setOpenError("");
    requestAnimationFrame(() => {
      if (content.current) content.current.scrollTop = postcardScroll.current;
      const row = [...(root.current?.querySelectorAll<HTMLElement>("[data-revisit-portrait]") ?? [])]
        .find((slot) => slot.dataset.revisitPortrait === key);
      row?.querySelector("button")?.focus({ preventScroll: true });
    });
  }

  function openExploration(target: ViewedPerson) {
    setOpening(true);
    setOpenError("");
    onOpenExploration(target.visit.conversationId, (message) => { setOpening(false); setOpenError(message); });
  }

  function phases(target: ViewedPerson, current: ViewedCard) {
    if (target.cards.length < 2) return;
    return <PaperSwitch label="经历段落" value={current.item.id}
      options={target.cards.map(({ item, role }) => ({ value: item.id, ...phaseLabels[role] }))}
      onChange={(id) => { if (id !== current.item.id) read(target, id, false); }} />;
  }

  return <div className="revisit-people" ref={root} data-layout={layout}
    onKeyDown={(event) => {
      if (split || !person || event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      back();
    }}>
    <div className="revisit-toolbar">
      {!split && card
        ? <div className="revisit-reader-back"><BackButton onBack={back}>返回列表</BackButton></div>
        : people.length > 0 && <p>{people.length} 位人物</p>}
      <PaperSwitch label="回看布局" value={layout} options={layouts} onChange={switchLayout} />
    </div>
    <div className="revisit-content favorites-body" ref={content}>
      {error && <p className="favorite-status" role="status">{error}{onSync &&
        <button className="text-button" type="button" onClick={onSync}>重试</button>}</p>}
      {!people.length ? <div className="favorites-empty" role="status">
        <span className="favorite-entry-icon"><Icon name="user" size={16} /></span>
        <p>{loading ? "正在打开浏览记录…" : "在探索里打开过的人物，会出现在这里。"}</p>
      </div> : <div className="revisit-views">
        {(!person || layout === "split") && <ul className={layout === "cards" ? "postcard-grid revisit-list" : "revisit-list"}
          aria-label="看过的人物">
          {people.map((target) => {
            const key = personVisitKey(target.visit);
            const { item } = recentCard(target);
            const time = new Date(target.visit.viewedAt);
            const date = dateFormat.format(time);
            const count = target.cards.length > 1 ? `${target.cards.length} 段经历` : "";
            const active = key === activeKey;
            return <li key={key} className="paper-tone" data-paper={tones.get(target.visit.personKey)} data-revisit-portrait={key}>
              {layout === "cards" ? <PersonCard item={item} idPrefix={listId} onOpen={() => read(target)}
                footer={{ label: [target.title, date, count].filter(Boolean).join("，"), content: <>
                  <span>{target.title}{count && <small>{count}</small>}</span><time dateTime={time.toISOString()}>{date}</time>
                </> }} /> : <button type="button" className="revisit-row paper-index-item" aria-pressed={active}
                  aria-controls={readerId} onClick={() => read(target)}>
                <Portrait item={item} className="revisit-avatar" />
                <span className="revisit-row-caption"><strong>{experienceName(item)}</strong><small>{target.title}</small>
                  <small><time dateTime={time.toISOString()}>{date}</time>{count && ` · ${count}`}</small></span>
                <Icon name={active ? "check" : "chevron"} size={14} />
              </button>}
            </li>;
          })}
        </ul>}
        {person && card && <section className={`revisit-reader paper-inset paper-tone ${split ? "revisit-preview-window" : "revisit-reader-letter"}`}
          id={readerId} aria-label={split ? "人物详情预览" : "人物详情"}
          data-paper={tones.get(person.visit.personKey)} data-revisit-portrait="reader">
          <header className="revisit-preview-head">
            <div className="revisit-preview-person">
              <Portrait item={card.item} className="letter-avatar" />
              <p className="letter-nickname" title={experienceName(card.item)}>{experienceName(card.item)}</p>
            </div>
            {phases(person, card)}
            {onFavorite && <FavoriteButton saved={isSaved(person, card.item)} label="收藏经历"
              onToggle={() => onFavorite(person, card.item)} />}
          </header>
          <div className="revisit-preview-scroll" ref={reader} tabIndex={split ? 0 : undefined} aria-label={split ? "预览正文" : undefined}>
            <article className="experience-letter">
              <ExperienceDetailContent item={card.item} headingRef={heading} headingLeading={
                !split && card.item.personLabel && <p className="revisit-person-note">{card.item.personLabel}</p>
              } />
            </article>
          </div>
          <ExperienceAuthorFooter item={card.item} opening={opening} openError={openError}
            onConsult={consultation && author && authorSource ? () => openLetter(person, card.item, author, authorSource) : undefined}
            onOpenExploration={() => openExploration(person)} />
        </section>}
      </div>}
    </div>
    {letter && consultation && <ConsultationDialog key={JSON.stringify([consultation.accountId, letter.key])} target={letter.target} author={letter.author}
      sourceUrl={letter.sourceUrl} open={letter.open} {...consultation}
      onClose={() => setLetter((previous) => previous && { ...previous, open: false })} />}
  </div>;
}
