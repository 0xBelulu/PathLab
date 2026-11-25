"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { type Experience, type ExperienceBlockRef, type ExperienceCollection,
  type ExperienceDraftPath, type ExperienceGroup } from "@/lib/experiences";
import type { CanvasQuestion, QuestionDraft } from "@/lib/canvas-interactions";
import type { CanvasDraft } from "@/lib/client/call-utils";
import { CanvasContinuationCard, CanvasExperimentCard, CanvasQuestionCard, type CanvasInteractionProps } from "@/components/canvas/canvas-interactions";
import { CanvasThoughtCard } from "@/components/canvas/canvas-thought";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting, WorkingKanshan } from "@/components/ui/kanshan";
import { GroupCard, draftKey, draftPersonKey, savedPersonKey, type DraftPerson } from "@/components/experiences/experience-cards";
import { ExperienceDetail, GroupPage } from "@/components/experiences/experience-detail";
import { CanvasDraftCard, CanvasPreviews, CanvasWaitHead } from "@/components/canvas/canvas-previews";
import { TutorialNote } from "@/components/ui/tutorial-note";

export { experienceAvatar } from "@/components/experiences/experience-cards";

type CanvasTutorial =
  | { done: true; onClose: () => void }
  | { done?: false; pending: boolean; cardRead: boolean; onRead: () => void; onClose: () => void;
      onMap?: () => void; onRetry: () => void };

const emptyItems: Experience[] = [];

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

export function ExperienceGallery({
  title, collection, draftPaths, draftFallbacks, draftedTitles, snapshot, paused, activity, finished, failed, canInteract, activeInteraction, interactionError, submitting, onSubmit,
  questionDraft, onQuestionDraft, tutorial,
}: {
  title: string; collection: ExperienceCollection; activity?: string; finished: boolean; failed: boolean; canInteract: boolean;
  draftPaths?: ExperienceDraftPath[]; draftedTitles?: Record<string, string>; snapshot?: boolean; paused?: boolean;
  draftFallbacks?: CanvasDraft[];
  activeInteraction?: string; interactionError: string; submitting: boolean;
  onSubmit: CanvasInteractionProps["onSubmit"];
  questionDraft?: (question: CanvasQuestion) => QuestionDraft;
  onQuestionDraft?: (question: CanvasQuestion, draft: QuestionDraft) => void;
  tutorial?: CanvasTutorial;
}) {
  const [groupId, setGroupId] = useState<string>();
  const [personId, setPersonId] = useState<string>();
  const scrollRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | undefined>(undefined);
  const positions = useRef(new Map<string, number>());
  const groups = collection.groups ?? [];
  const drafts = useMemo(() => canvasDrafts(collection, draftPaths), [collection, draftPaths]);
  const itemsByGroup = useMemo(() => {
    const map = new Map<string, Experience[]>();
    for (const item of collection.items) {
      const list = map.get(item.groupId);
      if (list) list.push(item);
      else map.set(item.groupId, [item]);
    }
    return map;
  }, [collection.items]);
  const questions = collection.questions ?? [];
  const experiments = collection.experiments ?? [];
  const thoughts = collection.thoughts ?? [];
  const continuations = collection.continuations ?? [];
  const group = groups.find(({ id }) => id === groupId);
  const person = collection.items.find((item) => item.id === personId && item.groupId === group?.id);
  const page = person ? "person-" + person.id : group ? "category-" + group.id : "categories";
  const lastPage = useRef(page);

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

  function interactionProps(id: string): CanvasInteractionProps {
    return {
      disabled: !canInteract,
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
      onDraftChange={onQuestionDraft ? (draft) => onQuestionDraft(question, draft) : undefined} />);
  }
  groups.forEach((category, index) => {
    const ref = `path:${category.id}` as const;
    const drawnTitle = draftedTitles?.[category.id];
    blocks.set(ref, <GroupCard key={drawnTitle === category.title ? draftKey(drawnTitle) : ref} group={category} position={index} snapshot={snapshot}
      draftPeople={drafts.byGroup.get(category.id)}
      items={itemsByGroup.get(category.id) ?? emptyItems}
      onOpen={() => {
        if (tutorial && !tutorial.done) tutorial.onRead();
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
  const orderedBlocks: { ref?: ExperienceBlockRef; node: ReactNode; layout: "single" | "wide" | "section" }[] = [];
  const seen = new Set<ExperienceBlockRef>();
  let previous: "card" | "thought" | "section" | undefined;
  function appendCard(ref: ExperienceBlockRef, node: ReactNode) {
    const kind = ref.startsWith("thought:") ? "thought" : "card";
    if (previous && previous !== "section" && (previous === "thought" || kind === "thought")) {
      orderedBlocks.push({ layout: "section", node: <hr key={"thought-section-before-" + ref} className="canvas-section-break" /> });
    }
    orderedBlocks.push({ ref, node, layout: kind === "thought" || ref.startsWith("experiment:") ? "wide" : "single" });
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
    orderedBlocks.push({ layout: "section", node: entry.section
      ? <h2 key={entry.id} className="canvas-section-break">{entry.section}</h2>
      : <hr key={entry.id} className="canvas-section-break" /> });
    previous = "section";
  }
  for (const [ref, node] of blocks) if (!seen.has(ref)) appendCard(ref, node);
  const fallbacks = draftFallbacks ?? [];
  const fallbacksBefore = fallbacks.filter((entry) => entry.beforeGroups);
  const fallbacksAfter = fallbacks.filter((entry) => !entry.beforeGroups);
  const hasCards = blocks.size > 0 || drafts.newGroups.size > 0 || fallbacks.length > 0;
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

  const showingPreviews = phase !== "cards" || !hasCards;
  const collecting = phase === "collecting";
  const firstSavedCard = showingPreviews ? undefined : orderedBlocks.find(({ ref }) => ref)?.ref;
  const readingCard = Boolean(tutorial && !tutorial.done && !tutorial.cardRead && firstSavedCard);
  const readingGroup = readingCard && firstSavedCard?.startsWith("path:");
  const awaitingCards = Boolean(tutorial && !tutorial.done && (tutorial.pending || (showingPreviews && cardCount)));
  const tutorialNote = tutorial && (tutorial.done
    ? <TutorialNote title="新手教程已完成" onClose={tutorial.onClose}>
      <p>以后可以从「地图」找回探索，或在「更多」里重看教程。</p>
    </TutorialNote>
    : <TutorialNote step={2} title="在探索画布上看结果" onClose={tutorial.onClose}
      actions={readingCard
        ? !readingGroup && <button type="button" className="tutorial-action" onClick={tutorial.onRead}>读完了</button>
        : !awaitingCards && (tutorial.onMap
          ? <button type="button" className="tutorial-action" onClick={tutorial.onMap}>前往地图<Icon name="arrow" size={15} /></button>
          : <button type="button" className="tutorial-action" onClick={tutorial.onRetry}>回到问题</button>)}>
      <p><b><span className="tutorial-desktop">左侧的</span>探索画布</b>展示主要结果。<b><span className="tutorial-desktop">右侧的</span>探索对话</b>里可以查看 Agent 的运行过程，也可以补充条件或追问。「整理画布」表示 Agent 正在更新这里的卡片。</p>
      {readingCard ? <p>{readingGroup
        ? "点开高亮的经历卡，看看 Ta 们走过的路。"
        : "先读一下高亮的卡片，看看 Agent 整理了什么。"}</p>
        : awaitingCards ? <p>{tutorial.cardRead ? "这轮探索完成后，就可以到地图上找回它。" : "卡片会在探索过程中陆续出现。"}</p>
          : tutorial.onMap ? <p>试试从地图找回{firstSavedCard ? "这次探索" : "这条已保存的探索记录"}。</p>
            : <p>这次探索暂时没有可打开的地图记录。可以回到问题再试一次。</p>}
    </TutorialNote>);

  for (const entry of fallbacksBefore) {
    appendCard(`${entry.kind}:fallback`, <CanvasDraftCard key={"fallback:" + entry.kind} kind={entry.kind} />);
  }
  Array.from(drafts.newGroups.values()).forEach((group, index) => {
    appendCard(`path:${group.id}`, <GroupCard key={group.id} group={group} position={groups.length + index}
      snapshot={snapshot} items={emptyItems} draftPeople={drafts.byGroup.get(group.id)} />);
  });
  for (const entry of fallbacksAfter) {
    appendCard(`${entry.kind}:fallback`, <CanvasDraftCard key={"fallback:" + entry.kind} kind={entry.kind} />);
  }

  // A section heading takes a full row. A run of narrow cards can fill up to
  // the current column count before the next wide card or section begins.
  const firstCard = finished && !showingPreviews ? orderedBlocks.findIndex(({ layout }) => layout !== "section") : -1;
  const firstRowEnd = firstCard >= 0
    ? orderedBlocks.findIndex(({ layout }, index) => index >= firstCard && layout !== "single")
    : -1;
  const firstRowSpan = (firstRowEnd < 0 ? orderedBlocks.length : firstRowEnd) - firstCard;

  return <section className="people-workspace" ref={scrollRef} aria-label="探索画布" data-replay-paused={paused || undefined}>
    {page !== "categories" && tutorialNote && <div className="canvas-tutorial-detail">{tutorialNote}</div>}
    {person ? <ExperienceDetail item={person} headingRef={headingRef} onBack={() => {
      returnFocus.current = "person-" + person.id;
      setPersonId(undefined);
    }} /> : group ? <GroupPage group={group} items={itemsByGroup.get(group.id) ?? emptyItems}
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
      {page === "categories" && tutorialNote}
      {hasCards || activity ? <div className="canvas-board">
        <div className="canvas-board-head" data-active={Boolean(activity) || undefined}
          data-preview={showingPreviews || undefined} data-collecting={collecting || undefined}>
          {(showingPreviews || activity) && <CanvasWaitHead activity={liveActivity || "正在整理画布"}
            count={showingPreviews ? undefined : cardCount || undefined} />}
          {showingPreviews && <div className="canvas-wait-expect" aria-hidden={collecting || undefined}>
            <p className="canvas-wait-expect-lead">稍后，画布上会铺开这些</p>
            <span className="canvas-wait-track" aria-hidden="true" />
          </div>}
          <WorkingKanshan active={Boolean(activity)} paused={paused} />
        </div>
        {showingPreviews ? <div className="canvas-wait-layer" data-collecting={collecting || undefined}>
          <CanvasPreviews paused={paused} frozen={collecting} />
        </div> : <div className="postcard-grid canvas-card-grid" data-tutorial-card={readingCard || undefined}>
          {orderedBlocks.map(({ node }) => node)}
          {firstCard >= 0 && <KanshanGreeting pose="finished" active={page === "categories" && !paused}
            style={{ "--canvas-seat-row": firstCard + 1, "--canvas-seat-span": firstRowSpan || undefined } as CSSProperties} />}
        </div>}
      </div> : <div className="people-empty"><Icon name="search" size={30} />
        <h2>{failed ? "这轮探索还没完成" : "这轮还没有画布内容"}</h2>
        <p>{failed ? "可以打开「探索对话」查看进度，或发条消息继续。" : "可以打开「探索对话」，从你在意的地方接着聊。"}</p>
      </div>}
    </div>
  </section>;
}
