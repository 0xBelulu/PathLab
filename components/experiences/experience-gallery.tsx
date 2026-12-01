"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { oppositeExperienceRole, type Experience, type ExperienceBlockRef, type ExperienceCanvasSection, type ExperienceRole,
  type ExperienceDraftPath, type ExperienceGroup } from "@/lib/experiences";
import type { SharedCanvasContent } from "@/lib/canvas-shares";
import type { CanvasQuestion, QuestionDraft } from "@/lib/canvas-interactions";
import type { CanvasDraft } from "@/lib/client/call-utils";
import { experiencePage, experiencePairs, type ExperiencePage, type ExperienceView } from "@/lib/client/experience-view";
import { CanvasContinuationCard, CanvasExperimentCard, CanvasQuestionCard, type CanvasInteractionProps } from "@/components/canvas/canvas-interactions";
import type { QuestionGuide } from "@/components/canvas/questions-form";
import { CanvasThoughtCard, type ThoughtCardGuide } from "@/components/canvas/canvas-thought";
import { Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting, WorkingKanshan } from "@/components/ui/kanshan";
import { GroupCard, draftKey, draftPersonKey, savedPersonKey, type DraftPerson } from "@/components/experiences/experience-cards";
import { ExperienceDetail, GroupPage } from "@/components/experiences/experience-detail";
import { ExperienceNoteCard } from "@/components/experiences/experience-note";
import { CanvasDraftCard, CanvasPreviews, CanvasWaitHead } from "@/components/canvas/canvas-previews";
import { revealNotebookSource, type NotebookCardAttributes } from "@/lib/client/notebook-source";
import type { NotebookEntry, NotebookTarget } from "@/lib/notebook";

export { experienceAvatar } from "@/lib/experiences";

const emptyItems: Experience[] = [];

function canvasDrafts(collection: SharedCanvasContent, paths: ExperienceDraftPath[] = []) {
  const roles = new Map(collection.groups.map(({ id, role }) => [id, role]));
  const seen: Record<ExperienceRole, Map<string, Pick<Experience, "nickname" | "gender">>> = {
    general: new Map(), mirror: new Map(), solution: new Map(),
  };
  for (const item of collection.items) seen[roles.get(item.groupId) ?? "general"].set(savedPersonKey(item), item);
  const byGroup = new Map<string, DraftPerson[]>();
  const newGroups = new Map<string, ExperienceGroup>();
  for (const { id, title, role, people } of paths) {
    const group = collection.groups.find((group) => id === undefined ? group.title === title : group.id === id);
    if (!group && (id !== undefined || !title)) continue;
    const groupId = group?.id ?? draftKey(title!);
    const existing = group ?? newGroups.get(groupId);
    if (existing && role !== undefined && role !== (existing.role ?? "general")) continue;
    if (!existing) newGroups.set(groupId, { id: groupId, title: title!, role });
    const resolvedRole = (existing ? existing.role : role) ?? "general";
    const sameRole = seen[resolvedRole];
    const opposite = oppositeExperienceRole(resolvedRole);
    const otherRole = opposite && seen[opposite];
    const visible = byGroup.get(groupId) ?? [];
    const remaining = 3 - collection.items.filter((item) => item.groupId === groupId).length;
    for (const person of people) {
      const { sourceRef, nickname } = person;
      if (visible.length >= remaining) break;
      if (!sourceRef || !nickname) continue;
      const draft = { ...person, sourceRef, nickname };
      const key = draftPersonKey(draft);
      if (sameRole.has(key)) continue;
      const paired = otherRole && otherRole.get(key);
      if (paired) {
        draft.nickname = paired.nickname ?? draft.nickname;
        draft.gender = paired.gender ?? draft.gender;
      }
      sameRole.set(key, draft);
      visible.push(draft);
    }
    byGroup.set(groupId, visible);
  }
  return { byGroup, newGroups };
}

export function ExperienceGallery({
  title, collection, draftPaths, draftFallbacks, draftedTitles, snapshot, paused, activity, finished, failed, canStage, activeInteraction, interactionError, submitting,
  questionDraft, onQuestionDraft, stagedActionFor, onStage, onUnstage, navigation, shared, overviewAction, notebook,
  thoughtGuide, questionGuide, continuationGuide, tutorialNoteId, tutorialExperimentId, orientSlot,
}: {
  title: string; collection: SharedCanvasContent; activity?: string; finished: boolean; failed: boolean; canStage?: boolean;
  shared?: boolean; overviewAction?: ReactNode; orientSlot?: ReactNode;
  draftPaths?: ExperienceDraftPath[]; draftedTitles?: Record<string, string>; snapshot?: boolean; paused?: boolean;
  draftFallbacks?: CanvasDraft[];
  activeInteraction?: string; interactionError: string; submitting: boolean;
  onStage?: CanvasInteractionProps["onStage"];
  onUnstage?: CanvasInteractionProps["onUnstage"];
  questionDraft?: (question: Pick<CanvasQuestion, "id" | "version">, itemId?: string) => QuestionDraft;
  onQuestionDraft?: (question: Pick<CanvasQuestion, "id" | "version">, draft: QuestionDraft, itemId?: string) => void;
  stagedActionFor?: (card: Pick<CanvasQuestion, "id" | "version">) => CanvasInteractionProps["stagedAction"];
  thoughtGuide?: ThoughtCardGuide & { id: string };
  questionGuide?: QuestionGuide & { id: string };
  continuationGuide?: { id: string; directionId?: string };
  tutorialNoteId?: string;
  tutorialExperimentId?: string;
  navigation?: {
    view: ExperienceView;
    allowed?: ExperiencePage | false;
    highlighted?: ExperiencePage;
    onChange: (view: ExperienceView, source: "control" | "notebook") => void;
  };
  notebook?: {
    picking: boolean; saved: ReadonlySet<NotebookTarget>;
    onSave?: (target: NotebookTarget) => void;
    onSaveNote?: (target: `note:${string}`) => void;
    onSelect: (target: NotebookTarget, origin: DOMRect) => void;
    jump?: NotebookEntry; onJumpMissing: () => void;
  };
}) {
  const [localView, setLocalView] = useState<ExperienceView>({});
  const { groupId, personId } = navigation?.view ?? localView;
  const [queryOpen, setQueryOpen] = useState(false);
  const galleryId = useId();
  const queryId = galleryId + "-query";
  const idPrefix = shared ? galleryId + "-" : "";
  const scrollRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | undefined>(undefined);
  const positions = useRef(new Map<string, number>());
  const groups = collection.groups ?? [];
  const drafts = useMemo(() => canvasDrafts(collection, draftPaths), [collection, draftPaths]);
  const groupById = useMemo(() => new Map(collection.groups.map((group) => [group.id, group])), [collection.groups]);
  const pairs = useMemo(() => experiencePairs(collection.groups, collection.items), [collection.groups, collection.items]);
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
  const group = groupId ? groupById.get(groupId) : undefined;
  const person = collection.items.find((item) => item.id === personId && item.groupId === group?.id);
  const pairedPerson = person ? pairs.get(person.id) : undefined;
  const page = person ? "person-" + person.id : group ? "category-" + group.id : "categories";
  const lastPage = useRef(page);
  const lastJump = useRef<NotebookEntry | undefined>(undefined);
  const jump = notebook?.jump;
  const onJumpMissing = notebook?.onJumpMissing;

  useLayoutEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = positions.current.get(page) ?? 0;
    const trigger = returnFocus.current && document.getElementById(idPrefix + returnFocus.current);
    (trigger || headingRef.current)?.focus({ preventScroll: true });
    returnFocus.current = undefined;
  }, [page, idPrefix]);

  useLayoutEffect(() => {
    if (!jump || lastJump.current === jump || jump.target.startsWith("reply:")) return;
    if (jump.target.startsWith("person:")) {
      const item = collection.items.find(({ id }) => id === jump.target.slice(7));
      if (item && (item.id !== personId || item.groupId !== groupId)) {
        changeView({ groupId: item.groupId, personId: item.id }, "notebook");
        return;
      }
    } else if (groupId || personId) {
      changeView({}, "notebook");
      return;
    }
    lastJump.current = jump;
    const attribute = jump.kind === "quote" ? "data-notebook-quote" : "data-notebook-card";
    const source = scrollRef.current?.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(jump.target)}"]:not([hidden] *)`);
    if (source) revealNotebookSource(source, jump.kind === "quote" ? jump.text : undefined);
    else onJumpMissing?.();
  }, [collection.items, groupId, jump, navigation?.onChange, onJumpMissing, personId]);

  function changeView(view: ExperienceView, source: "control" | "notebook" = "control") {
    if (navigation) navigation.onChange(view, source);
    else setLocalView(view);
  }

  function navigationDisabled(page: ExperiencePage) {
    return navigation?.allowed !== undefined && navigation.allowed !== page;
  }

  function notebookCard(target: NotebookTarget, nativeButton = false): NotebookCardAttributes | undefined {
    if (!notebook) return;
    return { "data-notebook-card": target, "data-notebook-saved": notebook.picking && notebook.saved.has(target) || undefined,
      ...(!nativeButton && { tabIndex: notebook.picking ? 0 : -1 }) };
  }

  function cardAt(target: EventTarget | null) {
    return target instanceof Element ? target.closest<HTMLElement>("[data-notebook-card]") : null;
  }

  function interactionProps(card: Pick<CanvasQuestion, "id" | "version">): CanvasInteractionProps {
    const active = activeInteraction === card.id;
    return {
      disabled: !canStage, readOnly: shared, stagedAction: stagedActionFor?.(card),
      submitting: submitting && active, error: active ? interactionError : "", onStage, onUnstage,
    };
  }

  function rememberPosition() {
    positions.current.set(page, scrollRef.current?.scrollTop ?? 0);
  }

  function readPerson(item: Pick<Experience, "id" | "groupId">) {
    if (navigationDisabled(`person:${item.id}`)) return;
    rememberPosition();
    positions.current.delete("person-" + item.id);
    changeView({ groupId: item.groupId, personId: item.id });
  }

  const blocks = new Map<ExperienceBlockRef, ReactNode>();
  for (const item of questions) {
    const ref = `question:${item.id}` as const;
    blocks.set(ref, <CanvasQuestionCard
      key={item.id}
      question={item}
      disabled={!canStage}
      readOnly={shared}
      submitting={submitting && activeInteraction === item.id}
      stagedAction={!shared ? stagedActionFor?.(item) : undefined}
      onStage={onStage}
      onUnstage={onUnstage}
      guide={questionGuide?.id === item.id ? questionGuide : undefined}
      draftFor={questionDraft ? (itemId) => questionDraft(item, itemId) : undefined}
      onDraftForChange={onQuestionDraft ? (itemId, next) => onQuestionDraft(item, next, itemId) : undefined}
      notebookCard={notebookCard(ref)} />);
  }
  let solutionPosition = 0;
  groups.forEach((category, index) => {
    const ref = `path:${category.id}` as const;
    const drawnTitle = draftedTitles?.[category.id];
    const position = category.role === "solution" ? solutionPosition++ : index;
    blocks.set(ref, <GroupCard key={drawnTitle === category.title ? draftKey(drawnTitle) : ref} group={category} position={position} snapshot={snapshot} idPrefix={idPrefix}
      draftPeople={drafts.byGroup.get(category.id)} notebookCard={notebookCard(ref, true)}
      items={itemsByGroup.get(category.id) ?? emptyItems}
      navigationDisabled={!notebook?.picking && navigationDisabled(ref)}
      highlighted={page === "categories" && navigation?.highlighted === ref}
      onOpen={() => {
        if (navigationDisabled(ref)) return;
        rememberPosition();
        positions.current.delete("category-" + category.id);
        changeView({ groupId: category.id });
      }} />);
  });
  for (const experiment of experiments) {
    const ref = `experiment:${experiment.id}` as const;
    blocks.set(ref, <CanvasExperimentCard key={ref + "/" + experiment.version} experiment={experiment}
      {...interactionProps(experiment)} notebookCard={notebookCard(ref)} tutorialTarget={tutorialExperimentId === experiment.id} />);
  }
  for (const thought of thoughts) {
    const ref = `thought:${thought.id}` as const;
    blocks.set(ref, <CanvasThoughtCard key={ref + "/" + thought.version} thought={thought}
      {...interactionProps(thought)} notebookCard={notebookCard(ref)} guide={thoughtGuide?.id === thought.id ? thoughtGuide : undefined} />);
  }
  for (const note of collection.notes ?? []) {
    const ref = `note:${note.id}` as const;
    const onSave = notebook?.onSaveNote;
    blocks.set(ref, <ExperienceNoteCard key={ref} note={note} notebookCard={notebookCard(ref)} tutorialTarget={tutorialNoteId === note.id}
      saved={notebook?.saved.has(ref)} onSave={onSave && !notebook?.picking ? () => onSave(ref) : undefined} />);
  }
  for (const continuation of continuations) {
    const ref = `continuation:${continuation.id}` as const;
    blocks.set(ref, <CanvasContinuationCard key={ref + "/" + continuation.version + "/" + (continuation.response !== undefined)}
      continuation={continuation} {...interactionProps(continuation)} notebookCard={notebookCard(ref)}
      guide={continuationGuide?.id === continuation.id ? continuationGuide : undefined} />);
  }
  // 旧记录中未列出的卡片仍追加到末尾。
  const orderedBlocks: { ref?: ExperienceBlockRef; node: ReactNode; layout: "single" | "wide" | "section"; roleSection?: boolean }[] = [];
  const seen = new Set<ExperienceBlockRef>();
  let previous: "card" | "thought" | "section" | undefined;
  let previousRole: "mirror" | "solution" | undefined;
  function roleForBlock(ref: ExperienceBlockRef) {
    return ref.startsWith("path:") ? groupById.get(ref.slice(5))?.role : undefined;
  }
  function appendCard(ref: ExperienceBlockRef, node: ReactNode, role = roleForBlock(ref)) {
    const kind = ref.startsWith("thought:") ? "thought" : "card";
    const continuation = ref.startsWith("continuation:");
    const wide = kind === "thought" || ref.startsWith("question:") || ref.startsWith("experiment:") || ref.startsWith("note:") || continuation;
    const thoughtBreak = previous && previous !== "section" && (previous === "thought" || kind === "thought");
    const continuationBreak = previous && previous !== "section" && continuation;
    // A general path can share a row with either layer.
    const roleBreak = previousRole && role === oppositeExperienceRole(previousRole);
    if (thoughtBreak || continuationBreak || roleBreak) {
      orderedBlocks.push({ layout: "section", node: <hr key={"section-before-" + ref} className="canvas-section-break" /> });
    }
    orderedBlocks.push({ ref, node, layout: wide ? "wide" : "single" });
    if (wide) previousRole = undefined;
    if (role === "mirror" || role === "solution") previousRole = role;
    previous = kind;
  }
  const sequence: (ExperienceBlockRef | { entry: ExperienceCanvasSection; nextRef?: ExperienceBlockRef })[] = [];
  const order = collection.order ?? [];
  for (const [index, entry] of order.entries()) {
    if (typeof entry === "string") {
      if (blocks.has(entry) && !seen.has(entry)) {
        seen.add(entry);
        sequence.push(entry);
      }
      continue;
    }
    const next = order[index + 1];
    sequence.push({ entry, nextRef: typeof next === "string" ? next : undefined });
  }
  for (const ref of blocks.keys()) if (!seen.has(ref)) sequence.push(ref);

  for (const step of sequence) {
    if (typeof step === "string") {
      appendCard(step, blocks.get(step)!);
      continue;
    }
    const role = step.nextRef ? roleForBlock(step.nextRef) : undefined;
    orderedBlocks.push({
      layout: "section",
      roleSection: Boolean(step.entry.section && (role === "mirror" || role === "solution")),
      node: step.entry.section
        ? <h2 key={step.entry.id} className="canvas-section-break" data-role={role === "mirror" ? role : undefined}>{step.entry.section}</h2>
        : <hr key={step.entry.id} className="canvas-section-break" />,
    });
    previous = "section";
    previousRole = undefined;
  }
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

  for (const entry of fallbacksBefore) {
    appendCard(`${entry.kind}:fallback`, <CanvasDraftCard key={"fallback:" + entry.kind} kind={entry.kind} />);
  }
  Array.from(drafts.newGroups.values()).forEach((group, index) => {
    const position = group.role === "solution" ? solutionPosition++ : groups.length + index;
    appendCard(`path:${group.id}`, <GroupCard key={group.id} group={group} position={position}
      snapshot={snapshot} items={emptyItems} draftPeople={drafts.byGroup.get(group.id)} />, group.role);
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
  const seatOnSection = orderedBlocks[firstCard - 1]?.roleSection;

  return <section className="people-workspace" ref={scrollRef} aria-label="探索画布" data-replay-paused={paused || undefined}
    data-tutorial-orient={page === "categories" && orientSlot ? "true" : undefined}
    data-notebook-picking={notebook?.picking || undefined} onClickCapture={(event) => {
      const card = cardAt(event.target);
      if (!notebook || !card) return;
      const selection = window.getSelection();
      const selectedCardText = event.detail > 0 && card.matches("button") && selection && !selection.isCollapsed &&
        card.contains(selection.anchorNode) && card.contains(selection.focusNode);
      if (!notebook.picking && !selectedCardText) return;
      event.preventDefault();
      event.stopPropagation();
      if (notebook.picking) notebook.onSelect(card.dataset.notebookCard as NotebookTarget, card.getBoundingClientRect());
    }} onKeyDownCapture={(event) => {
      const card = cardAt(event.target);
      if (!notebook?.picking || !card || card.matches("button") || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      event.stopPropagation();
      notebook.onSelect(card.dataset.notebookCard as NotebookTarget, card.getBoundingClientRect());
    }}>
    {person ? <ExperienceDetail item={person} headingRef={headingRef} notebookCard={notebookCard(`person:${person.id}`)}
      pairedPerson={pairedPerson} role={group?.role}
      onReadPair={pairedPerson && !navigationDisabled(`person:${pairedPerson.id}`) ? () => readPerson(pairedPerson) : undefined}
      highlightPair={pairedPerson && navigation?.highlighted === `person:${pairedPerson.id}`}
      backDisabled={navigationDisabled(`path:${person.groupId}`)} highlightBack={navigation?.highlighted === `path:${person.groupId}`}
      saveAction={notebook?.onSave && !notebook.picking && <button type="button" className="paper-action"
        disabled={notebook.saved.has(`person:${person.id}`)} onClick={() => notebook.onSave?.(`person:${person.id}`)}>
        <Icon name="notebook" size={14} />
        {notebook.saved.has(`person:${person.id}`) ? "已加入手记" : "收进手记"}
      </button>} onBack={() => {
      if (navigationDisabled(`path:${person.groupId}`)) return;
      returnFocus.current = "person-" + person.id;
      changeView({ groupId: person.groupId });
    }} /> : group ? <GroupPage group={group} items={itemsByGroup.get(group.id) ?? emptyItems} idPrefix={idPrefix} pairs={pairs}
      draftPeople={drafts.byGroup.get(group.id)} notebookCard={notebookCard}
      navigationDisabled={notebook?.picking ? undefined : navigationDisabled} highlighted={navigation?.highlighted}
      headingRef={headingRef} onBack={() => {
        if (navigationDisabled("overview")) return;
        returnFocus.current = "category-" + group.id;
        changeView({});
      }} onRead={(id) => readPerson({ id, groupId: group.id })} /> : null}
    {page === "categories" && orientSlot ? orientSlot : <div className="people-desk" hidden={page !== "categories"}>
      <header className="people-heading">
        <h1 tabIndex={-1} ref={page === "categories" ? headingRef : undefined}>{title}</h1>
        {(collection.query || overviewAction) && <div className="canvas-heading-tools">
          {collection.query && <button type="button" className="canvas-query-toggle" aria-controls={queryId} aria-expanded={queryOpen}
            onClick={() => setQueryOpen((open) => !open)}>
            <Icon name="search" />{shared ? "原始问题" : "从你的问题出发"}
          </button>}
          {overviewAction}
        </div>}
        {collection.query && <Reveal id={queryId} className="people-query" open={queryOpen}><p>{collection.query}</p></Reveal>}
      </header>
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
        </div> : <div className="postcard-grid canvas-card-grid" data-seat-on-section={seatOnSection || undefined}>
          {orderedBlocks.map(({ node }) => node)}
          {firstCard >= 0 && <KanshanGreeting pose="finished" active={page === "categories" && !paused}
            style={{ "--canvas-seat-row": seatOnSection ? firstCard : firstCard + 1,
              "--canvas-seat-span": seatOnSection ? "var(--postcard-columns)" : firstRowSpan || undefined } as CSSProperties} />}
        </div>}
      </div> : <div className="people-empty"><Icon name="search" size={30} />
        <h2>{shared ? "这份画布还没有卡片" : failed ? "这轮探索还没完成" : "画布暂时为空"}</h2>
        {!shared && <p>{failed ? "可以打开「探索对话」查看进度，或发条消息继续。"
          : collection.query ? "可以打开「探索对话」，从你在意的地方接着聊。" : "在「探索对话」中发送消息，开始探索。"}</p>}
      </div>}
    </div>}
  </section>;
}
