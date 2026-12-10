"use client";

import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import { AboutPage, type ChangelogEntry } from "@/components/about/about-page";
import { ExplorationAtlas } from "@/components/atlas/exploration-atlas";
import { ExperienceGallery, type ExperienceGalleryHandle } from "@/components/experiences/experience-gallery";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { ConversationWorkspace, useTurnPresentation } from "@/components/workbench/conversation-workspace";
import { QaDialog } from "@/components/workbench/help-dialog";
import { HistoryPanel } from "@/components/workbench/history-panel";
import { RevertDialog } from "@/components/agent/turn-revert-dialog";
import { TutorialComposer } from "@/components/workbench/tutorial-composer";
import { useGroupChatTutorial } from "@/components/workbench/tutorial-group-chat";
import { TutorialInstruction, TutorialSplitPane } from "@/components/workbench/tutorial-notes";
import { useInterviewTutorial } from "@/components/workbench/tutorial-interview";
import { useTutorialRevisit } from "@/components/workbench/tutorial-revisit";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { useWorkspaceFavorites } from "@/components/workbench/workspace-favorites";
import { UserAvatarProvider } from "@/components/ui/user-avatar";
import type { KanshanAvatarVariant } from "@/lib/person-avatars";
import { WorkspaceHeader, WorkspaceTabs } from "@/components/workbench/workspace-tabs";
import { useCanvasStaging } from "@/hooks/use-canvas-staging";
import type { SidebarView } from "@/hooks/use-replay";
import { useTutorialPlayback } from "@/hooks/use-tutorial-playback";
import type { AtlasChange } from "@/lib/atlas";
import type { CanvasAction } from "@/lib/canvas-interactions";
import type { Chat } from "@/lib/client/chat-state";
import { experiencePage, type ExperienceView } from "@/lib/client/experience-view";
import { emptyAtlasLayout } from "@/lib/client/local-history";
import { nextDeskMotion, type DeskMotionState, type DeskSection } from "@/lib/client/desk-motion";
import { tutorialAccountId, tutorialTimeId, type TutorialChapter, type TutorialExplorationId, type TutorialTrackId } from "@/lib/client/tutorial";
import { applyTutorialAtlasChange, tutorialAtlasTargets } from "@/lib/client/tutorial-atlas";
import {
  matchesTutorialSubmission, reduceTutorialLesson, resolveTutorialGuide, tutorialAcknowledgement, tutorialLessonTargets,
} from "@/lib/client/tutorial-lesson";
import type { ConversationPreview } from "@/lib/probe-events";
import { shareCanvasSnapshot } from "@/lib/share-snapshot";

const emptyChat: Chat = { turns: [] };
const overview: ExperienceView = {};
const noop = () => {};
const letterSteps = {
  revisit: {
    chapter: "第 1 步 · 找回经历",
    title: "先去「工作室」找回看过的人",
    paragraphs: ["点顶栏「工作室」，找回刚才读过的经历。"],
  },
  people: {
    chapter: "第 1 步 · 找回经历",
    title: "打开「我看过的人」",
    paragraphs: ["点目录里的「我看过的人」。"],
  },
  loading: {
    chapter: "第 1 步 · 找回经历",
    title: "找回读过的经历",
    paragraphs: ["打开过的经历会出现在这里。"],
  },
  person: {
    chapter: "第 1 步 · 找回经历",
    title: "打开刚才读过的经历",
    paragraphs: ["点高亮的「小钟」。"],
  },
  author: {
    chapter: "第 1 步 · 发起请教",
    title: "她当时是怎么决定继续的？",
    paragraphs: ["这就是你刚才看过的小钟。读到「做到这份上，往下做呗」，想接着问一句？点「写消息给作者」，让小山帮你起草。"],
  },
} as const;

export function TutorialWorkbench({ chapter: activeChapter = "intro", publicEntry = false, changelog, onExit }: {
  chapter?: TutorialChapter; publicEntry?: boolean;
  changelog: readonly ChangelogEntry[];
  onExit: (outcome: "completed" | "exited") => void;
}) {
  const replay = useTutorialPlayback();
  const { activeId, dispatch, explorations, sample } = replay;
  const [lesson, advance] = useReducer(reduceTutorialLesson, { step: "examples" });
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
  const [aboutOpen, setAboutOpen] = useState(false);
  const [avatar, setAvatar] = useState<KanshanAvatarVariant>("beret");
  const follow = useRef(true);
  const memoryLayout = useRef(emptyAtlasLayout);
  const startNav = useRef<HTMLButtonElement>(null);
  const aboutNav = useRef<HTMLButtonElement>(null);
  const historyNav = useRef<HTMLButtonElement>(null);
  const atlasHeading = useRef<HTMLHeadingElement>(null);
  const galleryRef = useRef<ExperienceGalleryHandle>(null);
  const workspaceMain = useRef<HTMLElement>(null);
  const guideHeading = useRef<HTMLHeadingElement>(null);
  const conversationToggle = useRef<HTMLButtonElement>(null);
  const conversationCollapse = useRef<HTMLButtonElement>(null);
  const accountId = tutorialAccountId;
  const introChapter = activeChapter === "intro";
  const interviewChapter = activeChapter === "interview";
  const letterChapter = activeChapter === "message";
  const groupChatChapter = activeChapter === "group-chat";
  const revisit = useTutorialRevisit(activeChapter);
  const revisitChapter = letterChapter || groupChatChapter;
  const revisitStudioAvailable = revisit.readyForStudio || revisit.step === "studio";
  const interview = useInterviewTutorial({ section, returnFocus: () => atlasHeading.current?.focus({ preventScroll: true }),
    onDepart: () => {
      setSection("canvas");
      setSidebarOpen(true);
      setSidebarView("conversation");
      window.requestAnimationFrame(() => workspaceMain.current?.focus({ preventScroll: true }));
    }, onComplete: () => exit("completed") });
  const groupChat = useGroupChatTutorial({ onComplete: () => exit("completed") });
  const departure = interviewChapter ? interview.departureTopic : undefined;

  useEffect(() => {
    if (introChapter) guideHeading.current?.focus({ preventScroll: true });
  }, [introChapter]);

  const exploration = activeId ? explorations[activeId] : undefined;
  const { phase, script, chat: recordedChat = emptyChat, summary } = exploration ?? {};
  const chat: Chat = departure ? { turns: [{ id: 1, message: departure, status: "done", entries: [] }] } : recordedChat;
  const turn = chat.turns.length;
  const historyItems = Object.values(explorations).flatMap(({ summary: item }) => item ? [item] : [])
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const title = departure ?? summary?.title ?? script?.title ?? "";
  const inResearch = section === "canvas" && Boolean(exploration || departure);
  const revisitCanvas = inResearch && Boolean(revisit.scene && revisit.scene.script.id === activeId);
  const revisitReading = revisitCanvas && revisit.step === "read";
  const openingPrompt = revisit.step === "send" && section === "start" ? revisit.prompt : undefined;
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
  const firstRevisitPerson = revisitReading && !revisit.readCount ? revisit.nextPerson : undefined;
  const revisitGroupOpen = Boolean(firstRevisitPerson && galleryView.groupId === firstRevisitPerson.groupId);
  const revisitTarget = firstRevisitPerson && experiencePage(revisitGroupOpen
    ? { personId: firstRevisitPerson.id } : { groupId: firstRevisitPerson.groupId });
  const guidedCanvas = inResearch && activeId === guidedId;
  const canStage = guidedCanvas && phase === "awaiting_submission" && !busy;
  const staging = useCanvasStaging({
    liveExperiences: guided?.chat.experiences, readOnly: false, canStage, busy, sending: replay.sending,
    hasReplaySession: () => false, setAnswerError: noop, setSidebarView, setSidebarOpen, setCanvasDraft: noop,
  });
  const favorites = useWorkspaceFavorites({
    accountId, connected: true, ephemeral: true, enabled: inResearch && Boolean(chat.conversationId),
    avatar, onSaveAvatar: setAvatar, visible: !aboutOpen,
    conversationId: chat.conversationId, experiences, title, question: script?.starterPrompt,
    demoConsultation: letterChapter ? { cardId: revisit.scene?.people[0]?.id, onComplete: () => exit("completed") } : undefined,
    demoGroupChat: groupChatChapter ? groupChat.renderSurface : undefined,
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
  const tryingAvatar = favorites.open && favorites.section === "my-avatar";

  const atlasStep = lesson.step === "atlas" ? lesson.progress : undefined;
  const tutorialAtlasOpen = atlasOpen && Boolean(atlasStep) && !favorites.open;
  const atlasFinished = atlasStep?.kind === "complete";
  const atlasPreparing = atlasStep?.kind === "setup";
  const atlasError = atlasPreparing ? replay.error : "";
  const homeSample = "id" in lesson && lesson.step !== "explore" && lesson.step !== "atlas" && sample?.id === lesson.id ? sample : undefined;
  const { cue: introCue, chapter, canChoose, canAdjust, target, choices, cardStep, submissionStep, mirrorView, readingMirror, highlightedPage, allowedPage } =
    resolveTutorialGuide({ lesson, activeId, explorations, section, obscured: favorites.open || historyOpen, publicEntry,
      view: galleryView, canStage, targets, stagedActions: staging.unavailableItems.size ? [] : staging.stagedItems.map(({ action }) => action),
      questionDraft: staging.questionDraftFor, busy, sampleStatus: homeSample?.status, reasoningOpen, narrow, sidebarOpen, sidebarView,
      atlasFailed: Boolean(atlasError) });
  const cue = introChapter ? introCue : undefined;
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
    const action = tutorialAcknowledgement(cue, guidedId)?.action;
    if (!action) return;
    if (action.type === "play-first") {
      if (script) void replay.play(script, 1, () => {
        advance({ type: "ack-split" });
        setSidebarView("conversation");
        setSidebarOpen(true);
        follow.current = true;
      });
    } else if (action.type === "exit") exit();
    else if (action.type === "retry-atlas") {
      if (lesson.step === "atlas") prepareAtlas(lesson.id);
    } else {
      if (action.type === "ack-checkpoint" && action.checkpoint === "compare" && readingMirror && cardStep?.from.personId) {
        if (!galleryRef.current?.readPerson(cardStep.from.personId)) return;
      }
      advance(action);
    }
  }

  function showCanvas() {
    favorites.hide();
    setSection("canvas");
    window.requestAnimationFrame(() => workspaceMain.current?.focus({ preventScroll: true }));
  }

  function resume() {
    setAboutOpen(false);
    if (aboutOpen && cue?.kind !== "return") {
      aboutNav.current?.focus({ preventScroll: true });
      return;
    }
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
    if (aboutOpen || cue?.kind === "return") resume();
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
    const allowed = revisitTarget ?? allowedPage;
    if (allowed !== undefined && to !== allowed) return;
    if (cue?.kind === "card" && targets) advance({ type: "navigate", from: galleryView, to: view, cards: targets.cards });
    setCanvasView(activeId, view);
  }

  function readPerson(cardId: string) {
    favorites.readPerson(cardId);
    if (revisitReading) revisit.read(cardId);
  }

  function resumeRevisit() {
    if (!revisit.scene) return;
    dispatch({ type: "open", id: revisit.scene.script.id });
    showCanvas();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (openingPrompt && revisit.scene) {
      const { script: recording, turn: through } = revisit.scene;
      dispatch({ type: "open-recording", script: recording, through, at: Date.now() });
      setCanvasView(recording.id, overview);
      setSidebarView("conversation");
      setSidebarOpen(!narrow);
      follow.current = true;
      revisit.start();
      showCanvas();
    } else if (cue?.kind === "first-send" && homeSample?.status === "ready") {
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
    favorites.forgetDemoVisit(id);
    if (id === revisit.scene?.script.id) revisit.reset();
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
    setAboutOpen(false);
    favorites.hide();
    if (interviewChapter) interview.clearPreview();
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

  function exit(outcome: "completed" | "exited" = atlasFinished ? "completed" : "exited") {
    replay.cancel();
    onExit(outcome);
  }

  const staged = guidedCanvas ? staging.stagedItems : [];
  const sidebarCue = cue?.kind === "expand-sidebar" || cue?.kind === "collapse-sidebar" || cue?.kind === "conversation" ? cue.kind : undefined;
  const orienting = cue?.kind === "workspace-split" && phase === "orient";
  const deskSection: DeskSection = aboutOpen ? "about" : favorites.open ? "studio" : atlasOpen ? "map" : "start";
  const deskRef = useRef<DeskMotionState>({ section: deskSection, fromAbout: false, seq: 0 });
  deskRef.current = nextDeskMotion(deskRef.current, deskSection);
  const desk = deskRef.current;
  const workbenchLayoutRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = workbenchLayoutRef.current;
    if (!node || !desk.fromAbout || desk.section === "about") return;
    if (typeof node.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = node.animate(
      [{ opacity: 0.45, transform: "translateX(-22px)" }, { opacity: 1, transform: "translateX(0)" }],
      { duration: 280, easing: "cubic-bezier(.22, .86, .34, 1)" },
    );
    return () => animation.cancel();
  }, [desk.seq, desk.fromAbout, desk.section]);
  return <div
    className={`workbench paper-desk tutorial-workbench${inResearch ? " canvas-workbench experience-workbench" : ""}`}
    data-tutorial-scope=""
    data-tutorial-chapter={activeChapter}
    data-tutorial-card-step={(cue?.kind === "card" || Boolean(revisitTarget)) || undefined}
    data-tutorial-atlas={(tutorialAtlasOpen || (interviewChapter && atlasOpen)) || undefined}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (historyOpen) setHistoryClosing(true);
      else if (aboutOpen) {
        setAboutOpen(false);
        aboutNav.current?.focus({ preventScroll: true });
      } else if (favorites.open) favorites.close();
      else if (atlasOpen) selectSection("start");
      else if (inResearch && sidebarOpen) collapseSidebar();
    }}><UserAvatarProvider avatar={avatar}>
    <WorkspaceHeader inert={historyOpen} actions={<>
      {(aboutOpen || cue?.kind === "return") && <button type="button" className="toolbar-button" onClick={resume}
        data-tutorial-highlight={aboutOpen ? undefined : "target"}>继续引导</button>}
      {!atlasFinished && <button type="button" className="toolbar-button" onClick={() => exit()}>退出演示</button>}
    </>}>
      <WorkspaceTabs active={aboutOpen ? "about" : favorites.open || inResearch ? undefined : atlasOpen ? "map" : "start"} startRef={startNav}
        aboutRef={aboutNav} onAbout={() => setAboutOpen(true)}
        favorites={!aboutOpen && favorites.open} favoritesRef={favorites.tabRef}
        onFavorites={() => {
          if (revisitChapter && !revisitStudioAvailable) return;
          setAboutOpen(false);
          revisit.enterStudio();
          if (!aboutOpen || !favorites.open) favorites.toggle();
        }} onSelect={selectSection}
        onTutorial={introChapter ? openTutorial : undefined}
        highlightMap={!aboutOpen && (cue?.kind === "map-entry" || (interviewChapter && section === "start" && !favorites.open))}
        favoritesDisabled={revisitChapter && !revisitStudioAvailable}
        highlightFavorites={!aboutOpen && revisitChapter && revisitStudioAvailable && !favorites.open}
        onOpenHelp={() => setHelpOpen(true)} />
    </WorkspaceHeader>
    <div className="workbench-layout" ref={workbenchLayoutRef} hidden={aboutOpen}
      data-desk-motion={desk.fromAbout ? undefined : desk.motion}
      data-tutorial-opening={(!inResearch && !atlasOpen && !favorites.open) || undefined}>
      {historyOpen && <button type="button" className={historyClosing ? "drawer-scrim is-closing" : "drawer-scrim"}
        tabIndex={-1} aria-label="关闭记录管理" onClick={() => setHistoryClosing(true)} />}
      {favorites.panel}
      {atlasOpen && !favorites.open && <ExplorationAtlas items={atlasPreparing ? [] : historyItems} memoryLayout={memoryLayout} accountId={accountId}
        headingRef={atlasHeading} manageRef={historyNav} managing={historyOpen} loading={atlasPreparing && !atlasError} loaded={!atlasPreparing}
        opening={false} error={atlasError} offline={false}
        guide={atlasGuide} interviewGuide={interviewChapter ? interview.atlasGuide : undefined}
        onTopic={interviewChapter ? interview.startExploration : undefined}
        onManage={() => { setHistoryClosing(false); setHistoryOpen(true); }}
        onLoadDetail={loadPreview} onOpen={openExploration} onRename={rename} onDelete={remove} />}
      <main className={`workbench-main${departure ? " tutorial-interview-departure" : ""}`} ref={workspaceMain} id="workbench-main" tabIndex={-1}
        hidden={atlasOpen || favorites.open} aria-busy={busy}>
        {inResearch && <div className="experience-pane" data-tutorial-scroll-center="" data-tutorial-revisit-canvas={revisitReading || undefined}>
          <ExperienceGallery key={`${activeId}-${chat.revertedAtRevision ?? 0}`} ref={galleryRef}
            collection={experiences ?? { query: departure ?? script?.starterPrompt ?? "", revision: 0, groups: [], items: [], order: [] }}
            title={title} activity={canvasActivity} draftPaths={draftPaths} draftFallbacks={chat.canvasDrafts?.kinds}
            draftedTitles={chat.draftedTitles} finished={!playing && progress.latest?.status === "done"} showEmptyHint={!departure}
            failed={false} interactionError="" submitting={false} canStage={canStage && !cardStep}
            navigation={{ view: galleryView, allowed: revisitTarget ?? allowedPage, highlighted: revisitTarget ?? highlightedPage, onChange: changeView }}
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
            favorites={favorites.gallery} onReadPerson={readPerson} />
        </div>}
        <ConversationWorkspace inResearch={inResearch} sidebarOpen={sidebarOpen} sidebarView={inResearch ? sidebarView : "conversation"}
          conversationToggle={conversationToggle} conversationCollapse={conversationCollapse} follow={follow}
          stagedCount={staged.length} modelUsage={modelUsage} agentKey={activeId} ephemeral highlightedControl={sidebarCue}
          orientSlot={orienting ? <TutorialSplitPane zone="agent" question={script?.starterPrompt} /> : undefined}
          onCollapse={collapseSidebar} onExpand={() => {
            setSidebarOpen(true);
            window.requestAnimationFrame(() => conversationCollapse.current?.focus());
          }} onSelect={setSidebarView} turnProps={{ ...progress, ...staging, ...favorites.turnProps,
            turns: revisitCanvas ? chat.turns.slice(0, 1).map((turn) => ({ ...turn, entries: [] })) : chat.turns,
            experiences, canStage: false, busy, stageCanvasAction: stage,
            canRevert, onRevert: (index) => { if (canRevert && index === turn - 1) setReverting(true); },
          }}>
          {!departure && <TutorialComposer inResearch={inResearch} cue={cue?.kind}
            canSend={cue?.kind === "first-send" || cue?.kind === "send" || Boolean(openingPrompt && revisit.scene)}
            openingPrompt={openingPrompt}
            onSubmit={submit} busy={busy} staged={staged} unavailableItems={staging.unavailableItems} onRemove={staging.removeStagedItem}
            guidedEntry={!introChapter}
            home={!introChapter || lesson.step === "explore" || lesson.step === "atlas" ? undefined : {
              id: "id" in lesson ? lesson.id : undefined,
              level: "level" in lesson ? lesson.level : "off",
              canChoose, reasoningOpen, reasoningEnabled: canAdjust,
              onChoose: selectExample,
              onAcknowledgeModel: lesson.step === "model" ? acknowledge : undefined,
              onReasoningOpen: (open) => { if (!open || canAdjust) setReasoningOpen(open); },
              onLevel: (level) => { if (canAdjust && reasoningOpen) advance({ type: "reasoning", level }); },
            }} />}
        </ConversationWorkspace>
      </main>
      {!historyOpen && !tryingAvatar && cue && <TutorialInstruction chapter={chapter}
        cue={cue} track={guidedId} headingRef={guideHeading} docked={tutorialAtlasOpen && cue.kind === "atlas"} onAcknowledge={acknowledge}
        error={homeSample?.status === "failed" ? replay.error : undefined} />}
      {!historyOpen && !tryingAvatar && interviewChapter && interview.note}
      {!historyOpen && !tryingAvatar && revisitChapter && revisit.renderNote({
        canvas: revisitReading, inGroup: revisitGroupOpen, onResume: resumeRevisit,
        onNextPerson: (id) => galleryRef.current?.readPerson(id),
      })}
      {!historyOpen && !tryingAvatar && letterChapter && revisit.step === "studio" && !favorites.consultationOpen && <TutorialNote
        pageKey={favorites.revisitStep}
        chapter={letterSteps[favorites.revisitStep].chapter}
        title={letterSteps[favorites.revisitStep].title}
        targetSelector="[data-tutorial-highlight]:not(:disabled), [data-tutorial-note='revisit-person'], [data-tutorial-note='studio-directory']">
        {letterSteps[favorites.revisitStep].paragraphs.map((text, index) => <p key={index}>{text}</p>)}
      </TutorialNote>}
      {!historyOpen && !tryingAvatar && groupChatChapter && revisit.step === "studio" && groupChat.renderNote({ open: favorites.open, section: favorites.section })}
      {historyOpen && <HistoryPanel items={historyItems} activeId={activeId} loading={false} error="" disabled={false} readOnly={false}
        notice="本次演示的临时探索"
        closing={historyClosing} onClose={() => setHistoryClosing(true)} onClosed={() => {
          setHistoryClosing(false);
          setHistoryOpen(false);
          window.requestAnimationFrame(() => historyNav.current?.focus());
        }} onOpen={openExploration} onRename={rename} onDelete={remove} />}
    </div>
    {aboutOpen && <AboutPage changelog={changelog} />}
    {!aboutOpen && favorites.feedback}
    {interviewChapter && interview.dialog}
    {helpOpen && <QaDialog onClose={() => setHelpOpen(false)} />}
    {reverting && <RevertDialog turnIndex={turn - 1} laterTurns={0} submitting={false} error=""
      onClose={() => setReverting(false)} onConfirm={confirmRevert} />}
  </UserAvatarProvider></div>;
}
