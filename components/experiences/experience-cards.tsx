"use client";

import type { NotebookCardAttributes } from "@/lib/client/notebook-source";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { experienceName, experiencePersonKey, type Experience, type ExperienceDraftPerson, type ExperienceGender, type ExperienceGroup } from "@/lib/experiences";
import { Icon } from "@/components/ui/icons";

export function experienceAvatar(sourceRef: string, gender?: ExperienceGender) {
  if (gender === "female") return "/avatars/line-bob.png";
  if (gender !== "male") return "/avatars/line-neutral.svg";
  let hash = 2166136261;
  for (const character of sourceRef) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return `/avatars/${["line-glasses", "line-waves"][hash % 2]}.png`;
}

export function Portrait({ item, className }: { item: Experience; className: string }) {
  return <PortraitImage sourceRef={item.source.ref} gender={item.gender} className={className} />;
}

export function PortraitImage({ sourceRef, gender, className, arrived }: {
  sourceRef: string; gender?: ExperienceGender; className: string; arrived?: boolean;
}) {
  return <img className={className} src={experienceAvatar(sourceRef, gender)} alt="" aria-hidden="true"
    data-arrived={arrived || undefined}
    loading="lazy" decoding="async" draggable={false} width={128} height={128} />;
}

export type DraftPerson = ExperienceDraftPerson & { sourceRef: string; nickname: string };
export const noDraftPeople: DraftPerson[] = [];
export const draftKey = (title: string) => "draft-path:" + title;
export const draftPersonKey = ({ sourceRef, personRef }: DraftPerson) => experiencePersonKey(sourceRef, personRef);
export const savedPersonKey = ({ source, personRef }: Experience) => experiencePersonKey(source.ref, personRef);

type PocketEntry = { person: DraftPerson; phase: "writing" | "filing" | "filed"; enter: boolean };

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

export function GroupCard({ group, items, draftPeople = noDraftPeople, snapshot, position, onOpen, idPrefix = "", notebookCard }: {
  group: ExperienceGroup; items: Experience[]; draftPeople?: DraftPerson[]; snapshot?: boolean; position: number; onOpen?: () => void; idPrefix?: string;
  notebookCard?: NotebookCardAttributes;
}) {
  const previewId = useId();
  const [pocket, setPocket] = useState(() => ({ items, draftPeople, entries: syncPocket([], items, draftPeople, snapshot) }));
  const pocketRef = useRef(pocket);
  pocketRef.current = pocket;
  useEffect(() => {
    const current = pocketRef.current;
    if (!(current.entries.length || draftPeople.length)) return;
    if (current.items === items && current.draftPeople === draftPeople) return;
    setPocket({ items, draftPeople, entries: syncPocket(current.entries, items, draftPeople) });
  }, [items, draftPeople]);
  const papers = pocket.entries.filter(({ phase }) => phase !== "filed");
  const [paper] = papers;
  const awaitingPortrait = new Set(papers.map(({ person }) => draftPersonKey(person)));
  const savedPortraits = items.filter((item) => !awaitingPortrait.has(savedPersonKey(item)));
  const draftPortraits = pocket.entries.filter(({ phase }) => phase === "filed").map(({ person }) => person);
  const portraitCount = savedPortraits.length + draftPortraits.length;
  const portraitCounts = useRef({ saved: savedPortraits.length, draft: draftPortraits.length });
  const savedArrived = Math.max(0, savedPortraits.length - portraitCounts.current.saved);
  const draftArrived = Math.max(0, draftPortraits.length - portraitCounts.current.draft);
  useEffect(() => {
    portraitCounts.current = { saved: savedPortraits.length, draft: draftPortraits.length };
  }, [savedPortraits.length, draftPortraits.length]);
  const drafting = !onOpen || draftPeople.length > 0 || papers.length > 0;
  const phrases = group.title.split(/(?<=[，；。！？])(?=[^，；。！？])/u);
  const previews = items.slice(0, 2).map(({ id, nickname, personLabel, tags, title, summary }) => ({
    id, nickname,
    clue: [personLabel, ...(tags ?? []), title, summary]
      .find((text) => text && text !== group.title && text !== nickname) ?? title,
  }));
  return <button className="postcard group-postcard" type="button" id={idPrefix + "category-" + group.id} {...notebookCard}
    data-paper={position % 3} data-tilt={position % 4 === 3 ? "left" : undefined}
    data-drawing={drafting || undefined} data-draft-entry={!onOpen || undefined} disabled={!onOpen}
    aria-label={onOpen ? group.title + "，" + items.length + " 位" : group.title + "，草稿"}
    aria-describedby={previews.length ? previewId : undefined} onClick={onOpen}>
    {paper && <span className="group-draft-pocket" aria-hidden="true">
      <span className="group-draft-pocket-tab" />
      <span key={draftPersonKey(paper.person)} className="group-draft-paper"
        data-slot={paper.person.index % 2} data-enter={paper.enter || undefined}>
        <span className="group-draft-paper-body" data-filing={paper.phase === "filing" || undefined}
          onAnimationEnd={(event) => {
            if (event.animationName !== "group-paper-file") return;
            const key = draftPersonKey(paper.person);
            setPocket((current) => {
              const saved = current.items.some((item) => savedPersonKey(item) === key);
              return { ...current, entries: current.entries.flatMap((entry) => draftPersonKey(entry.person) !== key ? [entry]
                : saved ? [] : [{ ...entry, phase: "filed" }]) };
            });
          }}>
          <PortraitImage sourceRef={paper.person.sourceRef} gender={paper.person.gender} className="group-draft-portrait" />
          <span className="group-draft-copy"><strong>{paper.person.nickname}</strong>
            {paper.person.personLabel && <span>{paper.person.personLabel}</span>}</span>
        </span>
      </span>
    </span>}
    <span className="group-card-body">
      <span className="group-card-preview-slot">
        <span className="group-card-portraits" aria-hidden="true">
          {savedPortraits.map(({ id, source, gender }, index) => <PortraitImage key={id} sourceRef={source.ref} gender={gender}
            className="group-card-portrait" arrived={savedArrived > 0 && index >= savedPortraits.length - savedArrived} />)}
          {draftPortraits.map((person, index) => <PortraitImage key={draftPersonKey(person)} sourceRef={person.sourceRef} gender={person.gender}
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
      {onOpen && <span className="group-card-link">{items.length === 1 ? "Ta走过的路" : "Ta们走过的路"} <Icon name="arrow" size={17} /></span>}
    </span>
  </button>;
}

export function PersonCard({ item, onOpen, idPrefix = "", notebookCard }: {
  item: Experience | DraftPerson; onOpen?: () => void; idPrefix?: string;
  notebookCard?: NotebookCardAttributes;
}) {
  const saved = "source" in item ? item : undefined;
  const name = saved ? experienceName(saved) : item.nickname;
  const sourceRef = "source" in item ? item.source.ref : item.sourceRef;
  return <button className="postcard person-postcard" type="button" id={saved ? idPrefix + "person-" + saved.id : undefined} {...notebookCard}
    data-drawing={!saved || undefined} data-draft-entry={!saved || undefined} disabled={!saved}
    aria-label={(saved ? "阅读" + name + "的经历" : name + "，草稿") + (item.personLabel ? "，" + item.personLabel : "")} onClick={onOpen}>
    <span className="person-postcard-content">
      <span className="person-postcard-front">
        <PortraitImage sourceRef={sourceRef} gender={item.gender} className="person-postcard-avatar" />
        <strong className="person-postcard-name">{name}</strong>
        {item.nickname && item.personLabel && <span className="person-postcard-label">{item.personLabel}</span>}
        {!!saved?.tags?.length && <span className="person-postcard-tags">{saved.tags.map((tag) => <span key={tag}>{tag}</span>)}</span>}
      </span>
      {saved && <span className="person-postcard-preview">
        <span className="person-preview-byline">
          <Portrait item={saved} className="person-preview-avatar" />
          <span>{name}{item.nickname && item.personLabel && <small>{item.personLabel}</small>}</span>
        </span>
        <span className="person-postcard-summary" data-notebook-quote={notebookCard?.["data-notebook-card"]}>{saved.summary}</span>
      </span>}
    </span>
    <span className="postcard-footer">{saved ? <>读这段经历 <Icon name="arrow" size={17} /></> : "草稿"}</span>
  </button>;
}

export function BackButton({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return <button className="text-button" type="button" onClick={onBack}>
    <span className="back-arrow"><Icon name="arrow" size={16} /></span>{children}
  </button>;
}
