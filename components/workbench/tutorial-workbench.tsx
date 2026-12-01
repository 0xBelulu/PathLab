"use client";

import { useEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import { ExplorationAtlas } from "@/components/atlas/exploration-atlas";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { ConversationWorkspace, useTurnPresentation } from "@/components/workbench/conversation-workspace";
import { QaDialog } from "@/components/workbench/help-dialog";
import { HistoryPanel } from "@/components/workbench/history-panel";
import { RevertDialog } from "@/components/workbench/revert-dialog";
import { TutorialComposer } from "@/components/workbench/tutorial-composer";
import { TutorialInstruction, TutorialSplitPane, type TutorialCue } from "@/components/workbench/tutorial-notes";
import { useWorkspaceFavorites } from "@/components/workbench/workspace-favorites";
import { WorkspaceTabs } from "@/components/workbench/workspace-tabs";
import { useCanvasStaging } from "@/hooks/use-canvas-staging";
import type { SidebarView } from "@/hooks/use-replay";
import { useTutorialPlayback } from "@/hooks/use-tutorial-playback";
import type { AtlasChange } from "@/lib/atlas";
import { emptyQuestionDraft, type CanvasAction } from "@/lib/canvas-interactions";
import type { Chat } from "@/lib/client/chat-state";
import { experiencePage, type ExperienceView } from "@/lib/client/experience-view";
import { emptyAtlasLayout } from "@/lib/client/local-history";
import { tutorialCompanion, tutorialRiemannId, tutorialTimeId, type TutorialExplorationId, type TutorialTrackId } from "@/lib/client/tutorial";
import { applyTutorialAtlasChange, tutorialAtlasTargets } from "@/lib/client/tutorial-atlas";
import {
  emptyTutorialLesson, matchesTutorialSubmission, reduceTutorialLesson, tutorialLessonTargets, tutorialSubmissionStep,
  type TutorialCheckpoint,
} from "@/lib/client/tutorial-lesson";
import type { ConversationPreview } from "@/lib/probe-events";
import { shareCanvasSnapshot } from "@/lib/share-snapshot";

const emptyChat: Chat = { turns: [] };
const overview: ExperienceView = {};
const emptyChoices: string[] = [];
const noop = () => {};

export function TutorialWorkbench({ accountId, publicEntry = false, onComplete, onExit }: {
  accountId: string; publicEntry?: boolean; onComplete?: () => void; onExit: (preference: "completed" | "dismissed") => void;
}) {
  const replay = useTutorialPlayback();
  const { activeId, explorations, sample } = replay;
  const [lesson, advance] = useReducer(reduceTutorialLesson, publicEntry ? { step: "examples" } : emptyTutorialLesson);
  const [section, setSection] = useState<"start" | "map" | "canvas">("start");
  const [views, setViews] = useState<Partial<Record<TutorialExplorationId, ExperienceView>>>({});
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarView, setSidebarView] = useState<SidebarView>("conversation");
  const [narrow, setNarrow] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyClosing, setHistoryClosing] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const follow = useRef(true);
  const memoryLayout = useRef(emptyAtlasLayout);
  const startNav = useRef<HTMLButtonElement>(null);
  const historyNav = useRef<HTMLButtonElement>(null);
  const atlasHeading = useRef<HTMLHeadingElement>(null);
  const workspaceMain = useRef<HTMLElement>(null);
  const guideHeading = useRef<HTMLHeadingElement>(null);
  const conversationToggle = useRef<HTMLButtonElement>(null);
  const conversationCollapse = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (publicEntry) guideHeading.current?.focus({ preventScroll: true });
  }, [publicEntry]);

  const exploration = activeId ? explorations[activeId] : undefined;
  const { phase, script, chat = emptyChat, summary } = exploration ?? {};
  const turn = chat.turns.length;
  const historyItems = Object.values(explorations).flatMap(({ summary: item }) => item ? [item] : [])
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const title = summary?.title ?? script?.title ?? "";
  const inResearch = section === "canvas" && Boolean(exploration);
  const atlasOpen = section === "map";
  const playing = phase === "playing";
  const busy = sample?.status === "loading" || replay.sending.current;
  const { experiences } = chat;
  const { progress, modelUsage, draftPaths, canvasActivity } = useTurnPresentation(chat, playing, playing);

  const guidedId = lesson.step === "explore" ? lesson.id : undefined;
  const guided = guidedId ? explorations[guidedId] : undefined;
  const guidedScript = guided?.script;
  const targets = useMemo(() => guidedScript && tutorialLessonTargets(guidedScript), [guidedScript]);
  const galleryView = (activeId && views[activeId]) || overview;
  const guidedCanvas = inResearch && activeId === guidedId;
  const canStage = guidedCanvas && phase === "awaiting_submission" && !busy;
  const staging = useCanvasStaging({
    liveExperiences: guided?.chat.experiences, readOnly: false, canStage, busy, sending: replay.sending,
    hasReplaySession: () => false, setAnswerError: noop, setSidebarView, setSidebarOpen, setCanvasDraft: noop,
  });
  const favorites = useWorkspaceFavorites({
    accountId, connected: true, ephemeral: true, enabled: inResearch && Boolean(chat.conversationId),
    conversationId: chat.conversationId, experiences, title, question: script?.starterPrompt,
    demoPreview: (id) => {
      const target = explorations[id as TutorialExplorationId];
      if (!target?.summary) return;
      const saved = target.checkpoints.at(-1) ?? target.chat;
      return { revision: target.summary.revision, snapshot: shareCanvasSnapshot(target.summary.title, saved.experiences, saved.turns) };
    },
    onOpenExploration: (id, onOpened, onError) => {
      if (openExploration(id)) onOpened();
      else onError("这条示例已移除。");
    },
  });

  const choices = lesson.step === "explore" ? lesson.choices : emptyChoices;
  const cardStep = guided?.phase === "awaiting_submission" && guided.chat.turns.length === 2 && lesson.step === "explore"
    ? targets?.cards[lesson.cardIndex] : undefined;
  const target = canStage ? targets?.submissions[turn - 1] : undefined;
  const submissionStep = target && !cardStep ? tutorialSubmissionStep(target, turn, choices,
    staging.unavailableItems.size ? [] : staging.stagedItems.map(({ action }) => action),
    (itemId) => target.kind === "question" ? staging.questionDraftFor(target.action, itemId) : emptyQuestionDraft) : undefined;
  const previousCard = lesson.step === "explore" ? targets?.cards[lesson.cardIndex - 1] : undefined;
  const pairStep = previousCard?.action === "read-pair" ? previousCard : undefined;
  let checkpoint: TutorialCheckpoint | undefined;
  if (lesson.step === "explore") {
    if (cardStep?.action === "read-pair") checkpoint = "context";
    else if (cardStep?.action === "back-to-people") checkpoint = pairStep ? "compare" : "context";
    else if (turn === 1 && lesson.id === tutorialRiemannId && lesson.canvasRead) checkpoint = "thought";
    else if (submissionStep?.kind === "question-choice") checkpoint = "questions";
    if (checkpoint && lesson.checkpointsRead?.[checkpoint]) checkpoint = undefined;
  }
  const mirrorView = checkpoint === "compare" ? pairStep?.from : undefined;
  const readingMirror = mirrorView !== undefined && experiencePage(galleryView) === experiencePage(mirrorView);
  const atCardStep = cardStep && (readingMirror || experiencePage(galleryView) === experiencePage(cardStep.from));
  const onHome = section === "start" && !favorites.open && !historyOpen;
  const openingLesson = lesson.step === "intro" || lesson.step === "tutorial-entry";
  const atlasStep = lesson.step === "atlas" ? lesson.progress : undefined;
  const tutorialAtlasOpen = atlasOpen && Boolean(atlasStep) && !favorites.open;
  const atlasFinished = atlasStep?.kind === "complete";
  useEffect(() => {
    if (atlasFinished) onComplete?.();
  }, [atlasFinished, onComplete]);
  const atlasPreparing = atlasStep?.kind === "setup";
  const atlasError = atlasPreparing ? replay.error : "";
  const homeSample = "id" in lesson && lesson.step !== "explore" && lesson.step !== "atlas" && sample?.id === lesson.id ? sample : undefined;
  const canChoose = onHome && !busy && (lesson.step === "examples" || homeSample?.status === "failed");
  const canAdjust = onHome && homeSample?.status !== "failed" && (lesson.step === "reasoning" || lesson.step === "first-send");
  const nearGuide = guidedCanvas && !favorites.open && !historyOpen && (cardStep ? atCardStep : experiencePage(galleryView) === "overview");

  let cue: TutorialCue | undefined;
  if (lesson.step === "atlas") {
    cue = atlasFinished || (atlasOpen && !favorites.open && !historyOpen) ? {
      kind: "atlas", progress: lesson.progress, failed: Boolean(atlasError), publicEntry,
      place: explorations[lesson.id]?.summary?.title ?? "",
      companion: explorations[tutorialCompanion(lesson.id)]?.summary?.title ?? "",
      practice: explorations[tutorialTimeId]?.summary?.title ?? "",
    } : { kind: "return" };
  } else if (lesson.step !== "explore") {
    if (!onHome) cue = { kind: "return" };
    else if (openingLesson) cue = { kind: lesson.step };
    else if (canChoose) cue = { kind: "examples" };
    else if (lesson.step === "model") cue = { kind: "model" };
    else if (lesson.step === "reasoning") cue = { kind: reasoningOpen ? "reasoning-slider" : "reasoning-trigger" };
    else if (lesson.step === "first-send") cue = { kind: homeSample?.status === "ready" && !busy ? "first-send" : "loading" };
  } else {
    if (!nearGuide) cue = { kind: "return" };
    else if (phase === "orient") cue = { kind: "workspace-split" };
    else if (playing) cue = { kind: "watch", turn };
    else if (submissionStep?.kind === "send") {
      cue = sidebarOpen ? sidebarView === "agent" ? { kind: "conversation" } : submissionStep : { kind: "expand-sidebar" };
    } else if (submissionStep || cardStep || phase === "complete") {
      cue = narrow && sidebarOpen ? { kind: "collapse-sidebar" }
        : turn === 1 && !lesson.canvasRead ? { kind: lesson.id === tutorialRiemannId ? "riemann-sources" : "canvas-intro" }
        : checkpoint ? { kind: "checkpoint", checkpoint, ...(readingMirror ? { early: true } : {}) }
        : cardStep ? !lesson.resultsRead ? { kind: "results-intro" } : { kind: "card", step: cardStep }
        : submissionStep;
      if (!cue && phase === "complete" && targets) {
        cue = !lesson.notesRead ? { kind: "notes-intro", title: targets.note.title, hasExperiment: Boolean(targets.experiment) }
          : targets.experiment && !lesson.experimentRead ? { kind: "experiment-intro" }
          : { kind: "map-entry" };
      }
    }
  }

  const highlightedPage = cue?.kind === "card" ? cue.step.to
    : cue?.kind === "checkpoint" && cue.checkpoint === "compare" && mirrorView && cardStep
      ? experiencePage(readingMirror ? cardStep.from : mirrorView) : undefined;
  const allowedPage = nearGuide ? highlightedPage ?? (phase !== "complete" ? false : undefined) : undefined;
  const canRevert = phase === "complete" && !busy && lesson.step === "examples" && Boolean(script && turn > 1);
  const atlasGuide = lesson.step === "atlas" && !atlasFinished ? {
    ...tutorialAtlasTargets(lesson.progress, lesson.id), allowChange: practiceAtlasChange,
  } : undefined;

  useEffect(() => {
    const query = window.matchMedia("(max-width: 850px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  function setCanvasView(id: TutorialExplorationId, view: ExperienceView) {
    setViews((current) => ({ ...current, [id]: view }));
  }

  function selectExample(id: TutorialTrackId) {
    if (!canChoose) return;
    setReasoningOpen(false);
    advance({ type: "example", id });
    void replay.load(id);
  }

  function acknowledge() {
    if (cue?.kind === "intro") advance({ type: "begin" });
    if (cue?.kind === "tutorial-entry") advance({ type: "ack-entry" });
    if (cue?.kind === "model") advance({ type: "ack-model" });
    if (cue?.kind === "workspace-split" && phase === "orient" && script) {
      void replay.play(script, 1, () => {
        advance({ type: "ack-split" });
        setSidebarView("conversation");
        setSidebarOpen(true);
        follow.current = true;
      });
    }
    if (cue?.kind === "canvas-intro" || cue?.kind === "riemann-sources") advance({ type: "ack-canvas" });
    if (cue?.kind === "results-intro") advance({ type: "ack-results" });
    if (cue?.kind === "checkpoint") {
      if (cue.checkpoint === "compare" && readingMirror && activeId && cardStep) setCanvasView(activeId, cardStep.from);
      advance({ type: "ack-checkpoint", checkpoint: cue.checkpoint });
    }
    if (cue?.kind === "notes-intro") advance({ type: "ack-notes" });
    if (cue?.kind === "experiment-intro") advance({ type: "ack-experiment" });
    if (cue?.kind === "atlas" && lesson.step === "atlas") {
      if (cue.progress.kind === "complete") exit();
      else if (cue.failed) prepareAtlas(lesson.id);
    }
  }

  function showCanvas() {
    favorites.hide();
    setSection("canvas");
    window.requestAnimationFrame(() => workspaceMain.current?.focus({ preventScroll: true }));
  }

  function resume() {
    if (lesson.step === "atlas") {
      selectSection("map");
      return;
    }
    if (!guidedId) {
      selectSection("start");
      return;
    }
    replay.dispatch({ type: "open", id: guidedId });
    const savedView = views[guidedId];
    setCanvasView(guidedId, mirrorView && savedView && experiencePage(savedView) === experiencePage(mirrorView)
      ? mirrorView : cardStep?.from ?? overview);
    if (guided?.phase === "orient") {
      setSidebarView("conversation");
      setSidebarOpen(true);
    }
    showCanvas();
  }

  function openTutorial() {
    if (cue?.kind === "return") resume();
    else if (!cue) selectSection("start");
    window.requestAnimationFrame(() => guideHeading.current?.focus({ preventScroll: true }));
  }

  function stage(action: CanvasAction) {
    if ((cue?.kind !== "stage" && cue?.kind !== "continuation") || !target || !matchesTutorialSubmission(target.action, action)) return;
    staging.stageCanvasAction(action);
  }

  function chooseBranch(id: string) {
    if (cue?.kind !== "branch" || target?.kind !== "thought") return;
    advance({ type: "branch", id, branches: target.branches });
  }

  function changeView(view: ExperienceView) {
    if (!activeId) return;
    const to = experiencePage(view);
    if (allowedPage !== undefined && to !== allowedPage) return;
    if (cue?.kind === "card" && targets) advance({ type: "navigate", from: galleryView, to: view, cards: targets.cards });
    setCanvasView(activeId, view);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cue?.kind === "first-send" && homeSample?.status === "ready") {
      const firstScript = homeSample.script;
      void replay.openSplit(firstScript, () => {
        advance({ type: "launch", id: firstScript.id });
        staging.clearStaging();
        setCanvasView(firstScript.id, overview);
        setReasoningOpen(false);
        setSidebarView("conversation");
        setSidebarOpen(true);
        follow.current = true;
        showCanvas();
      });
    } else if (cue?.kind === "send" && script) {
      void replay.play(script, cue.nextTurn, () => {
        staging.clearStaging();
        follow.current = true;
      });
    }
  }

  function openExploration(id: string) {
    const key = id as TutorialExplorationId;
    const target = explorations[key];
    if (!target?.summary) return false;
    if (id !== activeId) {
      replay.dispatch({ type: "open", id: key });
      setSidebarView("conversation");
      setSidebarOpen(!narrow);
      follow.current = true;
    }
    setHistoryOpen(false);
    setHistoryClosing(false);
    showCanvas();
    return true;
  }

  async function loadPreview(id: string): Promise<ConversationPreview> {
    const target = explorations[id as TutorialExplorationId];
    if (!target?.summary) throw new Error("这条示例已移除。");
    const saved = target.checkpoints.at(-1) ?? target.chat;
    return { revision: target.summary.revision, experiences: saved.experiences, turnCount: saved.turns.length };
  }

  async function rename(id: string, name: string) {
    replay.dispatch({ type: "rename", id: id as TutorialExplorationId, title: name, at: Date.now() });
  }

  async function remove(id: string) {
    if (atlasGuide) return;
    const key = id as TutorialExplorationId;
    if (key !== tutorialTimeId) replay.cancel(key);
    replay.dispatch({ type: "delete", id: key });
    if (id === guidedId) {
      staging.clearStaging();
      advance({ type: "reset" });
    }
  }

  function confirmRevert() {
    if (!canRevert || !script) return;
    replay.dispatch({ type: "revert", id: script.id, at: Date.now() });
    advance({ type: "revisit", id: script.id, completed: turn - 1, cardCount: tutorialLessonTargets(script).cards.length });
    staging.clearStaging();
    setCanvasView(script.id, overview);
    setSidebarView("conversation");
    setSidebarOpen(!narrow);
    setReverting(false);
    follow.current = true;
  }

  function selectSection(next: "start" | "map") {
    favorites.hide();
    setHistoryOpen(false);
    setReasoningOpen(false);
    setSection(next);
    if (next === "map" && cue?.kind === "map-entry" && lesson.step === "explore" && targets) {
      memoryLayout.current = emptyAtlasLayout;
      advance({ type: "begin-atlas", cardCount: targets.cards.length });
      prepareAtlas(lesson.id);
    }
    window.requestAnimationFrame(() => (next === "map" ? atlasHeading : startNav).current?.focus({ preventScroll: true }));
  }

  function prepareAtlas(id: TutorialTrackId) {
    void replay.prepareAtlas(id, () => advance({ type: "atlas-ready" }));
  }

  function practiceAtlasChange(change: AtlasChange) {
    if (lesson.step !== "atlas" || atlasFinished || atlasPreparing) return false;
    const next = applyTutorialAtlasChange(lesson.progress, lesson.id, change);
    if (!next) return false;
    if (next !== lesson.progress) advance({ type: "atlas-change", change });
    return true;
  }

  function collapseSidebar() {
    setSidebarOpen(false);
    window.requestAnimationFrame(() => conversationToggle.current?.focus());
  }

  function exit() {
    replay.cancel();
    onExit(atlasFinished ? "completed" : "dismissed");
  }

  const staged = guidedCanvas ? staging.stagedItems : [];
  const sidebarCue = cue?.kind === "expand-sidebar" || cue?.kind === "collapse-sidebar" || cue?.kind === "conversation" ? cue.kind : undefined;
  const orienting = cue?.kind === "workspace-split" && phase === "orient";
  return <div
    className={inResearch ? "workbench canvas-workbench experience-workbench tutorial-workbench" : "workbench tutorial-workbench"}
    data-tutorial-card-step={cue?.kind === "card" || undefined}
    data-tutorial-atlas={tutorialAtlasOpen || undefined}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (historyOpen) setHistoryClosing(true);
      else if (favorites.open) favorites.close();
      else if (atlasOpen) selectSection("start");
      else if (inResearch && sidebarOpen) collapseSidebar();
    }}>
    <header className="workbench-header" inert={historyOpen}>
      <div className="workspace-nav">
        <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
        <span className="wordmark-cn">路径实验室</span>
        <span className="header-divider" aria-hidden="true" />
        <WorkspaceTabs active={favorites.open || inResearch ? undefined : atlasOpen ? "map" : "start"} startRef={startNav}
          favorites={favorites.open} favoritesRef={favorites.tabRef} onFavorites={favorites.toggle} onSelect={selectSection}
          onTutorial={openTutorial} highlightTutorialEntry={cue?.kind === "tutorial-entry"} highlightMap={cue?.kind === "map-entry"}
          onOpenHelp={() => setHelpOpen(true)} />
      </div>
      <div className="tutorial-header-actions">
        {cue?.kind === "return" && <button type="button" className="toolbar-button" onClick={resume}
          data-tutorial-highlight="target">继续引导</button>}
        {!atlasFinished && <button type="button" className="toolbar-button" onClick={exit}>退出演示</button>}
      </div>
    </header>
    <div className="workbench-layout">
      {historyOpen && <button type="button" className={historyClosing ? "drawer-scrim is-closing" : "drawer-scrim"}
        tabIndex={-1} aria-label="关闭记录管理" onClick={() => setHistoryClosing(true)} />}
      {favorites.panel}
      {atlasOpen && !favorites.open && <ExplorationAtlas items={atlasPreparing ? [] : historyItems} memoryLayout={memoryLayout} accountId={accountId}
        headingRef={atlasHeading} manageRef={historyNav} managing={historyOpen} loading={atlasPreparing && !atlasError}
        opening={false} error={atlasError} offline={false}
        guide={atlasGuide}
        onManage={() => { setHistoryClosing(false); setHistoryOpen(true); }}
        onLoadDetail={loadPreview} onOpen={openExploration} onRename={rename} onDelete={remove} />}
      <main className="workbench-main" ref={workspaceMain} id="workbench-main" tabIndex={-1}
        hidden={atlasOpen || favorites.open} aria-busy={busy}>
        {inResearch && <div className="experience-pane">
          <ExperienceGallery key={`${activeId}-${chat.revertedAtRevision ?? 0}`}
            collection={experiences ?? { query: script?.starterPrompt ?? "", revision: 0, groups: [], items: [], order: [] }}
            title={title} activity={canvasActivity} draftPaths={draftPaths} draftFallbacks={chat.canvasDrafts?.kinds}
            draftedTitles={chat.draftedTitles} finished={!playing && progress.latest?.status === "done"}
            failed={false} interactionError="" submitting={false} canStage={canStage && !cardStep}
            navigation={{ view: galleryView, allowed: allowedPage, highlighted: highlightedPage, onChange: changeView }}
            thoughtGuide={target?.kind === "thought" ? {
              id: target.action.id, choices, onChoose: chooseBranch,
              allowBranch: cue?.kind === "branch" ? cue.branch.id : undefined,
              highlightBranch: cue?.kind === "branch" ? cue.branch.id : undefined,
              canStage: cue?.kind === "stage", highlightStage: cue?.kind === "stage",
            } : undefined}
            continuationGuide={target?.kind === "continuation" ? {
              id: target.action.id, directionId: cue?.kind === "continuation" ? cue.directionId : undefined,
            } : undefined}
            questionGuide={target?.kind === "question" ? {
              id: target.action.id,
              itemId: submissionStep?.kind === "question-choice" ? submissionStep.itemId : target.choices.at(-1)!.itemId,
              option: cue?.kind === "question-choice" ? cue.option : undefined,
              advanceAfterOption: cue?.kind === "question-choice" && cue.multiple &&
                cue.itemId !== target.choices.at(-1)?.itemId &&
                cue.option === target.choices.findLast(({ itemId }) => itemId === cue.itemId)?.option,
              canStage: cue?.kind === "stage",
            } : undefined}
            questionDraft={staging.questionDraftFor} onQuestionDraft={staging.updateQuestionDraft}
            tutorialNoteId={cue?.kind === "notes-intro" ? targets?.note.id : undefined}
            tutorialExperimentId={cue?.kind === "experiment-intro" ? targets?.experiment?.id : undefined}
            stagedActionFor={guidedCanvas ? staging.stagedActionFor : undefined} onStage={stage} onUnstage={staging.removeStagedItem}
            orientSlot={orienting ? <TutorialSplitPane zone="canvas" /> : undefined}
            overviewAction={favorites.exploration && <FavoriteButton {...favorites.exploration} label="收藏探索" />}
            favorites={favorites.gallery} />
        </div>}
        <ConversationWorkspace inResearch={inResearch} sidebarOpen={sidebarOpen} sidebarView={inResearch ? sidebarView : "conversation"}
          conversationToggle={conversationToggle} conversationCollapse={conversationCollapse} follow={follow}
          stagedCount={staged.length} modelUsage={modelUsage} agentKey={activeId} ephemeral highlightedControl={sidebarCue}
          orientSlot={orienting ? <TutorialSplitPane zone="agent" question={script?.starterPrompt} /> : undefined}
          onCollapse={collapseSidebar} onExpand={() => {
            setSidebarOpen(true);
            window.requestAnimationFrame(() => conversationCollapse.current?.focus());
          }} onSelect={setSidebarView} turnProps={{ ...progress, ...staging, ...favorites.turnProps,
            turns: chat.turns, experiences, canStage: false, busy, stageCanvasAction: stage,
            canRevert, onRevert: (index) => { if (canRevert && index === turn - 1) setReverting(true); },
          }}>
          <TutorialComposer inResearch={inResearch} cue={cue?.kind} canSend={cue?.kind === "first-send" || cue?.kind === "send"}
            onSubmit={submit} busy={busy} staged={staged} unavailableItems={staging.unavailableItems} onRemove={staging.removeStagedItem}
            home={lesson.step === "explore" || lesson.step === "atlas" ? undefined : {
              id: "id" in lesson ? lesson.id : undefined,
              level: "level" in lesson ? lesson.level : "off",
              canChoose, reasoningOpen, reasoningEnabled: canAdjust,
              onChoose: selectExample,
              onAcknowledgeModel: lesson.step === "model" ? acknowledge : undefined,
              onReasoningOpen: (open) => { if (!open || canAdjust) setReasoningOpen(open); },
              onLevel: (level) => { if (canAdjust && reasoningOpen) advance({ type: "reasoning", level }); },
            }} />
        </ConversationWorkspace>
      </main>
      {!historyOpen && cue && <TutorialInstruction chapter={openingLesson ? 0 : lesson.step === "explore" ? 2 : lesson.step === "atlas" ? 3 : 1}
        cue={cue} track={guidedId} headingRef={guideHeading} docked={tutorialAtlasOpen && cue.kind === "atlas"} onAcknowledge={acknowledge}
        error={homeSample?.status === "failed" ? replay.error : undefined} />}
      {historyOpen && <HistoryPanel items={historyItems} activeId={activeId} loading={false} error="" disabled={false} readOnly={false}
        notice="本次演示的临时探索"
        closing={historyClosing} onClose={() => setHistoryClosing(true)} onClosed={() => {
          setHistoryClosing(false);
          setHistoryOpen(false);
          window.requestAnimationFrame(() => historyNav.current?.focus());
        }} onOpen={openExploration} onRename={rename} onDelete={remove} />}
    </div>
    {favorites.feedback}
    {helpOpen && <QaDialog onClose={() => setHelpOpen(false)} />}
    {reverting && <RevertDialog turnIndex={turn - 1} laterTurns={0} submitting={false} error=""
      onClose={() => setReverting(false)} onConfirm={confirmRevert} />}
  </div>;
}
