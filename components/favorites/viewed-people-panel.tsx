"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { ExperienceAuthorFooter, ExperienceDetail, ExperienceDetailContent } from "@/components/experiences/experience-detail";
import { PersonCard, Portrait } from "@/components/experiences/experience-cards";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { Icon } from "@/components/ui/icons";
import { PaperSwitch } from "@/components/ui/paper-switch";
import { experienceName, type Experience } from "@/lib/experiences";
import { personVisitKey, recentCard, type ViewedCard, type ViewedPerson } from "@/lib/revisit";

const layouts = [{ value: "cards", label: "明信片" }, { value: "split", label: "同页阅读" }] as const;
export type RevisitLayout = typeof layouts[number]["value"];
const dateFormat = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" });
const phaseLabels = { mirror: "当时怎么卡住", solution: "后来怎么走", general: "经历" };

function paperTone({ visit }: ViewedPerson) {
  let hash = 0;
  for (const character of visit.personKey) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return hash % 3;
}

export function ViewedPeoplePanel({ people, loading, error, layout, onLayout, onRead, onSync, onOpenExploration, onFavorite, isSaved }: {
  people: ViewedPerson[]; loading: boolean; error: string; layout: RevisitLayout;
  onLayout: (layout: RevisitLayout) => void;
  onRead: (person: ViewedPerson, cardId: string) => void;
  onSync?: () => void;
  onOpenExploration: (id: string, onError: (message: string) => void) => void;
  onFavorite?: (person: ViewedPerson, item: Experience) => void;
  isSaved: (person: ViewedPerson, item: Experience) => boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const listId = useId();
  const readerId = useId();
  const previousPortraits = useRef<Map<string, DOMRect> | undefined>(undefined);
  const [selection, setSelection] = useState<{ key: string; cardId: string; postcardOpen: boolean }>();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const selected = selection && people.find(({ visit }) => personVisitKey(visit) === selection.key);
  const postcardPerson = selection?.postcardOpen ? selected : undefined;
  const person = layout === "split" ? selected ?? people[0] : postcardPerson;
  const card = person && ((selected && person.cards.find(({ item }) => item.id === selection?.cardId)) || recentCard(person));
  const activeKey = person && personVisitKey(person.visit);
  const activeCardId = card?.item.id;

  useLayoutEffect(() => {
    if (layout === "split" && reader.current) reader.current.scrollTop = 0;
  }, [layout, activeKey, activeCardId]);

  function portraits() {
    return [...(root.current?.querySelectorAll<HTMLElement>("[data-revisit-portrait]") ?? [])]
      .flatMap((slot) => {
        const image = slot.querySelector<HTMLImageElement>(".person-postcard-avatar, .revisit-avatar, .letter-avatar");
        return image ? [{ key: slot.dataset.revisitPortrait!, image }] : [];
      });
  }

  useLayoutEffect(() => {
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
    setSelection({ key: personVisitKey(target.visit), cardId, postcardOpen: layout === "cards" });
    setOpenError("");
    onRead(target, cardId);
    if (focus && layout === "cards") requestAnimationFrame(() => heading.current?.focus());
  }

  function back() {
    const key = selection?.key;
    setSelection(undefined);
    setOpenError("");
    requestAnimationFrame(() => {
      const row = [...(root.current?.querySelectorAll<HTMLElement>("[data-revisit-portrait]") ?? [])]
        .find((slot) => slot.dataset.revisitPortrait === key);
      row?.querySelector("button")?.focus();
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
      options={target.cards.map(({ item, role }) => ({ value: item.id, label: phaseLabels[role] }))}
      onChange={(id) => { if (id !== current.item.id) read(target, id, false); }} />;
  }

  return <div className="revisit-people" ref={root} data-layout={layout}
    onKeyDown={(event) => {
      if (layout === "split" || !person || event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      back();
    }}>
    <div className="revisit-toolbar">
      <p>{people.length ? `${people.length} 位人物 · 最近看过` : ""}</p>
      <PaperSwitch label="回看布局" value={layout} options={layouts} onChange={switchLayout} />
    </div>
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
          return <li key={key} className="revisit-paper" data-paper={paperTone(target)} data-revisit-portrait={key}>
            {layout === "cards" ? <PersonCard item={item} idPrefix={listId} onOpen={() => read(target)}
              footer={{ label: [target.title, date, count].filter(Boolean).join("，"), content: <>
                <span>{target.title}{count && <small>{count}</small>}</span><time dateTime={time.toISOString()}>{date}</time>
              </> }} /> : <button type="button" className="revisit-row" aria-pressed={key === activeKey}
                aria-controls={readerId} onClick={() => read(target)}>
              <Portrait item={item} className="revisit-avatar" />
              <span className="revisit-row-caption"><strong>{experienceName(item)}</strong><small>{target.title}</small>
                <small><time dateTime={time.toISOString()}>{date}</time>{count && ` · ${count}`}</small></span>
              <Icon name="chevron" size={14} />
            </button>}
          </li>;
        })}
      </ul>}
      {person && card && (layout === "split" ? <section className="revisit-paper revisit-reader revisit-preview-window" id={readerId}
        aria-label="人物详情预览" data-paper={paperTone(person)} data-revisit-portrait="reader">
        <header className="revisit-preview-head">
          <div className="revisit-preview-person">
            <Portrait item={card.item} className="letter-avatar" />
            <p className="letter-nickname">{experienceName(card.item)}</p>
            <div className="revisit-preview-controls">
              {phases(person, card)}
              {onFavorite && <FavoriteButton saved={isSaved(person, card.item)} label="收藏经历"
                onToggle={() => onFavorite(person, card.item)} />}
            </div>
          </div>
        </header>
        <div className="revisit-preview-scroll-wrap">
          <div className="revisit-preview-scroll" ref={reader} tabIndex={0} aria-label="预览正文">
            <article className="experience-letter">
              <ExperienceDetailContent item={card.item} headingRef={heading} />
            </article>
          </div>
        </div>
        <ExperienceAuthorFooter item={card.item} opening={opening} openError={openError}
          onOpenExploration={() => openExploration(person)} />
      </section> : <section className="revisit-paper revisit-reader" id={readerId}
        aria-label="人物详情" data-paper={paperTone(person)} data-revisit-portrait="reader">
        <ExperienceDetail item={card.item} role={card.role} headingRef={heading} onBack={back}
          saveAction={onFavorite && <FavoriteButton saved={isSaved(person, card.item)} label="收藏经历"
            onToggle={() => onFavorite(person, card.item)} />}
          revisit={{ backLabel: "返回我看过的人", phases: phases(person, card) }} />
        <ExperienceAuthorFooter item={card.item} opening={opening} openError={openError}
          onOpenExploration={() => openExploration(person)} />
      </section>)}
    </div>}
  </div>;
}
