"use client";


import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { experienceAvatar, experienceName, experiencePersonKey, type Experience, type ExperienceDraftPerson,
  type ExperienceGroup, type ExperienceRole } from "@/lib/experiences";
import { Icon } from "@/components/ui/icons";

export function Portrait({ item, className }: { item: Experience; className: string }) {
  return <PortraitImage sourceRef={item.source.ref} personRef={item.personRef} className={className} />;
}

function PortraitImage({ sourceRef, personRef, className, arrived }: {
  sourceRef: string; personRef?: string; className: string; arrived?: boolean;
}) {
  return <Image className={className} src={experienceAvatar(sourceRef, personRef)} alt="" aria-hidden="true"
    unoptimized data-arrived={arrived || undefined}
    loading="lazy" decoding="async" draggable={false} width={128} height={128} />;
}

export type DraftPerson = ExperienceDraftPerson & { sourceRef: string; nickname: string };
export const noDraftPeople: DraftPerson[] = [];
const postcardTones = ["sage", "apricot", "mist"] as const;
export const draftKey = (title: string) => "draft-path:" + title;
export const draftPersonKey = ({ sourceRef, personRef }: DraftPerson) => experiencePersonKey(sourceRef, personRef);
export const savedPersonKey = ({ source, personRef }: Experience) => experiencePersonKey(source.ref, personRef);

type PocketEntry = { person: DraftPerson; phase: "writing" | "filing" | "filed"; enter: boolean };
const filingTimeoutMs = 610; // group-paper-file (460ms) + 150ms

export function syncPocket(entries: PocketEntry[], items: Experience[], drafts: DraftPerson[], snapshot = false): PocketEntry[] {
  const saved = new Set(items.map(savedPersonKey));
  const incoming = new Map(drafts.map((person) => [draftPersonKey(person), person]));
  const next: PocketEntry[] = [];
  for (const entry of entries) {
    const key = draftPersonKey(entry.person);
    const draft = incoming.get(key);
    incoming.delete(key);
    if (draft) {
      const phase = draft.complete && entry.phase === "writing" ? "filing" : entry.phase;
      next.push({ ...entry, person: draft, phase });
    } else if (saved.has(key) && entry.phase !== "filed") {
      next.push({ ...entry, phase: "filing" });
    }
  }
  for (const person of incoming.values()) {
    const phase = person.complete ? (snapshot ? "filed" : "filing") : "writing";
    next.push({ person, phase, enter: !snapshot || next.some((entry) => entry.phase !== "filed") });
  }
  return next;
}

export function GroupCard({ group, items, draftPeople = noDraftPeople, snapshot, position, onOpen, idPrefix = "",
  navigationDisabled, highlighted }: {
  group: ExperienceGroup; items: Experience[]; draftPeople?: DraftPerson[]; snapshot?: boolean; position: number; onOpen?: () => void; idPrefix?: string;
  navigationDisabled?: boolean; highlighted?: boolean;
}) {
  const previewId = useId();
  const [pocket, setPocket] = useState(() => ({ items, draftPeople, entries: syncPocket([], items, draftPeople, snapshot) }));
  useEffect(() => {
    setPocket((current) => {
      if (!(current.entries.length || draftPeople.length) || (current.items === items && current.draftPeople === draftPeople)) return current;
      return { items, draftPeople, entries: syncPocket(current.entries, items, draftPeople) };
    });
  }, [items, draftPeople]);
  const papers = pocket.entries.filter(({ phase }) => phase !== "filed");
  const [paper] = papers;
  const filingKey = paper?.phase === "filing" ? draftPersonKey(paper.person) : undefined;
  const finishFiling = useCallback((key: string) => {
    setPocket((current) => {
      const index = current.entries.findIndex((entry) => entry.phase === "filing" && draftPersonKey(entry.person) === key);
      if (index < 0) return current;
      const entries = [...current.entries];
      if (current.items.some((item) => savedPersonKey(item) === key)) entries.splice(index, 1);
      else entries[index] = { ...entries[index], phase: "filed" };
      return { ...current, entries };
    });
  }, []);
  useEffect(() => {
    if (filingKey === undefined) return;
    const timer = setTimeout(() => finishFiling(filingKey), filingTimeoutMs);
    return () => clearTimeout(timer);
  }, [filingKey, finishFiling]);

  const awaitingPortrait = new Set(papers.map(({ person }) => draftPersonKey(person)));
  const savedPortraits = items.filter((item) => !awaitingPortrait.has(savedPersonKey(item)));
  const savedKeys = new Set(savedPortraits.map(savedPersonKey));
  const draftPortraits = pocket.entries.filter(({ person, phase }) => phase === "filed" && !savedKeys.has(draftPersonKey(person)))
    .map(({ person }) => person);
  const portraitCount = savedPortraits.length + draftPortraits.length;
  const portraitCounts = useRef({ saved: savedPortraits.length, draft: draftPortraits.length });
  const savedArrived = Math.max(0, savedPortraits.length - portraitCounts.current.saved);
  const draftArrived = Math.max(0, draftPortraits.length - portraitCounts.current.draft);
  useEffect(() => {
    portraitCounts.current = { saved: savedPortraits.length, draft: draftPortraits.length };
  }, [savedPortraits.length, draftPortraits.length]);
  const drafting = !onOpen || draftPeople.length > 0 || papers.length > 0;
  const pronoun = items.length === 1 ? "Ta" : "Ta们";
  const entryLabel = group.role === "mirror" ? `看看${pronoun}经历过什么`
    : group.role === "solution" ? `${pronoun}是怎么走出来的` : `${pronoun}走过的路`;
  const phrases = group.title.split(/(?<=[，；。！？])(?=[^，；。！？])/u);
  const previews = items.slice(0, 2).map(({ id, nickname, personLabel, tags, title, summary }) => ({
    id, nickname,
    clue: [personLabel, ...(tags ?? []), title, summary]
      .find((text) => text && text !== group.title && text !== nickname) ?? title,
  }));
  return <button className="postcard group-postcard paper-card paper-tone" type="button" id={idPrefix + "category-" + group.id}
    data-role={group.role} data-paper={postcardTones[position % postcardTones.length]} data-tilt={position % 4 === 3 ? "left" : undefined}
    data-drawing={drafting || undefined} data-draft-entry={!onOpen || undefined} disabled={!onOpen || navigationDisabled}
    data-tutorial-highlight={highlighted ? "target" : undefined}
    aria-label={onOpen ? group.title + "，" + items.length + " 位" : group.title + "，草稿"}
    aria-describedby={previews.length ? previewId : undefined} onClick={onOpen}>
    {paper && <span className="group-draft-pocket" aria-hidden="true">
      <span className="group-draft-pocket-tab" />
      <span key={draftPersonKey(paper.person)} className="group-draft-paper"
        data-slot={paper.person.index % 2} data-enter={paper.enter || undefined}>
        <span className="group-draft-paper-body" data-filing={paper.phase === "filing" || undefined}
          onAnimationEnd={(event) => {
            if (filingKey !== undefined && event.target === event.currentTarget && event.animationName === "group-paper-file") {
              finishFiling(filingKey);
            }
          }}>
          <PortraitImage sourceRef={paper.person.sourceRef} personRef={paper.person.personRef} className="group-draft-portrait" />
          <span className="group-draft-copy"><strong>{paper.person.nickname}</strong>
            {paper.person.personLabel && <span>{paper.person.personLabel}</span>}</span>
        </span>
      </span>
    </span>}
    <span className="group-card-body">
      <span className="group-card-preview-slot">
        <span className="group-card-portraits" aria-hidden="true">
          {savedPortraits.map(({ id, source, personRef }, index) => <PortraitImage key={id} sourceRef={source.ref} personRef={personRef}
            className="group-card-portrait" arrived={savedArrived > 0 && index >= savedPortraits.length - savedArrived} />)}
          {draftPortraits.map((person, index) => <PortraitImage key={draftPersonKey(person)} sourceRef={person.sourceRef} personRef={person.personRef}
            className="group-card-portrait" arrived={draftArrived > 0 && index >= draftPortraits.length - draftArrived} />)}
        </span>
        {!!previews.length && <>
          <span className="group-card-preview" aria-hidden="true">
            {previews.map(({ id, nickname, clue }) => <span className="group-card-preview-row" key={id}>
              {nickname && <strong>{nickname}</strong>}
              <span>{clue}</span>
            </span>)}
          </span>
          <span id={previewId} hidden>{previews.map(({ nickname, clue }) => nickname ? `${nickname}，${clue}` : clue).join("。")}</span>
        </>}
      </span>
      <span className="group-card-title">{phrases.map((phrase, index) => <span key={index}>{phrase}</span>)}</span>
    </span>
    <span className="postcard-footer">
      <span className="group-card-count" key={portraitCount} data-bump={savedArrived + draftArrived > 0 ? "" : undefined}>{portraitCount} 位</span>
      {onOpen && <span className="group-card-link">{entryLabel} <Icon name="arrow" size={17} /></span>}
    </span>
  </button>;
}

export function PersonCard({ item, role, paired, onOpen, idPrefix = "", favoritesEnabled, navigationDisabled, highlighted, footer }: {
  item: Experience | DraftPerson; onOpen?: () => void; idPrefix?: string;
  role?: ExperienceRole; paired?: boolean;
  favoritesEnabled?: boolean;
  navigationDisabled?: boolean; highlighted?: boolean;
  footer?: { content: ReactNode; label: string };
}) {
  const saved = "source" in item ? item : undefined;
  const name = saved ? experienceName(saved) : item.nickname;
  const sourceRef = "source" in item ? item.source.ref : item.sourceRef;
  const pairNote = paired ? (role === "mirror" ? "后来走出来了" : "有早期处境") : "";
  return <button className="postcard person-postcard paper-card paper-inset paper-tone" type="button" id={saved ? idPrefix + "person-" + saved.id : undefined}
    data-role={role} data-drawing={!saved || undefined} data-draft-entry={!saved || undefined} disabled={!saved || navigationDisabled}
    data-tutorial-highlight={highlighted ? "target" : undefined}
    aria-label={(saved ? "阅读" + name + "的经历" : name + "，草稿") +
      (item.personLabel ? "，" + item.personLabel : "") + (pairNote ? "，" + pairNote : "") + (footer ? "，" + footer.label : "")} onClick={onOpen}>
    <span className="person-postcard-content">
      <span className="person-postcard-front">
        <PortraitImage sourceRef={sourceRef} personRef={item.personRef} className="person-postcard-avatar" />
        <strong className="person-postcard-name">{name}</strong>
        {item.nickname && item.personLabel && <span className="person-postcard-label">{item.personLabel}</span>}
        {!!saved?.tags?.length && <span className="person-postcard-tags">{saved.tags.map((tag) => <span key={tag}>{tag}</span>)}</span>}
      </span>
      {saved && <span className="person-postcard-preview">
        <span className="person-preview-byline">
          <Portrait item={saved} className="person-preview-avatar" />
          <span>{name}{item.nickname && item.personLabel && <small>{item.personLabel}</small>}</span>
        </span>
        <span className="person-postcard-summary" data-favorite-quote={favoritesEnabled ? `person:${saved.id}` : undefined}>{saved.summary}</span>
      </span>}
    </span>
    <span className="postcard-footer">{footer ? footer.content : pairNote ? <>
      <span className="person-cross-note">{pairNote}</span>
      <span className="person-card-link">读这段经历 <Icon name="arrow" size={17} /></span>
    </> : saved ? <>读这段经历 <Icon name="arrow" size={17} /></> : "草稿"}</span>
  </button>;
}

export function BackButton({ onBack, children, disabled, highlighted }: {
  onBack: () => void; children: ReactNode; disabled?: boolean; highlighted?: boolean;
}) {
  return <button className="text-button" type="button" onClick={onBack} disabled={disabled}
    data-tutorial-highlight={highlighted ? "target" : undefined}>
    <span className="back-arrow"><Icon name="arrow" size={16} /></span>{children}
  </button>;
}
