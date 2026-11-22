"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { experienceName, experiencePersonKey, type Experience, type ExperienceBlockRef, type ExperienceCollection,
  type ExperienceDraftPath, type ExperienceDraftPerson, type ExperienceGender, type ExperienceGroup } from "@/lib/experiences";
import type { CanvasQuestion, QuestionDraft } from "@/lib/canvas-interactions";
import type { CardDraftProgress } from "@/lib/probe-events";
import { CanvasContinuationCard, CanvasExperimentCard, CanvasQuestionCard, type CanvasInteractionProps } from "./canvas-interactions";
import { CanvasThoughtCard } from "./canvas-thought";
import { safeLink } from "./research-workspace";
import { Icon, type IconName } from "./icons";

export function experienceAvatar(sourceRef: string, gender?: ExperienceGender) {
  if (gender === "female") return "/avatars/line-bob.png";
  if (gender !== "male") return "/avatars/line-neutral.svg";
  let hash = 2166136261;
  for (const character of sourceRef) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return `/avatars/${["line-glasses", "line-waves"][hash % 2]}.png`;
}

function Portrait({ item, className }: { item: Experience; className: string }) {
  return <PortraitImage sourceRef={item.source.ref} gender={item.gender} className={className} />;
}

function PortraitImage({ sourceRef, gender, className, arrived }: {
  sourceRef: string; gender?: ExperienceGender; className: string; arrived?: boolean;
}) {
  return <img className={className} src={experienceAvatar(sourceRef, gender)} alt="" aria-hidden="true"
    data-arrived={arrived || undefined}
    loading="lazy" decoding="async" draggable={false} width={128} height={128} />;
}

type DraftPerson = ExperienceDraftPerson & { sourceRef: string; nickname: string };
const noDraftPeople: DraftPerson[] = [];
const draftKey = (title: string) => "draft-path:" + title;
const draftPersonKey = ({ sourceRef, personRef }: DraftPerson) => experiencePersonKey(sourceRef, personRef);
const savedPersonKey = ({ source, personRef }: Experience) => experiencePersonKey(source.ref, personRef);

function canvasDrafts(collection: ExperienceCollection, paths: ExperienceDraftPath[] = []) {
  const savedOrDrafted = new Set(collection.items.map(savedPersonKey));
  const byGroup = new Map<string, DraftPerson[]>();
  const newGroups = new Map<string, ExperienceGroup>();
  for (const { id, title, people } of paths) {
    const group = collection.groups.find((group) => id === undefined ? group.title === title : group.id === id);
    if (!group && (id !== undefined || !title)) continue;
    const groupId = group?.id ?? draftKey(title!);
    if (!group) newGroups.set(groupId, { id: groupId, title: title! });
    const visible = byGroup.get(groupId) ?? [];
    const remaining = 3 - collection.items.filter((item) => item.groupId === groupId).length;
    for (const person of people) {
      const { sourceRef, nickname } = person;
      if (visible.length >= remaining) break;
      if (!sourceRef || !nickname) continue;
      const draft = { ...person, sourceRef, nickname };
      const key = draftPersonKey(draft);
      if (savedOrDrafted.has(key)) continue;
      savedOrDrafted.add(key);
      visible.push(draft);
    }
    byGroup.set(groupId, visible);
  }
  return { byGroup, newGroups };
}

type PocketEntry = { person: DraftPerson; phase: "writing" | "filing" | "filed"; enter: boolean };

function syncPocket(entries: PocketEntry[], items: Experience[], drafts: DraftPerson[], snapshot = false): PocketEntry[] {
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

function GroupCard({ group, items, draftPeople = noDraftPeople, snapshot, position, onOpen }: {
  group: ExperienceGroup; items: Experience[]; draftPeople?: DraftPerson[]; snapshot?: boolean; position: number; onOpen?: () => void;
}) {
  const previewId = useId();
  const [pocket, setPocket] = useState(() => ({ items, draftPeople, entries: syncPocket([], items, draftPeople, snapshot) }));
  if ((pocket.entries.length || draftPeople.length) && (pocket.items !== items || pocket.draftPeople !== draftPeople)) {
    setPocket({ items, draftPeople, entries: syncPocket(pocket.entries, items, draftPeople) });
  }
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
  return <button className="postcard group-postcard" type="button" id={"category-" + group.id}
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

function PersonCard({ item, onOpen }: { item: Experience | DraftPerson; onOpen?: () => void }) {
  const saved = "source" in item ? item : undefined;
  const name = saved ? experienceName(saved) : item.nickname;
  const sourceRef = "source" in item ? item.source.ref : item.sourceRef;
  return <button className="postcard person-postcard" type="button" id={saved ? "person-" + saved.id : undefined}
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
        <span className="person-postcard-summary">{saved.summary}</span>
      </span>}
    </span>
    <span className="postcard-footer">{saved ? <>读这段经历 <Icon name="arrow" size={17} /></> : "草稿"}</span>
  </button>;
}

function BackButton({ onBack, children }: { onBack: () => void; children: React.ReactNode }) {
  return <button className="text-button" type="button" onClick={onBack}>
    <span className="back-arrow"><Icon name="arrow" size={16} /></span>{children}
  </button>;
}

function GroupPage({ group, items, draftPeople, headingRef, onBack, onRead }: {
  group: ExperienceGroup; items: Experience[]; draftPeople?: DraftPerson[]; headingRef: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void; onRead: (id: string) => void;
}) {
  return <div className="people-desk group-page">
    <nav className="group-page-nav"><BackButton onBack={onBack}>返回类别卡片</BackButton></nav>
    <header className="people-heading"><h1 tabIndex={-1} ref={headingRef}>{group.title}</h1></header>
    <div className="people-shelf-label">
      <span>{items.length} 位当事人</span>
      <span>昵称为代称，头像为插画</span>
    </div>
    <div className="postcard-grid">
      {[
        ...items.map((item) => <PersonCard key={item.id} item={item} onOpen={() => onRead(item.id)} />),
        ...(draftPeople ?? []).map((item) => <PersonCard key={draftPersonKey(item)} item={item} />),
      ]}
    </div>
  </div>;
}

function ExperienceDetail({ item, onBack, headingRef }: {
  item: Experience; onBack: () => void; headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  // 与搜索预览一致过滤非 http(s)/带凭证的链接；离线本机记录可被改写。
  const sourceHref = safeLink(item.source.url);
  return <article className="experience-letter">
    <nav className="letter-nav"><BackButton onBack={onBack}>返回人物卡片</BackButton>
      {sourceHref ? <a href={sourceHref} target="_blank" rel="noreferrer">知乎原文 <Icon name="external" size={13} /></a>
        : <span>知乎原文链接不可用</span>}</nav>
    <header className="letter-heading">
      <div className="letter-person"><Portrait item={item} className="letter-avatar" />
        <div>{item.nickname && <p className="letter-nickname">{item.nickname}<span>阅读昵称</span></p>}
          {item.nickname && item.personLabel && <p className="letter-person-description">{item.personLabel}</p>}
          <p className="letter-author">原文作者：{item.source.author || "知乎分享者"}
            {item.identity && <span>{item.identity}</span>}</p></div></div>
      <h1 tabIndex={-1} ref={headingRef}>{item.title}</h1>
      <p className="letter-intro">{item.summary}</p>
    </header>
    <aside className="letter-relevance"><span>为什么找到这段经历</span><p>{item.relevance}</p></aside>
    <div className="letter-body">{item.sections.map((section, index) => <section key={index}>
      <span className="letter-section-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      <h2>{section.heading}</h2><p>{section.text}</p>
    </section>)}</div>
    <footer className="letter-source">
      <p>整理自知乎分享，内容以来源实际交代的经历为限。</p>
      {sourceHref ? <a href={sourceHref} target="_blank" rel="noreferrer">{item.source.title} <Icon name="external" size={13} /></a>
        : <span>{item.source.title}</span>}
      <details><summary>查看来源摘录</summary><p>{item.source.excerpt}</p></details>
    </footer>
  </article>;
}

const canvasPreviews = [
  { icon: "branch", title: "一个念头", description: "挑个角度，聊聊你怎么看。" },
  { icon: "user", title: "别人的经历", description: "看看别人是怎么走过来的。" },
  { icon: "spark", title: "小实验", description: "调一调条件，看看会怎么变。" },
  { icon: "question", title: "一个问题", description: "补一句会影响走向的细节。" },
  { icon: "arrow", title: "继续探索", description: "顺着你在意的地方再走一步。" },
] satisfies { icon: IconName; title: string; description: string }[];
const previewSlots = [0, 1, 2];

function CanvasPreview({ preview, active }: { preview: typeof canvasPreviews[number]; active?: boolean }) {
  return <div className="canvas-preview" data-active={active || undefined}>
    <span className="canvas-preview-icon"><Icon name={preview.icon} size={19} /></span>
    <div className="canvas-preview-copy"><h2>{preview.title}</h2><p>{preview.description}</p></div>
  </div>;
}

function CanvasWaitHead({ activity, count }: { activity: string; count?: number }) {
  return <div className="canvas-wait-head">
    <span className="canvas-wait-signal" aria-hidden="true" />
    <p className="canvas-wait-status" role="status">{activity}
      <span className="canvas-wait-dots" aria-hidden="true"><i /><i /><i /></span>
    </p>
    {count !== undefined && <span className="canvas-live-count" key={count}>已放好 {count} 张</span>}
  </div>;
}

type CanvasDraftKind = "question" | "thought" | "experiment" | "continuation";
type CanvasDraft = { kind: CanvasDraftKind; key: string; beforeGroups: boolean };

function fallbackDraftKind(progress?: CardDraftProgress): Exclude<CanvasDraftKind, "continuation"> | undefined {
  if (!progress || progress.operation === "update" || progress.operation === "remove" || progress.operation === "layout") return;
  const { operation, thoughts, questions, experiments, groups, people } = progress;
  return operation === "thoughts"
    || (!operation && thoughts && !questions && !experiments && !groups && !people) ? "thought"
    : operation === "questions"
      || (!operation && questions && !experiments && !groups && !people) ? "question"
      : operation === "experiments" || (!operation && experiments) ? "experiment"
        : undefined;
}

function CanvasDraftCard({ kind }: { kind: CanvasDraftKind }) {
  if (kind === "question") {
    return <section className="canvas-exhibit canvas-question canvas-draft-card" data-kind="question" aria-hidden="true">
      <span className="canvas-exhibit-caption"><Icon name="question" size={14} />留给你的问题</span>
      <div className="canvas-question-body">
        <span className="canvas-draft-title" />
        <span className="canvas-draft-lines" aria-hidden="true"><i /><i /><i /></span>
      </div>
    </section>;
  }
  if (kind === "thought") {
    return <section className="canvas-exhibit canvas-thought canvas-draft-card" data-kind="thought" aria-hidden="true">
      <div className="thought-layout">
        <header className="thought-heading">
          <div className="thought-folio">
            <span className="thought-masthead">想和你分享一个念头</span>
            <div className="thought-illustration" aria-hidden="true">
              <span className="thought-planet" /><span className="thought-orbit" /><span className="thought-orbit" />
              <span className="thought-satellite" />
            </div>
          </div>
          <span className="canvas-draft-title" />
          <span className="canvas-draft-lines" aria-hidden="true"><i /><i /><i /></span>
        </header>
        <div className="thought-body">
          <div className="thought-map">
            <p className="thought-map-caption">可以沿多个方向继续</p>
            <span className="canvas-draft-lines" aria-hidden="true"><i /><i /></span>
          </div>
        </div>
      </div>
    </section>;
  }
  if (kind === "experiment") {
    return <section className="canvas-exhibit canvas-experiment canvas-draft-card" data-kind="experiment" aria-hidden="true">
      <header>
        <span className="canvas-exhibit-caption">小实验</span>
        <span className="canvas-draft-title" />
      </header>
      <div className="canvas-experiment-body">
        <dl className="canvas-experiment-results">
          {[0, 1].map((row) => <div key={row}>
            <dt><span className="canvas-draft-line short" /></dt>
            <dd><span className="canvas-draft-line" /></dd>
          </div>)}
        </dl>
        <div className="canvas-experiment-inputs">
          <span className="canvas-draft-line" /><span className="canvas-draft-line short" />
        </div>
      </div>
    </section>;
  }
  return <section className="canvas-exhibit canvas-question canvas-continuation canvas-draft-card" data-kind="continuation" aria-hidden="true">
    <span className="canvas-exhibit-caption"><Icon name="arrow" size={14} />继续探索</span>
    <span className="canvas-draft-title" />
    <span className="canvas-draft-lines" aria-hidden="true"><i /><i /></span>
  </section>;
}

function CanvasWaiting({ activity, paused, frozen }: {
  activity: string; paused?: boolean; frozen?: boolean;
}) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (paused || frozen) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    function syncTimer() {
      window.clearInterval(timer);
      if (!motion.matches) timer = window.setInterval(() => {
        setStep((current) => (current + 1) % (canvasPreviews.length * previewSlots.length));
      }, 3000);
    }
    syncTimer();
    motion.addEventListener("change", syncTimer);
    return () => {
      motion.removeEventListener("change", syncTimer);
      window.clearInterval(timer);
    };
  }, [paused, frozen]);

  return <>
    <CanvasWaitHead activity={activity} />
    <div className="canvas-wait-expect">
      <p className="canvas-wait-expect-lead">稍后，画布上会铺开这些</p>
      <span className="canvas-wait-track" aria-hidden="true" />
    </div>
    <ul className="postcard-grid canvas-preview-carousel" aria-hidden="true">
      {previewSlots.map((slot) => {
        // Keep the latest three previews in place and replace the oldest slot on each tick.
        const offset = (slot + previewSlots.length - step % previewSlots.length) % previewSlots.length;
        const current = (step + offset) % canvasPreviews.length;
        return <li className="canvas-preview-card" key={slot}>
          {canvasPreviews.map((preview, index) => <CanvasPreview key={preview.title} preview={preview} active={index === current} />)}
          <span className="canvas-preview-ghost" aria-hidden="true"><i /><i /><i /></span>
        </li>;
      })}
    </ul>
    <ul className="postcard-grid canvas-preview-list" aria-label="画布上可能出现的内容">
      {canvasPreviews.map((preview) => <li className="canvas-preview-card" key={preview.title}><CanvasPreview preview={preview} /></li>)}
    </ul>
  </>;
}

export function ExperienceGallery({
  title, collection, draftPaths, draftProgress, draftContinuation, draftedTitles, snapshot, paused, activity, failed, canInteract, waitingQuestion, questionJump, activeInteraction, interactionError, submitting, onSubmit, onSkip,
  questionDraft, onQuestionDraft,
}: {
  title: string; collection: ExperienceCollection; activity?: string; failed: boolean; canInteract: boolean;
  draftPaths?: ExperienceDraftPath[]; draftedTitles?: Record<string, string>; snapshot?: boolean; paused?: boolean;
  draftProgress?: CardDraftProgress; draftContinuation?: boolean;
  waitingQuestion?: string; questionJump: number; activeInteraction?: string; interactionError: string; submitting: boolean;
  onSubmit: CanvasInteractionProps["onSubmit"]; onSkip: () => void;
  questionDraft?: (question: CanvasQuestion) => QuestionDraft;
  onQuestionDraft?: (question: CanvasQuestion, draft: QuestionDraft) => void;
}) {
  const [groupId, setGroupId] = useState<string>();
  const [personId, setPersonId] = useState<string>();
  const scrollRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | undefined>(undefined);
  const positions = useRef(new Map<string, number>());
  const groups = collection.groups ?? [];
  const drafts = canvasDrafts(collection, draftPaths);
  const questions = collection.questions ?? [];
  const experiments = collection.experiments ?? [];
  const thoughts = collection.thoughts ?? [];
  const continuations = collection.continuations ?? [];
  const group = groups.find(({ id }) => id === groupId);
  const person = collection.items.find((item) => item.id === personId && item.groupId === group?.id);
  const page = person ? "person-" + person.id : group ? "category-" + group.id : "categories";
  const lastPage = useRef(page);
  const lastQuestionJump = useRef(questionJump);

  useLayoutEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = positions.current.get(page) ?? 0;
    const trigger = returnFocus.current && document.getElementById(returnFocus.current);
    (trigger || headingRef.current)?.focus({ preventScroll: true });
    returnFocus.current = undefined;
  }, [page]);

  useLayoutEffect(() => {
    if (!waitingQuestion || questionJump === lastQuestionJump.current) return;
    if (page !== "categories") {
      setPersonId(undefined);
      setGroupId(undefined);
      return;
    }
    lastQuestionJump.current = questionJump;
    document.getElementById("canvas-question-" + waitingQuestion)?.focus();
  }, [page, questionJump, waitingQuestion]);

  function interactionProps(id: string): CanvasInteractionProps {
    return {
      disabled: !canInteract || Boolean(waitingQuestion && waitingQuestion !== id),
      submitting: submitting && activeInteraction === id, error: activeInteraction === id ? interactionError : "", onSubmit,
    };
  }

  function rememberPosition() {
    positions.current.set(page, scrollRef.current?.scrollTop ?? 0);
  }

  const blocks = new Map<ExperienceBlockRef, ReactNode>();
  for (const question of questions) {
    const ref = `question:${question.id}` as const;
    blocks.set(ref, <CanvasQuestionCard key={ref} question={question} {...interactionProps(question.id)}
      draft={questionDraft?.(question)}
      onDraftChange={onQuestionDraft ? (draft) => onQuestionDraft(question, draft) : undefined}
      onSkip={waitingQuestion === question.id ? onSkip : undefined} />);
  }
  groups.forEach((category, index) => {
    const ref = `path:${category.id}` as const;
    const drawnTitle = draftedTitles?.[category.id];
    blocks.set(ref, <GroupCard key={drawnTitle === category.title ? draftKey(drawnTitle) : ref} group={category} position={index} snapshot={snapshot}
      draftPeople={drafts.byGroup.get(category.id)}
      items={collection.items.filter(({ groupId }) => groupId === category.id)}
      onOpen={() => {
        rememberPosition();
        positions.current.delete("category-" + category.id);
        setPersonId(undefined);
        setGroupId(category.id);
      }} />);
  });
  for (const experiment of experiments) {
    const ref = `experiment:${experiment.id}` as const;
    blocks.set(ref, <CanvasExperimentCard key={ref + "/" + experiment.version} experiment={experiment} {...interactionProps(experiment.id)} />);
  }
  for (const thought of thoughts) {
    const ref = `thought:${thought.id}` as const;
    blocks.set(ref, <CanvasThoughtCard key={ref + "/" + thought.version} thought={thought} {...interactionProps(thought.id)} />);
  }
  for (const continuation of continuations) {
    const ref = `continuation:${continuation.id}` as const;
    blocks.set(ref, <CanvasContinuationCard key={ref + "/" + continuation.version}
      continuation={continuation} {...interactionProps(continuation.id)} />);
  }
  // 旧记录中未列出的卡片仍追加到末尾。
  const orderedBlocks: ReactNode[] = [];
  const seen = new Set<ExperienceBlockRef>();
  let previous: "card" | "thought" | "section" | undefined;
  function appendCard(ref: ExperienceBlockRef, node: ReactNode) {
    const kind = ref.startsWith("thought:") ? "thought" : "card";
    if (previous && previous !== "section" && (previous === "thought" || kind === "thought")) {
      orderedBlocks.push(<hr key={"thought-section-before-" + ref} className="canvas-section-break" />);
    }
    orderedBlocks.push(node);
    previous = kind;
  }
  for (const entry of collection.order ?? blocks.keys()) {
    if (typeof entry === "string") {
      const node = blocks.get(entry);
      if (node && !seen.has(entry)) {
        seen.add(entry);
        appendCard(entry, node);
      }
      continue;
    }
    orderedBlocks.push(entry.section
      ? <h2 key={entry.id} className="canvas-section-break">{entry.section}</h2>
      : <hr key={entry.id} className="canvas-section-break" />);
    previous = "section";
  }
  for (const [ref, node] of blocks) if (!seen.has(ref)) appendCard(ref, node);
  const [draftFallbacks, setDraftFallbacks] = useState<CanvasDraft[]>([]);
  const fallbackRevision = useRef(collection.revision);
  const groupsSeen = useRef(false);
  useEffect(() => {
    if (draftProgress?.operation === "groups") groupsSeen.current = true;
    const kind = fallbackDraftKind(draftProgress);
    if (!kind && !draftContinuation) return;
    fallbackRevision.current = collection.revision;
    setDraftFallbacks((current) => {
      const next = [...current];
      if (kind && !next.some((entry) => entry.kind === kind)) {
        next.push({ kind, key: "fallback:" + kind, beforeGroups: !groupsSeen.current });
      }
      if (draftContinuation && !next.some((entry) => entry.kind === "continuation")) {
        next.push({ kind: "continuation", key: "continuation:draft", beforeGroups: false });
      }
      return next.length === current.length ? current : next;
    });
  }, [draftProgress, draftContinuation]);
  useEffect(() => {
    if (draftFallbacks.length && collection.revision !== fallbackRevision.current) {
      setDraftFallbacks([]);
      groupsSeen.current = false;
    }
  }, [collection.revision, draftFallbacks]);
  useEffect(() => {
    if (draftProgress || draftContinuation) return;
    groupsSeen.current = false;
    if (!activity) setDraftFallbacks([]);
  }, [activity, draftProgress, draftContinuation]);
  const activeFallbacks = collection.revision === fallbackRevision.current ? draftFallbacks : [];
  const fallbacksBefore = activeFallbacks.filter((entry) => entry.beforeGroups);
  const fallbacksAfter = activeFallbacks.filter((entry) => !entry.beforeGroups);
  const hasCards = blocks.size > 0 || drafts.newGroups.size > 0 || activeFallbacks.length > 0;
  const cardCount = blocks.size;
  const liveActivity = activity ?? "";
  const [phase, setPhase] = useState<"waiting" | "collecting" | "cards">(hasCards ? "cards" : "waiting");
  const hadCards = useRef(hasCards);

  useLayoutEffect(() => {
    if (hasCards === hadCards.current) return;
    hadCards.current = hasCards;
    if (!hasCards) {
      setPhase("waiting");
      return;
    }
    if (!activity || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("cards");
      return;
    }
    setPhase("collecting");
  }, [activity, hasCards, paused]);

  useEffect(() => {
    if (phase !== "collecting") return;
    const timer = window.setTimeout(() => setPhase("cards"), 620);
    return () => window.clearTimeout(timer);
  }, [phase]);

  for (const entry of fallbacksBefore) {
    appendCard(`${entry.kind}:fallback`, <CanvasDraftCard key={entry.key} kind={entry.kind} />);
  }
  Array.from(drafts.newGroups.values()).forEach((group, index) => {
    appendCard(`path:${group.id}`, <GroupCard key={group.id} group={group} position={groups.length + index}
      snapshot={snapshot} items={[]} draftPeople={drafts.byGroup.get(group.id)} />);
  });
  for (const entry of fallbacksAfter) {
    appendCard(`${entry.kind}:fallback`, <CanvasDraftCard key={entry.key} kind={entry.kind} />);
  }

  return <section className="people-workspace" ref={scrollRef} aria-label="探索画布" data-replay-paused={paused || undefined}>
    {person ? <ExperienceDetail item={person} headingRef={headingRef} onBack={() => {
      returnFocus.current = "person-" + person.id;
      setPersonId(undefined);
    }} /> : group ? <GroupPage group={group} items={collection.items.filter((item) => item.groupId === group.id)}
      draftPeople={drafts.byGroup.get(group.id)}
      headingRef={headingRef} onBack={() => {
        returnFocus.current = "category-" + group.id;
        setGroupId(undefined);
      }} onRead={(id) => {
        rememberPosition();
        positions.current.delete("person-" + id);
        setPersonId(id);
      }} /> : null}
    <div className="people-desk" hidden={page !== "categories"}>
      <header className="people-heading">
        <h1 tabIndex={-1} ref={page === "categories" ? headingRef : undefined}>{title}</h1>
        <details className="people-query"><summary><Icon name="search" size={15} />从你的问题出发</summary><p>{collection.query}</p></details>
      </header>
      {hasCards || activity ? <div className="canvas-board">
        {phase !== "cards" || !hasCards ? <div className={"canvas-wait-layer " + (phase === "collecting" ? "canvas-wait-collecting" : "canvas-waiting")}>
          <CanvasWaiting activity={hasCards ? liveActivity || "正在整理画布" : activity ?? "正在整理画布"}
            paused={paused} frozen={phase === "collecting"} />
        </div> : null}
        {phase === "cards" && hasCards && <div className="canvas-live-head" data-active={activity ? true : undefined}>
          {activity && <CanvasWaitHead activity={liveActivity} count={cardCount || undefined} />}
        </div>}
        {phase === "cards" && hasCards && <div className="postcard-grid canvas-card-grid">{orderedBlocks}</div>}
      </div> : <div className="people-empty"><Icon name="search" size={30} />
        <h2>{failed ? "这轮探索还没完成" : "这轮还没有画布内容"}</h2>
        <p>{failed ? "可以打开「探索对话」查看进度，或发条消息继续。" : "可以打开「探索对话」，从你在意的地方接着聊。"}</p>
      </div>}
    </div>
  </section>;
}
